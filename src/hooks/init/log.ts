import { shouldSkipHardisHooks } from '../skipHardisHooks.js';
import { Hook } from '@oclif/core';

const hook: Hook<'init'> = async (options) => {
  if (shouldSkipHardisHooks(options)) {
    return;
  }
  // Skip hooks from other commands than hardis commands
  const commandId = options?.id || 'unknown';
  if (!commandId.startsWith('hardis')) {
    return;
  }
  // Set argv as global as sf arch messes with it !
  globalThis.processArgv = [...options.argv];
  // Inline isCI check to avoid importing the heavy utils module (~2300 lines + transitive deps)
  const isCI = process.env.CI != null;
  // Dynamically import libraries in parallel to improve perfs when other commands are called
  const [
    { default: fs },
    path,
    os,
  ] = await Promise.all([
    import('../../common/utils/fsUtils.js'),
    import('path'),
    import('os'),
  ]);
  // Handle variables defined in .env file (existing environment variables are not overridden)
  try {
    process.loadEnvFile();
  } catch {
    // No .env file in the current directory
  }
  // Debug env variables
  if (process.env.SFDX_HARDIS_DEBUG_ENV === 'true') {
    console.log('ENV VARS:\n' + JSON.stringify(maskSecretEnvVars(process.env), null, 2));
    process.env.SFDX_ENV = 'development'; // So when there is an error, the stack is displayed
  }
  if (!isCI) {
    // Initialize log file name (in the current directory if not empty)
    const reportsDir =
      fs.readdirSync(process.cwd()).length === 0 ? path.join(os.tmpdir(), 'hardis-report') : './hardis-report';
    const commandsLogFolder = path.join(reportsDir, 'commands');
    await fs.ensureDir(commandsLogFolder); // ensureDir creates parent directories too
    const logFileName = (new Date().toJSON().slice(0, 19) + '-' + commandId + '.log').replace(/:/g, '-');
    const hardisLogFile = path.resolve(path.join(commandsLogFolder, logFileName));
    globalThis.hardisLogFileStream = fs.createWriteStream(hardisLogFile, { flags: 'a' });
    globalThis.hardisLogFileStream.write(commandId + ' ' + maskSecretArgs(globalThis.processArgv).join(' ') + '\n');
  }
};

// Values of the variables whose name says they hold a secret (tokens, passwords, keys, auth URLs)
// are not printed by SFDX_HARDIS_DEBUG_ENV: the dump goes to the console and to CI logs
export function maskSecretEnvVars(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
  // Ends with a secret word (JIRA_PAT, AZURE_DEVOPS_EXT_PAT...), or holds a decryption key of the
  // branch certificates (SFDX_CLIENT_KEY_<BRANCH>)
  const secretNameRegex = /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|ENCRYPTION_KEY|AUTH_URL|CREDENTIALS?|(^|_)PAT)$|CLIENT_KEY/i;
  const masked: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(env)) {
    masked[name] = value && secretNameRegex.test(name) ? '***' : value;
  }
  return masked;
}

// Values of secret-carrying flags (--grafana-token, --password, --client-secret=xxx, ...)
// must not land in the persisted command log
export function maskSecretArgs(argv: string[]): string[] {
  const secretFlagRegex = /^--?[\w-]*(token|password|secret|(?:api|install|installation|private|encryption)-?key)[\w-]*$/i;
  const masked: string[] = [];
  let previousIsSecretFlag = false;
  for (const arg of argv) {
    // Mask only actual values: a boolean secret flag followed by another flag must not
    // swallow that flag from the log
    if (previousIsSecretFlag && !arg.startsWith('-')) {
      masked.push('***');
      previousIsSecretFlag = false;
      continue;
    }
    previousIsSecretFlag = false;
    const inlineMatch = /^(--?[\w-]*(?:token|password|secret|(?:api|install|installation|private|encryption)-?key)[\w-]*)=(.*)$/i.exec(arg);
    if (inlineMatch) {
      masked.push(`${inlineMatch[1]}=***`);
      continue;
    }
    previousIsSecretFlag = secretFlagRegex.test(arg);
    masked.push(arg);
  }
  return masked;
}

export default hook;
