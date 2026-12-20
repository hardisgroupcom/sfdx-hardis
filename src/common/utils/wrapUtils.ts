import { logDeployResultSummary } from './deployResultSummary.js';
import { deployJob, quickSubmission, quickValidationId, type Reservation } from './deployJob.js';
import { runSilentCommand } from './silentCommandUtils.js';
import { SfCommand } from "@salesforce/sf-plugins-core";
import c from "chalk";
import { execCommand, uxLog } from "./index.js";
import { analyzeDeployErrorLogs } from "./deployTips.js";
import { generateApexCoverageOutputFile } from "./deployUtils.js";
import { t } from './i18n.js';

export async function wrapSfdxCoreCommand(commandBase: string, argv: string[], commandThis: SfCommand<any>, debug = false, deployment?: { flags: any; reservation: Reservation }): Promise<any> {
  const endArgs = buildWrappedCommandArgs(argv);
  // Build wrapped sfdx command
  const commandsArgs = endArgs.join(" ");
  const command = commandBase + " " + commandsArgs;
  let deployRes;
  // Call wrapped sfdx command
  if (!deployment) uxLog("action", commandThis, c.cyan(t('executing', { command })));
  try {
    deployRes = deployment ? await submitDeployment(commandBase, deployment.flags, deployment.reservation, commandThis) : await execCommand(command, commandThis, {
      output: true,
      debug: debug,
      fail: true,
    });
    process.exitCode = 0;
    if (deployment?.flags.async) return { outputstring: deployRes };
    if (deployment && deployRes.result?.id) {
      logDeployResultSummary(commandThis, deployRes, {
        check: commandBase.endsWith(' validate') || deployment.flags['dry-run'] === true,
        quickDeploy: commandBase.endsWith(' quick'),
      });
    }
    await generateApexCoverageOutputFile();
  } catch (e: any) {
    if (deployment && !e.stdout) throw e;
    await generateApexCoverageOutputFile();
    // Add deployment tips in error logs
    const { errLog } = await analyzeDeployErrorLogs((e as any).stdout + (e as any).stderr, true, { check: endArgs.includes("--checkonly"), label: 'metadata-deployment' });
    uxLog("error", commandThis, c.red(c.bold(t('unfortunatelyThereWereErrors'))));
    if (process.env?.SFDX_HARDIS_DEPLOY_ERR_COLORS === "false") {
      uxLog("other", this, "\n" + errLog);
    } else {
      uxLog("error", this, c.red("\n" + errLog));
    }
    deployRes = errLog;
    if ((e as any).code) {
      process.exitCode = (e as any).code;
    } else {
      process.exitCode = 1;
    }
  }
  if (typeof deployRes === 'object') {
    deployRes.stdout = JSON.stringify(deployRes);
    deployRes.stderr ??= '';
  }
  return { outputstring: deployRes };
}

async function submitDeployment(command: string, flags: any, reservation: Reservation, commandThis: SfCommand<any>) {
  const org = flags['target-org'];
  const username = org.getUsername();
  const operation = command.split(' ').pop()!;
  const check = operation === 'validate' || flags['dry-run'] === true;
  const args = ['project', 'deploy', operation, '--target-org', username, '--async', '--json'];
  const reportArgs: string[] = [];
  for (const [key, value] of Object.entries(flags)) {
    if (['target-org', 'debug', 'agent', 'skipauth', 'websocket', 'async', 'wait', 'json', 'checkcoverage'].includes(key)) continue;
    const target = ['coverage-formatters', 'junit', 'results-dir'].includes(key) ? reportArgs : args;
    if (value === true) target.push('--' + key);
    else if (value != null && value !== false) {
      for (const item of [value].flat()) target.push('--' + key, key === 'api-version' ? Number(item).toFixed(1) : String(item));
    }
  }
  const validation = operation === 'quick' ? quickValidationId(username, flags['job-id'], flags['use-most-recent']) : undefined;
  return deployJob({
    username, check, reservation, wait: flags.wait ?? 33, detached: flags.async,
    track: operation === 'start' && !flags['metadata-dir'], reportArgs,
    progress: message => uxLog('action', commandThis, message),
    submit: async () => {
      if (validation) return quickSubmission(org.getConnection(flags['api-version'] == null ? undefined : Number(flags['api-version']).toFixed(1)).metadata, validation);
      const response = await runSilentCommand(process.platform === 'win32' ? 'sf.cmd' : 'sf', args, { timeoutMs: 1200000 });
      if (response.status) throw Object.assign(new Error('Deployment submission failed'), response, { code: response.status });
      return JSON.parse(response.stdout);
    },
  });
}

// Arguments of the wrapped sf command: quoted values, without the flags only sfdx-hardis knows
export function buildWrappedCommandArgs(argv: string[]): string[] {
  const endArgs = [...argv].map((arg) => {
    // Add quotes to avoid problems if arguments contain spaces
    if (!arg.startsWith("-") && !arg.startsWith(`"`) && !arg.startsWith(`'`)) {
      arg = `"${arg}"`;
    }
    return arg;
  });
  // Remove sfdx-hardis arguments: the flag alone, or the flag and its value
  const hardisFlags: Array<[string, number]> = [
    ["--debug", 1],
    ["--websocket", 2],
    ["--skipauth", 1],
    ["--checkcoverage", 1],
    ["--agent", 1],
  ];
  for (const [flag, length] of hardisFlags) {
    const flagPos = endArgs.indexOf(flag);
    if (flagPos > -1) {
      endArgs.splice(flagPos, length);
    }
  }
  return endArgs;
}
