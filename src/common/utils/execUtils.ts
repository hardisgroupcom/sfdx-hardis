// Launching of sf and shell commands, and the checks of the tools they need.
import c from 'chalk';
import * as child from 'child_process';
import * as path from 'path';
import * as util from 'util';
import { which } from './whichUtils.js';
import { SfError } from '@salesforce/core';
import { createSpinner } from './spinner.js';
import { tryRunSfCommandInProcess } from './sfCoreCommands.js';
import { getConfig, setConfig } from '../../config/index.js';
import { shortenLogLines } from './jsonInStringUtils.js';
import { WebSocketClient } from '../websocketClient.js';
import { SfCommand } from '@salesforce/sf-plugins-core';
import { t } from './i18n.js';
import { isCI } from './envUtils.js';
import { hasRegisteredSecrets, redactCommandOutput, redactSecrets } from './secretMaskingUtils.js';
import { stripAnsi, uxLog } from './uxLog.js';

const exec = util.promisify(child.exec);

let pluginsStdout: string | null = null;

// Install plugin if not present
export async function checkSfdxPlugin(pluginName: string) {
  // Manage cache of SF CLI Plugins result
  if (pluginsStdout == null) {
    const config = await getConfig('user');
    if (config.sfdxPluginsStdout) {
      pluginsStdout = config.sfdxPluginsStdout;
    } else {
      const pluginsRes = await exec('sf plugins');
      pluginsStdout = pluginsRes.stdout;
      await setConfig('user', { sfdxPluginsStdout: pluginsStdout });
    }
  }
  if (!(pluginsStdout || '').includes(pluginName)) {
    uxLog(
      "warning",
      this,
      c.yellow(t('installingsfCliPlugin', { pluginName }))
    );
    const installCommand = `echo y|sf plugins install ${pluginName}`;
    await execCommand(installCommand, this, { fail: true, output: false });
  }
}

const dependenciesInstallLink = {
  git: t('gitDownloadInstaller'),
  openssl: t('opensslInstallInstruction'),
};

export async function checkAppDependency(appName) {
  const config = await getConfig('user');
  const installedApps = config.installedApps || [];
  if (installedApps.includes(appName)) {
    return true;
  }
  which(appName)
    .then(async () => {
      installedApps.push(appName);
      await setConfig('user', { installedApps: installedApps });
    })
    .catch(() => {
      uxLog(
        "error",
        this,
        c.red(t('youNeedAppInstalledLocally', { appName: c.bold(appName) }) + `\n${dependenciesInstallLink[appName] || ''}`)
      );
      process.exit();
    });
}

// Retry policy for execCommand. tryCount is set by execCommand on retry — callers do not provide it.
export interface ExecCommandRetryOptions {
  tryCount?: number;
  retryMaxAttempts?: number;
  retryStringConstraint?: string;
  // Retry only when this returns true for the command output (stdout + stderr)
  retryIf?: (output: string) => boolean;
  retryDelay?: number;
}

// Environment variables that skip sf CLI startup work sfdx-hardis does not need when it spawns sf under the hood:
// telemetry upload process, pino log file worker thread, new version check, autoupdate check.
// Measured gain: 400 to 750 ms per sf call (10 to 17 percent). Disabled with SFDX_HARDIS_ENHANCE_PERFORMANCE=false.
// User-defined values are never overridden.
const SF_PERFORMANCE_ENV: Record<string, string> = {
  SF_DISABLE_TELEMETRY: 'true',
  SF_DISABLE_LOG_FILE: 'true',
  SF_SKIP_NEW_VERSION_CHECK: 'true',
  SF_DISABLE_AUTOUPDATE: 'true',
  SF_AUTOUPDATE_DISABLE: 'true',
};

export function isSfPerformanceEnhanced(): boolean {
  return process.env.SFDX_HARDIS_ENHANCE_PERFORMANCE !== 'false';
}

export function applySfPerformanceEnv(command: string, env: Record<string, any>): void {
  if (!isSfPerformanceEnhanced()) {
    return;
  }
  if (!(command.startsWith('sf ') || command.startsWith('sfdx ') || /(^|[\s"'])sf(\.cmd)?\s/.test(command))) {
    return;
  }
  for (const [key, value] of Object.entries(SF_PERFORMANCE_ENV)) {
    if (env[key] === undefined || env[key] === '') {
      env[key] = value;
    }
  }
}

// Options accepted by execCommand and execSfdxJson.
export interface ExecCommandOptions {
  // Throw on non-zero command exit (or on --json status > 0). Default false.
  fail?: boolean;
  // Print command output to the user. null/undefined means "auto" based on --json. Default false.
  output?: boolean | null;
  // Log the stdout for debugging. Default false.
  debug?: boolean;
  // Show an ora spinner during execution. Default true.
  spinner?: boolean;
  // Working directory for the child process.
  cwd?: string;
  // Extra environment variables to merge on top of the inherited process env.
  env?: NodeJS.ProcessEnv;
  // Retry policy on failure.
  retry?: ExecCommandRetryOptions;
}

// Execute salesforce DX command with --json
export async function execSfdxJson(
  command: string,
  commandThis: any,
  options: ExecCommandOptions = {
    fail: false,
    output: false,
    debug: false,
  }
): Promise<any> {
  if (!command.includes('--json')) {
    command += ' --json';
  }
  // Read-only org display / config get / config set are run in-process when possible (saves 2 to 4 seconds each)
  const inProcessResult = await tryRunSfCommandInProcess(command, commandThis);
  if (inProcessResult != null) {
    return inProcessResult;
  }
  return await execCommand(command, commandThis, options);
}

// Execute command
export async function execCommand(
  command: string,
  commandThis: SfCommand<any> | null,
  options: ExecCommandOptions = {
    fail: false,
    output: false,
    debug: false,
    spinner: true,
  },
  execute?: (options: child.ExecFileOptions) => Promise<{ stdout: string; stderr: string }>,
): Promise<any> {
  let commandLog = isCI && process.env.GITHUB_ACTIONS ?
    `[sfdx-hardis][command] ${c.bold(c.bgBlue(c.yellow(command)))}` :
    `[sfdx-hardis][command] ${c.bold(c.bgWhite(c.blue(command)))}`;
  const execOptions: any = { maxBuffer: 10000 * 10000 };
  if (options.cwd) {
    execOptions.cwd = options.cwd;
    if (path.resolve(execOptions.cwd) !== path.resolve(process.cwd())) {
      commandLog += c.grey(` ${c.italic('in directory')} ${execOptions.cwd}`);
    }
  }

  const env = Object.assign({}, process.env);
  // Disable colors for json parsing
  // Remove NODE_OPTIONS in case it contains --inspect-brk to avoid to trigger again the debugger
  env.FORCE_COLOR = '0';
  if (env?.NODE_OPTIONS && env.NODE_OPTIONS.includes("--inspect-brk")) {
    env.NODE_OPTIONS = "";
  }
  if (env?.JSFORCE_LOG_LEVEL) {
    env.JSFORCE_LOG_LEVEL = "";
  }
  execOptions.env = env;
  if (command.startsWith('sf hardis')) {
    execOptions.env.NO_NEW_COMMAND_TAB = 'true';
  }
  applySfPerformanceEnv(command, execOptions.env);
  if (options.env && typeof options.env === 'object') {
    Object.assign(execOptions.env, options.env);
  }
  let commandResult: any = {};
  const output = options.output !== null ? options.output : !commandThis?.argv?.includes('--json');
  let spinner: any;
  if (output && !(options.spinner === false)) {
    spinner = createSpinner({ text: commandLog }).start();
    if (globalThis.hardisLogFileStream) {
      globalThis.hardisLogFileStream.write(stripAnsi(commandLog) + '\n');
    }
  } else {
    uxLog("other", this, commandLog);
  }
  if (WebSocketClient.isAlive()) {
    WebSocketClient.sendCommandSubCommandStartMessage(
      command,
      execOptions.cwd || process.cwd(),
      options,
    );
  }
  try {
    commandResult = execute ? await execute(execOptions) : await exec(command, execOptions);
    // A secret read by sfdx-hardis (replacement rules) never leaves the process through a command output
    commandResult.stdout = redactCommandOutput(commandResult.stdout);
    commandResult.stderr = redactCommandOutput(commandResult.stderr);
    if (spinner) {
      spinner.succeed(commandLog);
    }
    if (WebSocketClient.isAlive()) {
      WebSocketClient.sendCommandSubCommandEndMessage(
        command,
        execOptions.cwd || process.cwd(),
        options,
        true,
        commandResult,
      );
    }
  } catch (e) {
    if (hasRegisteredSecrets()) {
      (e as any).stdout = redactCommandOutput((e as any).stdout);
      (e as any).stderr = redactCommandOutput((e as any).stderr);
      (e as Error).message = redactSecrets((e as Error).message);
    }
    if (spinner) {
      spinner.fail(commandLog);
    }
    WebSocketClient.sendCommandSubCommandEndMessage(
      command,
      execOptions.cwd || process.cwd(),
      options,
      false,
      e,
    );
    // Display error in red if not json
    if (!command.includes('--json') || options.fail) {
      const strErr = shortenLogLines(`${(e as any).stdout}\n${(e as any).stderr}`);
      if (output) {
        console.error(c.red(strErr));
      }
      (e as Error).message = (e as Error).message += '\n' + strErr;
      // Manage retry if requested
      const retry = options.retry;
      if (retry != null) {
        retry.tryCount = (retry.tryCount || 0) + 1;
        if (
          retry.tryCount <= (retry.retryMaxAttempts || 1) &&
          (retry.retryStringConstraint == null ||
            ((e as any).stdout + (e as any).stderr).includes(retry.retryStringConstraint)) &&
          (retry.retryIf == null || retry.retryIf((e as any).stdout + (e as any).stderr))
        ) {
          uxLog(
            "warning",
            commandThis,
            c.yellow(`Retry command: ${retry.tryCount} on ${retry.retryMaxAttempts || 1}`)
          );
          if (retry.retryDelay) {
            uxLog("other", this, `Waiting ${retry.retryDelay} seconds before retrying command`);
            await new Promise((resolve) => setTimeout(resolve, retry.retryDelay! * 1000));
          }
          return await execCommand(command, commandThis, options, execute);
        }
      }
      throw e;
    }
    // if --json, we should not have a crash, so return status 1 + output log
    return {
      status: 1,
      errorMessage: `[sfdx-hardis][ERROR] Error processing command\n${(e as any).stdout}\n${(e as any).stderr}`,
      error: e,
    };
  }
  // Display output if requested, for better user understanding of the logs
  if (options.output || options.debug) {
    uxLog("other", commandThis, c.italic(c.grey(shortenLogLines(commandResult.stdout))));
  }
  // Return status 0 if not --json
  if (!command.includes('--json')) {
    return {
      status: 0,
      stdout: commandResult.stdout,
      stderr: commandResult.stderr,
    };
  }
  // Parse command result if --json
  let parsedResult: any = null;
  try {
    parsedResult = JSON.parse(commandResult.stdout);
  } catch (e) {
    // The command succeeded (its exit code was 0) but its output is not a single JSON document,
    // for example two --json commands chained with && : the exit code stays the source of truth,
    // so no failure is fabricated out of the parsing error.
    uxLog("warning", commandThis, c.yellow(t('commandOutputJsonNotParseable', { message: (e as Error).message })));
    return {
      status: 0,
      stdout: commandResult.stdout,
      stderr: commandResult.stderr,
      jsonParseError: (e as Error).message,
    };
  }
  if (options.fail && parsedResult.status && parsedResult.status > 0) {
    throw new SfError(c.red(`[sfdx-hardis][ERROR] Command failed: ${commandResult}`));
  }
  if (commandResult.stderr && commandResult.stderr.length > 2) {
    uxLog("other", this, '[sfdx-hardis][WARNING] stderr: ' + c.yellow(commandResult.stderr));
  }
  return parsedResult;
}
