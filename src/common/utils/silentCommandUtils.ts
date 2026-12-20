import { spawn } from 'child_process';

// Runs a command that handles secrets: git credential fill, gh auth token, glab auth status
// --show-token, az account get-access-token. It does not go through execCommand() of index.ts,
// which cannot do what these commands need: display nothing of the command or of its output
// (they print a token), feed their standard input instead of a command line, and keep the
// command from asking anything by itself (closed standard input, no terminal). Never blocks the
// event loop: a command panel waiting on the WebSocket keeps being answered while it runs.

export interface SilentCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Written to the standard input, which is then closed */
  input?: string;
  timeoutMs?: number;
  maxBuffer?: number;
}

export interface SilentCommandResult {
  /** Exit code, 1 when the command could not start or timed out */
  status: number;
  stdout: string;
  stderr: string;
  incomplete?: boolean;
}

const DEFAULT_TIMEOUT_MS = 30000;

// Salesforce can colour even piped --json output when the parent forces colour.
export function sfJsonEnv(overrides?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...process.env, ...overrides, FORCE_COLOR: '0' };
}

class RefusedShellArgumentError extends Error {}

// The arguments of a .cmd or .bat file go through cmd.exe: plain words are passed as they are
const PLAIN_SHELL_ARGUMENT = /^[\w.:/@=-]+$/;
// Inside double quotes cmd.exe still expands %VAR% (and !VAR! with delayed expansion): refused
// eslint-disable-next-line no-control-regex
const UNQUOTABLE_SHELL_ARGUMENT = /["%!\x00-\x1f]/;

export function runSilentCommand(executable: string, args: string[], options: SilentCommandOptions = {}): Promise<SilentCommandResult> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawnSilent(executable, args, options);
    } catch (error) {
      // Node errors may quote an argument: only the refusal message, which quotes none, is kept
      resolve({ status: 1, stdout: '', stderr: error instanceof RefusedShellArgumentError ? error.message : '' });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const settle = (status: number, incomplete = true) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ status, stdout, stderr, ...(incomplete && stdout ? { incomplete: true } : {}) });
      }
    };
    const timer = setTimeout(() => {
      child.kill();
      settle(1);
    }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    let bytes = 0;
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding('utf8');
      stream?.on('data', (data: string) => {
        if (settled) return;
        bytes += Buffer.byteLength(data);
        if (options.maxBuffer !== undefined && bytes > options.maxBuffer) {
          stdout = stderr = '';
          child.kill();
          settle(1);
          return;
        }
        if (stream === child.stdout) stdout += data;
        else stderr += data;
      });
    }
    child.on('error', () => settle(1));
    child.on('close', (code) => settle(code ?? 1, code === null));
    // A command that exits before reading its input must not crash the process
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(options.input || '');
  });
}

// Node refuses to start a .cmd or .bat file without a shell (CVE-2024-27980): the Azure CLI is
// az.cmd on Windows, and so is sf when installed with npm. Every argument that is not a plain word
// is double quoted, and the characters cmd.exe still reads inside quotes are refused, so cmd.exe
// reads nothing else than what is written here.
function spawnSilent(executable: string, args: string[], options: SilentCommandOptions): ReturnType<typeof spawn> {
  const spawnOptions = { cwd: options.cwd, env: options.env || process.env, windowsHide: true };
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(executable)) {
    const command = [quoteForCmd(executable, true), ...args.map((arg) => quoteForCmd(arg, false))].join(' ');
    return spawn(command, [], { ...spawnOptions, shell: true });
  }
  return spawn(executable, args, spawnOptions);
}

function quoteForCmd(arg: string, alwaysQuote: boolean): string {
  if (UNQUOTABLE_SHELL_ARGUMENT.test(arg)) {
    throw new RefusedShellArgumentError('Refused argument for a command run through cmd.exe: it contains a double quote, %, ! or a control character');
  }
  if (!alwaysQuote && PLAIN_SHELL_ARGUMENT.test(arg)) {
    return arg;
  }
  // Backslashes just before the closing quote would escape it for the program reading its arguments
  return `"${arg.replace(/(\\+)$/, '$1$1')}"`;
}
