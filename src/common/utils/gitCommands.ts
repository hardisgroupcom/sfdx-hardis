// Git commands: client, branches, worktrees, credentials retry, commit and push.
import c from 'chalk';
import * as child from 'child_process';
import * as path from 'path';
import * as util from 'util';
import { SfError } from '@salesforce/core';
import { FileStatusResult, SimpleGit } from 'simple-git';
import { SimpleGitUnsafeOptions, createSimpleGit } from './simpleGitInstance.js';
import { getEnvVar } from '../../config/index.js';
import { prompts } from './prompts.js';
import { WebSocketClient } from '../websocketClient.js';
import { t } from './i18n.js';
import { isAgentMode, isCI } from './envUtils.js';
import { storeGitCredentials } from './gitCredentialUtils.js';
import { uxLog } from './uxLog.js';
import { execCommand } from './execUtils.js';

const exec = util.promisify(child.exec);

export type GitInstanceOptions = {
  output?: boolean;
  displayCommand?: boolean;
  unsafe?: SimpleGitUnsafeOptions;
};

export function git(options: GitInstanceOptions = { output: false, displayCommand: true }): SimpleGit {
  // options.unsafe lifts one simple-git guard for this call only: see createSimpleGit
  const simpleGitInstance = createSimpleGit(undefined, options.unsafe);
  // Hack to be able to display executed git command (and it still doesn't work...)
  // cf: https://github.com/steveukx/git-js/issues/593
  return simpleGitInstance.outputHandler((command, stdout, stderr, gitArgs) => {
    let first = true;
    stdout.on('data', (data) => {
      logCommand();
      if (options.output) {
        uxLog("other", this, c.italic(c.grey(data)));
      }
    });
    stderr.on('data', (data) => {
      logCommand();
      if (options.output) {
        uxLog("other", this, c.italic(c.yellow(data)));
      }
    });
    function logCommand() {
      if (first) {
        first = false;
        const gitArgsStr = (gitArgs || []).join(' ');
        if (!(gitArgsStr.includes('branch -v') || gitArgsStr.includes('config --list --show-origin --null'))) {
          if (options.displayCommand) {
            if (WebSocketClient.isAlive()) {
              WebSocketClient.sendCommandSubCommandStartMessage(
                command + ' ' + gitArgsStr,
                process.cwd(),
                options,
              );
            }
            uxLog("other", this, `[command] ${c.bold(c.bgWhite(c.blue(command + ' ' + gitArgsStr)))}`);
            if (WebSocketClient.isAlive()) {
              WebSocketClient.sendCommandSubCommandEndMessage(
                command + ' ' + gitArgsStr,
                process.cwd(),
                options,
                true,
                '',
              );
            }
          }
        }
      }
    }
  });
}

let isGitRepoCache: boolean | null = null;
export function isGitRepo() {
  if (isGitRepoCache !== null) {
    return isGitRepoCache;
  }
  const isInsideWorkTree = child.spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  isGitRepoCache = isInsideWorkTree.status === 0
  return isGitRepoCache;
}

export async function getGitRepoName() {
  if (!isGitRepo) {
    return null;
  }
  const origin = await git().getConfig('remote.origin.url');
  if (origin.value && origin.value.includes('/')) {
    return (/[^/]*$/.exec(origin.value) || '')[0];
  }
  return null;
}

export async function getGitRepoUrl() {
  if (!isGitRepo) {
    return null;
  }
  const origin = await git().getConfig('remote.origin.url');
  if (origin && origin.value) {
    let url = origin.value;

    // Convert SSH URL to HTTPS URL
    // Handle formats like: git@github.com:owner/repo.git or ssh://git@github.com/owner/repo.git
    if (url.startsWith('git@') || url.startsWith('ssh://')) {
      // Handle git@github.com:owner/repo.git format
      const sshMatch = url.match(/^git@([^:]+):(.+)$/);
      if (sshMatch) {
        url = `https://${sshMatch[1]}/${sshMatch[2]}`;
      } else {
        // Handle ssh://git@github.com/owner/repo.git format
        url = url.replace(/^ssh:\/\/git@([^/]+)\//, 'https://$1/');
      }
      // Remove .git suffix if present
      url = url.replace(/\.git$/, '');
    }

    // Remove credentials from HTTPS URLs
    // Handle both formats: https://username:password@domain.com and https://username@domain.com
    url = url.replace(/\/\/([^@/]+@)/gm, `//`);

    return url;
  }
  return null;
}

export async function gitHasLocalUpdates(options = { show: false }) {
  const changes = await git().status();
  if (options.show) {
    uxLog("action", this, c.cyan(JSON.stringify(changes)));
  }
  return changes.files.length > 0;
}

// Check if we are in a repo, or create it if missing
export async function ensureGitRepository(options: any = { init: false, clone: false, cloneUrl: null }) {
  if (!isGitRepo()) {
    // Init repo
    if (options.init) {
      await exec('git init -b main');
      console.info(c.yellow(c.bold(`[sfdx-hardis] Initialized git repository in ${process.cwd()}`)));
      isGitRepoCache = null;
    } else if (options.clone) {
      // Clone repo
      let cloneUrl = options.cloneUrl;
      if (!cloneUrl) {
        // Request repo url if not provided
        const cloneUrlPrompt = await prompts({
          type: 'text',
          name: 'value',
          message: c.cyanBright(t('whatIsTheUrlOfYourGitRepository')),
          description: t('descEnterGitRepoUrl'),
          placeholder: t('exGitlabMonitoringRepoUrl'),
        });
        cloneUrl = cloneUrlPrompt.value;
      }
      // Git clone
      await new Promise((resolve) => {
        child.spawn('git', ['clone', cloneUrl, '.'], { stdio: 'inherit' }).on('close', () => {
          resolve(null);
        });
      });
      uxLog("action", this, c.cyan(`Git repository cloned. ${c.yellow(t('pleaseRunTheSameCommandAgain'))}`));
      process.exit(0);
    } else {
      throw new SfError('You need to be at the root of a git repository to run this command');
    }
  }
  // Check if root
  else if (options.mustBeRoot) {
    const gitRepoRoot = await getGitRepoRoot();
    if (path.resolve(gitRepoRoot) !== path.resolve(process.cwd())) {
      throw new SfError(`You must be at the root of the git repository (${path.resolve(gitRepoRoot)})`);
    }
  }
}

export async function getGitRepoRoot() {
  const gitRepoRoot = await git().revparse(['--show-toplevel']);
  return gitRepoRoot;
}

// The name of a branch as config files carry it: config/branches/.sfdx-hardis.<name>.yml
export function formatBranchForConfig(branch: string): string {
  return branch.replace('/', '__');
}

// Get local git branch name
export async function getCurrentGitBranch(options: any = { formatted: false }) {
  if (!isGitRepo()) {
    return null;
  }
  const gitBranch = process.env.FORCE_SOURCE_BRANCH || process.env.CI_COMMIT_REF_NAME || (await git().branchLocal()).current;
  if (options.formatted === true) {
    return formatBranchForConfig(gitBranch);
  }
  return gitBranch;
}

export async function getLatestGitCommit() {
  if (!isGitRepo()) {
    return null;
  }
  const log = await git().log(['-1']);
  return log?.latest ?? null;
}

// Select git branch and checkout & pull if requested
export async function selectGitBranch(
  options: { remote: true; checkOutPull: boolean; message?: string; allowAll?: boolean } = { remote: true, checkOutPull: false }
) {
  const gitBranchOptions = ['--list'];
  if (options.remote) {
    gitBranchOptions.push('-r');
  }
  const branches = await git().branch(gitBranchOptions);
  if (options.allowAll) {
    branches.all.unshift("ALL BRANCHES")
  }
  const branchResp = await prompts({
    type: 'select',
    name: 'value',
    message: options.message || t('pleaseSelectGitBranch'),
    description: t('descChooseGitBranch'),
    choices: branches.all.map((branchName) => {
      return { title: branchName.replace('origin/', ''), value: branchName.replace('origin/', '') };
    }),
  });
  const branch = branchResp.value;
  // Checkout & pull if requested
  if (options.checkOutPull && branch !== "ALL BRANCHES") {
    await gitCheckOutRemote(branch);
    WebSocketClient.sendRefreshStatusMessage();
  }
  return branch;
}

export async function gitCheckOutRemote(branchName: string) {
  uxLog("action", this, c.cyan(t('checkingOutGitBranch', { branchName })));
  // Fail early with a clear message if the branch is checked out in another git worktree
  await assertBranchNotInOtherWorktree(branchName);
  await git().checkout(branchName);
  try {
    await gitPull();
  } catch (error: any) {
    const errorStr = (error?.message || error?.toString() || '');
    // Fallback when the local branch has no upstream tracking: pull explicitly from origin, then set upstream
    if (/no tracking information/i.test(errorStr) || /no upstream/i.test(errorStr)) {
      uxLog("warning", this, c.yellow(t('gitPullNoUpstreamFallback', { branchName })));
      await gitPull(['origin', branchName]);
      try {
        await git().branch([`--set-upstream-to=origin/${branchName}`, branchName]);
      } catch {
        // Best-effort: tracking setup failure should not break the checkout
      }
    } else {
      throw error;
    }
  }
}

// Once credentials were refused during a command, or could not be asked or used, they are not
// asked again: every later fetch, pull or push would end in the same questions
let gitCredentialsNotAskedAgain = false;
// How to undo what was changed to store the credentials just typed, for when the remote refuses them
let gitCredentialsUndo: { undoStore: () => Promise<void>; originUrlToRestore: string | null } | null = null;

// Helper function to detect git authentication errors
export function isGitAuthError(error: any): boolean {
  const errorStr = (error?.message || error?.toString() || '').toLowerCase();
  // What git says of a branch, which can be named after anything, an HTTP status included: a
  // branch that does not exist, a push the remote rejects for its history or by a hook
  const aboutABranch = ["couldn't find remote ref", '[rejected]', 'non-fast-forward', 'pre-receive hook declined'];
  if (aboutABranch.some((text) => errorStr.includes(text))) {
    return false;
  }
  const authErrorPatterns = [
    'authentication failed',
    'authentication error',
    'could not read username',
    'could not read password',
    'invalid username or password',
    'access denied',
    'permission denied (publickey',
    'could not read from remote repository',
    'correct access rights',
  ];
  // 401 and 403 the way git, curl and the git providers word them, never as bare digits: a commit
  // hash or a branch name can hold them. "Permission denied" alone is not here either: it is what
  // git answers when a local file is locked.
  const authErrorRegexes = [
    /permission to \S+ denied/,
    /returned error: 40[13]\b/,
    /\bhttp(\/[\d.]+)? 40[13]\b/,
    /status code[^\n]{0,40}\b40[13]\b/,
    /\b40[13] (forbidden|unauthorized)\b/,
    // The word alone, never as a part of a branch name (fix/unauthorized-endpoint)
    /(^|[\s:(])unauthorized([\s.):]|$)/m,
    /\(forbidden\)/,
    // Azure DevOps: repository not found or no permission, missing contribute permission, not authorized
    /\btf40(1019|1027|0813)\b/,
  ];
  return authErrorPatterns.some((pattern) => errorStr.includes(pattern)) || authErrorRegexes.some((regex) => regex.test(errorStr));
}

// Replaces the credentials of every http(s) URL of a text. Up to the last @ before a space or a
// quote: a password typed by hand in a remote URL can hold an @ or a slash.
export function redactUrlCredentials(text: string): string {
  return text.replace(/(https?:\/\/)[^\s'"]*@/g, '$1***@');
}

// Text of a git error, without the credentials a remote URL may carry
export function describeGitError(error: any): string {
  return redactUrlCredentials(String(error?.message || error || '')).trim();
}

// Wrapper for git fetch with authentication error handling
export async function gitFetch(argsOrOptions?: string[] | any, argsIfOptionsFirst?: string[]): Promise<any> {
  return runGitWithCredentialsRetry('fetch', 'retryingGitFetchWithUpdatedCredentials', argsOrOptions, argsIfOptionsFirst);
}

// Wrapper for git pull with authentication error handling
export async function gitPull(argsOrOptions?: string[] | any, argsIfOptionsFirst?: string[]): Promise<any> {
  return runGitWithCredentialsRetry('pull', 'retryingGitPullWithUpdatedCredentials', argsOrOptions, argsIfOptionsFirst);
}

// Wrapper for git push with authentication error handling
export async function gitPush(argsOrOptions?: string[] | any, argsIfOptionsFirst?: string[]): Promise<any> {
  try {
    return await runGitWithCredentialsRetry('push', 'retryingGitPushWithUpdatedCredentials', argsOrOptions, argsIfOptionsFirst);
  } catch (e) {
    if (isGitWorkflowScopeError(e)) {
      uxLog("action", this, c.yellow(t('gitPushRefusedWorkflowScope')), { alwaysVisible: true });
    }
    throw e;
  }
}

// GitHub refuses a push that creates or updates a file of .github/workflows when the credentials
// git used lack the workflow scope. The git error names the scope and not what to do about it.
export function isGitWorkflowScopeError(error: any): boolean {
  return /without \W?workflow\W? scope/i.test(String(error?.message || error || ''));
}

export interface GitCredentialsRetryDeps {
  /** Asks for credentials and gives them to git's credential helper. False when there is nothing to retry with. */
  askCredentials: (operation: string, error: any) => Promise<boolean>;
  /** Undoes what askCredentials changed: the credential helper, the git configuration, the remote URL */
  forgetCredentials: () => Promise<void>;
}

// Ask for credentials after an authentication error, then run the git operation again, once.
// Whatever the outcome, the error that leaves this function carries no credentials.
// Exported for unit tests, which replace the two steps that need a repository and a user.
export async function retryGitAfterAuthError<T>(
  operation: string,
  retryMessageKey: string,
  error: any,
  run: () => Promise<T>,
  deps: GitCredentialsRetryDeps = { askCredentials: handleGitAuthError, forgetCredentials: undoGitCredentialsChanges }
): Promise<T> {
  if (!isGitAuthError(error) || gitCredentialsNotAskedAgain) {
    throw redactGitError(error);
  }
  const credentialsUpdated = await deps.askCredentials(operation, error);
  if (!credentialsUpdated) {
    // No answer, or nothing an answer could be used for (SSH remote, no terminal): the next
    // fetch, pull or push of this command would only ask the same questions
    gitCredentialsNotAskedAgain = true;
    throw redactGitError(error);
  }
  uxLog("action", this, c.cyan(t(retryMessageKey)));
  try {
    return await run();
  } catch (retryError) {
    if (isGitAuthError(retryError)) {
      gitCredentialsNotAskedAgain = true;
      // Refused credentials must not stay in the credential helper, where every git command of
      // the machine would find them. What it held before comes back.
      await deps.forgetCredentials();
      uxLog("action", this, c.cyan(t('gitStillFailsWithTheseCredentials', { operation })), { alwaysVisible: true });
      uxLog("error", this, c.red(describeGitError(retryError)));
      uxLog("warning", this, c.yellow(t('gitCredentialsChecklist')));
    }
    throw redactGitError(retryError);
  }
}

/** Forgets what a previous git operation of the process decided (unit tests only). */
export function resetGitCredentialsStateForTests(): void {
  gitCredentialsNotAskedAgain = false;
  gitCredentialsUndo = null;
}

// One git operation, run again once with new credentials when the remote refuses the first attempt
async function runGitWithCredentialsRetry(
  operation: 'fetch' | 'pull' | 'push',
  retryMessageKey: string,
  argsOrOptions?: string[] | any,
  argsIfOptionsFirst?: string[]
): Promise<any> {
  // Handle both signatures: gitFetch(args) and gitFetch(options, args)
  let args: string[] = [];
  let options: any = {};
  if (Array.isArray(argsOrOptions)) {
    args = argsOrOptions;
  } else if (argsOrOptions && typeof argsOrOptions === 'object') {
    options = argsOrOptions;
    args = argsIfOptionsFirst || [];
  }
  const hasOptions = options.output !== undefined || options.displayCommand !== undefined;
  // The three methods have overloads that do not unify: called through any, with their args array
  const runOnce = async () => ((hasOptions ? git(options) : git()) as any)[operation](args);
  // Two sfdx-hardis processes fetching the same branch at once (the DevOps Pipeline runs one
  // promotion listing per step in parallel) collide on the ref lock of the branch they share.
  // The other fetch is about to finish: waiting a moment and fetching again is all it takes.
  const run = operation === 'fetch' ? () => retryWhileRefLocked(runOnce) : runOnce;
  try {
    return await run();
  } catch (error) {
    return retryGitAfterAuthError(operation, retryMessageKey, error, run);
  }
}

const GIT_REF_LOCK_ERROR = /cannot lock ref|Unable to create '[^']*\.lock'|unable to update local ref/i;
// The same words for a conflict no wait can solve: a ref named like a folder of other refs
// (origin/feature and origin/feature/x), which only a prune or a rename fixes
const GIT_REF_CONFLICT_ERROR = /exists; cannot create|cannot process '[^']*' and '[^']*' at the same time/i;

export async function retryWhileRefLocked<T>(run: () => Promise<T>, attempts = 4, delayMs = 1500): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error: any) {
      const message = String(error?.message || error);
      if (attempt >= attempts || !GIT_REF_LOCK_ERROR.test(message) || GIT_REF_CONFLICT_ERROR.test(message)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
}

// The same error, its message without the credentials a remote URL may carry: it goes on to
// callers that log it as it is
function redactGitError(error: any): any {
  if (error && typeof error.message === 'string') {
    error.message = redactUrlCredentials(error.message);
  }
  return error;
}

// Helper function to prompt for git credentials and give them to git's credential helper
async function handleGitAuthError(operation: string, error: any): Promise<boolean> {
  // Nobody can answer a prompt in a CI job or in an agent run, and neither can they in a
  // background --json run a VS Code panel started: no WebSocket to show the question in VS Code,
  // and no terminal to type in. Asking there waits forever, on a command that never answers.
  if (isCI || isAgentMode() || (!globalThis.webSocketClient && process.argv.includes('--json'))) {
    uxLog("error", this, c.red(t('gitFailedDueToAuthenticationErrorIn', { operation })));
    uxLog("error", this, c.red(describeGitError(error)));
    return false;
  }

  uxLog("warning", this, c.yellow(t('gitFailedDueToAuthenticationError', { operation })));
  // What git answered: without it, nobody can tell an expired token from a missing scope
  uxLog("action", this, c.cyan(t('gitRefusedByRemote', { operation, message: describeGitError(error) })));

  // git's credential helpers keep credentials for http(s) remotes only: checked before asking
  let originUrl: string;
  let remoteUrl: URL;
  try {
    const origin = await git({ output: false, displayCommand: false }).getConfig('remote.origin.url');
    if (!origin || !origin.value) {
      uxLog("error", this, c.red(t('couldNotRetrieveRemoteOriginUrl')));
      return false;
    }
    originUrl = origin.value;
    remoteUrl = parseHttpRemoteUrl(originUrl);
  } catch {
    // An SSH remote (git@host:group/repo.git) is not a URL either
    uxLog("action", this, c.cyan(t('onlyHttpRemoteUrlsAreSupportedFor')));
    return false;
  }

  uxLog("action", this, c.cyan(t('pleaseProvideYourGitCredentialsToContinue')));

  const usernamePrompt = await prompts({
    type: 'text',
    name: 'username',
    message: c.cyanBright(t('enterYourGitUsername')),
    description: t('descGitUsername'),
    validate: (value: string) => (value && value.trim().length > 0) || 'Username is required',
  });

  if (!usernamePrompt.username) {
    uxLog("action", this, c.cyan(t('gitUsernameIsRequiredToContinue')));
    return false;
  }

  const passwordPrompt = await prompts({
    type: 'text',
    name: 'password',
    // Its answer is never echoed, in a panel or in the log file
    sensitive: true,
    message: c.cyanBright(t('enterYourGitPasswordOrPersonalAccess')),
    description: t('descGitPassword'),
    validate: (value: string) => (value && value.trim().length > 0) || 'Password/PAT is required',
  });

  if (!passwordPrompt.password) {
    uxLog("action", this, c.cyan(t('gitPasswordPatIsRequiredToContinue')));
    return false;
  }

  // The remote URL is only touched when it names a user or holds a password, which both win
  // over the credential helper: an older sfdx-hardis wrote them there, and the clone URLs of
  // Azure DevOps and Bitbucket name a user. The password goes, and the user becomes the one who
  // just answered, so git asks the helper for theirs.
  const namedUserInUrl = remoteUrl.username !== '' || remoteUrl.password !== '';
  remoteUrl.username = '';
  remoteUrl.password = '';
  const urlWithoutCredentials = remoteUrl.toString();
  remoteUrl.username = namedUserInUrl ? usernamePrompt.username : '';
  const newOriginUrl = remoteUrl.toString();

  // The credentials are stored first: the remote URL does not change before git is known to
  // read them back
  const storeResult = await storeGitCredentials(
    { url: urlWithoutCredentials, username: usernamePrompt.username, password: passwordPrompt.password },
    process.cwd(),
    { forcedHelper: getEnvVar('SFDX_HARDIS_GIT_CREDENTIAL_HELPER') || undefined }
  );
  if (!storeResult.stored) {
    const reason = t(storeResult.error === 'lineBreak' ? 'gitCredentialsLineBreakNotAllowed' : 'gitNoCredentialHelperKeptCredentials');
    uxLog("action", this, c.cyan(t('gitCredentialsCouldNotBeStored', { message: reason })));
    return false;
  }
  gitCredentialsUndo = { undoStore: storeResult.undo, originUrlToRestore: null };
  if (newOriginUrl !== originUrl) {
    try {
      // Neither the command line nor its output is displayed: the previous URL may hold a token
      await git({ output: false, displayCommand: false }).remote(['set-url', 'origin', newOriginUrl]);
      gitCredentialsUndo.originUrlToRestore = originUrl;
      uxLog("action", this, c.cyan(t('gitRemoteUrlCredentialsRemoved')));
    } catch (e: any) {
      uxLog("action", this, c.cyan(t('failedToUpdateRemoteUrl', { message: describeGitError(e) })));
      await undoGitCredentialsChanges();
      return false;
    }
  }
  if (storeResult.configuredScope) {
    uxLog("action", this, c.cyan(t('gitCredentialHelperConfigured', { helper: storeResult.helper, scope: storeResult.configuredScope })));
  }
  uxLog("action", this, c.cyan(t('gitCredentialsStored', { helper: storeResult.helper })));
  if (storeResult.helper.split(', ').includes('store')) {
    // An action line: it must be read, and a panel shows nothing else after an answer
    uxLog("action", this, c.cyan(t('gitCredentialsStoredInPlainText')));
  }
  return true;
}

// The remote refused what handleGitAuthError stored: the credential helper, the git
// configuration and the remote URL go back to what they were. Nothing stays unless it worked.
async function undoGitCredentialsChanges(): Promise<void> {
  const undo = gitCredentialsUndo;
  gitCredentialsUndo = null;
  if (!undo) {
    return;
  }
  if (undo.originUrlToRestore) {
    try {
      await git({ output: false, displayCommand: false }).remote(['set-url', 'origin', undo.originUrlToRestore]);
    } catch (e: any) {
      uxLog("warning", this, c.yellow(t('failedToUpdateRemoteUrl', { message: describeGitError(e) })));
    }
  }
  await undo.undoStore();
  uxLog("log", this, c.grey(t('gitCredentialsForgotten')));
}

// An http(s) remote URL as a URL. A password typed by hand in it can hold a slash or a hash,
// which no URL parser accepts: what stands before the last @ of the host part is then dropped,
// since it is replaced anyway. Throws for anything that is not http(s), an SSH remote included.
function parseHttpRemoteUrl(remoteUrl: string): URL {
  let url: URL;
  try {
    url = new URL(remoteUrl);
  } catch (e) {
    if (!/^https?:\/\//i.test(remoteUrl)) {
      throw e;
    }
    url = new URL(remoteUrl.replace(/^(https?:\/\/)[^\s]*@/i, '$1'));
  }
  if (!['https:', 'http:'].includes(url.protocol)) {
    throw new Error('not an http(s) URL');
  }
  return url;
}

// Get local git branch name
export async function ensureGitBranch(branchName: string, options: any = { init: false, parent: 'current', logAsAction: false }) {
  if (!isGitRepo()) {
    if (options.init) {
      await ensureGitRepository({ init: true });
      isGitRepoCache = null;
    } else {
      return false;
    }
  }
  await gitFetch();
  const branches = await git().branch();
  const localBranches = await git().branchLocal();
  if (localBranches.current !== branchName) {
    if (branches.all.includes(branchName)) {
      // Existing branch: checkout & pull (fail early if it is checked out in another worktree)
      await assertBranchNotInOtherWorktree(branchName);
      await git().checkout(branchName);
      if (options.logAsAction) {
        uxLog("action", this, c.green(t('checkedOutGitBranch', { branchName: c.bold(branchName) })));
      }
      // await git().pull()
    } else {
      if (options?.parent === 'main') {
        // Create from main branch
        const mainBranch = branches.all.includes('main')
          ? 'main'
          : branches.all.includes('origin/main')
            ? 'main'
            : branches.all.includes('remotes/origin/main')
              ? 'main'
              : 'master';
        await git().checkout(mainBranch);
        await git().checkoutBranch(branchName, mainBranch);
      } else {
        // Not existing branch: create it from current branch
        await git().checkoutBranch(branchName, localBranches.current);
      }
      if (options.logAsAction) {
        uxLog("action", this, c.green(t('createdAndCheckedOutGitBranch', { branchName: c.bold(branchName) })));
      }
    }
  }
  return true;
}

export interface GitWorktreeInfo {
  path: string; // Absolute path of the worktree
  head?: string; // Commit hash currently checked out
  branch?: string; // Short branch name checked out (undefined when detached)
}

// List all git worktrees attached to the current repository
export async function listGitWorktrees(): Promise<GitWorktreeInfo[]> {
  let raw = '';
  try {
    raw = await git().raw(['worktree', 'list', '--porcelain']);
  } catch {
    // git worktree may be unavailable on very old git versions: assume a single worktree
    return [];
  }
  const blocks = raw
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
  return blocks
    .map((block) => {
      const info: GitWorktreeInfo = { path: '' };
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('worktree ')) {
          info.path = line.substring('worktree '.length).trim();
        } else if (line.startsWith('HEAD ')) {
          info.head = line.substring('HEAD '.length).trim();
        } else if (line.startsWith('branch ')) {
          info.branch = line.substring('branch '.length).trim().replace(/^refs\/heads\//, '');
        }
      }
      return info;
    })
    .filter((info) => info.path !== '');
}

// Returns the path of another worktree where branchName is checked out, or null if free
export async function getBranchWorktreePath(branchName: string): Promise<string | null> {
  const worktrees = await listGitWorktrees();
  if (worktrees.length === 0) {
    return null;
  }
  let currentRoot: string | null = null;
  try {
    currentRoot = path.resolve(await getGitRepoRoot());
  } catch {
    currentRoot = null;
  }
  for (const worktree of worktrees) {
    if (worktree.branch === branchName && (currentRoot === null || path.resolve(worktree.path) !== currentRoot)) {
      return worktree.path;
    }
  }
  return null;
}

// Throws a clear error when branchName is checked out in another git worktree, so callers fail with
// an actionable message instead of a cryptic "'<branch>' is already used by worktree at <path>" git error.
export async function assertBranchNotInOtherWorktree(branchName: string): Promise<void> {
  const branchWorktree = await getBranchWorktreePath(branchName);
  if (branchWorktree) {
    throw new SfError(t('branchAlreadyCheckedOutInWorktree', { branch: branchName, worktreePath: branchWorktree }));
  }
}

/**
 * Create (or check out) a work branch based on the latest state of a target branch, in a way that
 * is safe when the target branch is checked out in another git worktree.
 *
 * - Never checks out the target branch in the current worktree (so it cannot fail with
 *   "<target> is already checked out at <path>").
 * - Fetches origin/<target> and creates the new branch from it, falling back to the local <target> ref.
 * - If the branch already exists and is free, checks it out (resume work).
 * - If the branch is checked out in another worktree, throws a clear error.
 *
 * `refuseExisting` turns the resume into an error: a promotion branch is always assembled from
 * scratch on top of its target branch, so checking out a branch that already exists (or the
 * stale remote-tracking ref of one deleted on the remote) would silently carry its commits.
 */
export async function createWorkBranchFromTarget(
  branchName: string,
  targetBranch: string,
  options: { refuseExisting?: boolean } = {}
): Promise<void> {
  if (!isGitRepo()) {
    throw new SfError('[sfdx-hardis] You must be within a git repository');
  }

  // Refuse if the work branch is already checked out in another worktree
  await assertBranchNotInOtherWorktree(branchName);

  // Fetch the latest state of the target branch into its remote-tracking ref origin/<target>
  try {
    await gitFetch(['origin', targetBranch]);
  } catch (e) {
    uxLog("warning", this, c.yellow(t('unableToFetchTargetBranch', { branch: targetBranch, message: (e as Error).message })));
  }

  const localBranches = await git().branchLocal();
  // Resume an existing local branch
  if (localBranches.all.includes(branchName)) {
    if (options.refuseExisting === true) {
      throw new SfError(t('gitBranchAlreadyExistsLocally', { branch: branchName }));
    }
    await git().checkout(branchName);
    uxLog("action", this, c.green(t('checkedOutGitBranch', { branchName: c.bold(branchName) })));
    return;
  }

  // Resume a branch that exists only on origin (git creates the local tracking branch)
  const remoteBranches = await git().branch(['-r']);
  if (remoteBranches.all.includes(`origin/${branchName}`)) {
    if (options.refuseExisting === true) {
      throw new SfError(t('gitBranchAlreadyExistsOnRemote', { branch: branchName }));
    }
    await git().checkout(branchName);
    uxLog("action", this, c.green(t('checkedOutGitBranch', { branchName: c.bold(branchName) })));
    return;
  }

  // Determine the start point: prefer origin/<target>, fall back to the local <target> ref
  let startPoint: string | null = null;
  if (remoteBranches.all.includes(`origin/${targetBranch}`)) {
    startPoint = `origin/${targetBranch}`;
  } else if (localBranches.all.includes(targetBranch)) {
    startPoint = targetBranch;
  }
  if (startPoint === null) {
    throw new SfError(t('unableToFindTargetBranchToBranchFrom', { branch: targetBranch }));
  }

  // Create the work branch from the start point. --no-track keeps it upstream-less until
  // hardis:work:save pushes it with -u (matching the behavior of branching from a local ref).
  await git().checkout(['-b', branchName, '--no-track', startPoint]);
  uxLog("action", this, c.green(t('createdAndCheckedOutGitBranch', { branchName: c.bold(branchName) })));
}

/**
 * True when a branch with this name exists locally or on origin.
 *
 * Origin is asked by fetching that one branch, through gitFetch so that an authentication error
 * gets the usual credentials prompt, and a branch created by a teammate since the last fetch is
 * found. When origin has no such branch, a remote-tracking ref left behind by a branch deleted
 * there is removed, so that createWorkBranchFromTarget does not refuse a name that is free again.
 */
export async function workBranchExists(branchName: string): Promise<boolean> {
  const localBranches = await git().branchLocal();
  if (localBranches.all.includes(branchName)) {
    return true;
  }
  const trackingRef = `refs/remotes/origin/${branchName}`;
  try {
    await gitFetch(['origin', `+refs/heads/${branchName}:${trackingRef}`]);
    return true;
  } catch (e) {
    const remoteBranches = await git().branch(['-r']);
    const trackedBefore = remoteBranches.all.includes(`origin/${branchName}`);
    if (describeGitError(e).toLowerCase().includes("couldn't find remote ref")) {
      // Origin answered: the branch does not exist there
      if (trackedBefore) {
        await git().raw(['branch', '-d', '-r', `origin/${branchName}`]);
      }
      return false;
    }
    // Origin could not be asked: fall back to the remote-tracking refs of the last fetch, which can
    // miss a branch (a shallow or single-branch clone in CI fetches only one), so say so. "action":
    // this runs right after a prompt, where VS Code shows nothing else.
    uxLog("action", this, c.yellow(t('workBranchRemoteCheckFailed', { branch: branchName, message: describeGitError(e) })));
    return trackedBefore;
  }
}

/**
 * The first free work branch name: the name itself, else the name followed by -2, -3...
 * Used when nobody can be asked for another name (CI, --agent).
 */
export async function firstFreeWorkBranchName(branchName: string): Promise<string> {
  let candidate = branchName;
  for (let suffix = 2; await workBranchExists(candidate); suffix++) {
    candidate = `${branchName}-${suffix}`;
  }
  return candidate;
}

// Checks that current git status is clean.
export async function checkGitClean(options: any) {
  if (!isGitRepo()) {
    throw new SfError('[sfdx-hardis] You must be within a git repository');
  }
  const gitStatus = await git({ output: true }).status();
  if (gitStatus.files.length > 0) {
    const localUpdates = gitStatus.files
      .map((fileStatus: FileStatusResult) => {
        return `(${fileStatus.working_dir}) ${getSfdxFileLabel(fileStatus.path)}`;
      })
      .join('\n');
    if (options.allowStash) {
      try {
        await execCommand('git add --all', this, { output: true, fail: true });
        await execCommand('git stash', this, { output: true, fail: true });
        // Say it: a file somebody was writing disappears from the working tree here, and a
        // "git stash" line among the commands does not tell anyone where it went
        uxLog("action", this, c.cyan(t('uncommittedChangesStashed', { localUpdates })));
      } catch (e) {
        uxLog("warning", this, c.yellow(c.bold(t('youMightNeedToRunTheFollowing'))));
        uxLog("warning", this, c.yellow(c.bold(t('gitConfigSystemCoreLongpathsTrue'))));
        throw e;
      }
    } else {
      const warningMessage = t('branchIsNotCleanCommitOrResetLocalUpdates', {
        branch: c.bold(gitStatus.current),
        localUpdates: c.yellow(localUpdates),
      });
      uxLog("warning", this, c.yellow(warningMessage));
      throw new SfError(
        `[sfdx-hardis] ${warningMessage}`
      );
    }
  }
}

// Shortcut to add, commit and push
export async function gitAddCommitPush(
  options: any = {
    init: false,
    pattern: './*',
    commitMessage: 'chore(sfdx-hardis): automated update',
    branch: null,
  }
) {
  if (!isGitRepo()) {
    if (options.init) {
      // Initialize git repo
      await execCommand('git init -b main', this);
      isGitRepoCache = null;
      await git().checkoutBranch(options.branch || 'dev', 'main');
    }
  }
  // Add, commit & push
  const currentgitBranch = (await git().branchLocal()).current;
  await git()
    .add(options.pattern || './*')
    .commit(options.commitMessage || 'chore(sfdx-hardis): automated update');
  await gitPush(['-u', 'origin', currentgitBranch]);
}

// Normalize git FileStatus path
export function normalizeFileStatusPath(fileStatusPath: string, config): string {
  if (fileStatusPath.startsWith('"')) {
    fileStatusPath = fileStatusPath.substring(1);
  }
  if (fileStatusPath.endsWith('"')) {
    fileStatusPath = fileStatusPath.slice(0, -1);
  }
  if (config.gitRootFolderPrefix) {
    fileStatusPath = fileStatusPath.replace(config.gitRootFolderPrefix, '');
  }
  return fileStatusPath;
}

/* Ex: force-app/main/default/layouts/Opportunity-Opportunity %28Marketing%29 Layout.layout-meta.xml
   becomes layouts/Opportunity-Opportunity (Marketing Layout).layout-meta.xml */
export function getSfdxFileLabel(filePath: string) {
  const cleanStr = decodeURIComponent(
    filePath.replace('force-app/main/default/', '').replace('force-app/main/', '').replace('"', '')
  );
  const dotNumbers = (filePath.match(/\./g) || []).length;
  if (dotNumbers > 1) {
    const m = /(.*)\/(.*)\..*\..*/.exec(cleanStr);
    if (m && m.length >= 2) {
      return cleanStr.replace(m[1], c.cyan(m[1])).replace(m[2], c.bold(c.yellow(m[2])));
    }
  } else {
    const m = /(.*)\/(.*)\..*/.exec(cleanStr);
    if (m && m.length >= 2) {
      return cleanStr.replace(m[2], c.yellow(m[2]));
    }
  }
  return cleanStr;
}
