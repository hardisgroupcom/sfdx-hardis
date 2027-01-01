// Entry point of the shared utilities. It only re-exports: each function lives in the file of its topic.
// A module loaded at startup must import the file of the topic instead: this one reaches most of src/common.
export { isCI, isAgentMode } from './envUtils.js';
export { uxLog, stripAnsi } from './uxLog.js';
export type { UxLogOptions } from './uxLog.js';
export { uxLogTable, humanizeObjectKeys, bool2emoji, elapseStart, elapseEnd } from './uxLogHelpers.js';
export {
  git,
  isGitRepo,
  getGitRepoName,
  getGitRepoUrl,
  gitHasLocalUpdates,
  ensureGitRepository,
  getGitRepoRoot,
  formatBranchForConfig,
  getCurrentGitBranch,
  getLatestGitCommit,
  selectGitBranch,
  gitCheckOutRemote,
  isGitAuthError,
  redactUrlCredentials,
  describeGitError,
  gitFetch,
  gitPull,
  gitPush,
  isGitWorkflowScopeError,
  retryGitAfterAuthError,
  resetGitCredentialsStateForTests,
  retryWhileRefLocked,
  ensureGitBranch,
  listGitWorktrees,
  getBranchWorktreePath,
  assertBranchNotInOtherWorktree,
  createWorkBranchFromTarget,
  workBranchExists,
  firstFreeWorkBranchName,
  checkGitClean,
  gitAddCommitPush,
  normalizeFileStatusPath,
  getSfdxFileLabel,
} from './gitCommands.js';
export type { GitInstanceOptions, GitCredentialsRetryDeps, GitWorktreeInfo } from './gitCommands.js';
export {
  checkSfdxPlugin,
  checkAppDependency,
  isSfPerformanceEnhanced,
  applySfPerformanceEnv,
  execSfdxJson,
  execCommand,
} from './execUtils.js';
export type { ExecCommandRetryOptions, ExecCommandOptions } from './execUtils.js';
export {
  createTempDir,
  removeTempDir,
  copyLocalSfdxInfo,
  restoreLocalSfdxInfo,
  isMonitoringJob,
  killBoringExitHandlers,
  isDockerRunning,
  getExecutionContext,
} from './executionContextUtils.js';
export { promptInstanceUrl, buildOrgSlugFromInstanceUrl } from './instanceUrlUtils.js';
export { mergeObjectPropertyLists, removeObjectPropertyLists, filterPackageXml, shouldRetainMember } from './packageXmlFilterUtils.js';
export { catchMatches, countRegexMatches, extractRegexGroups, extractRegexMatches, extractRegexMatchesMultipleGroups } from './regexUtils.js';
export { arrayUniqueByKey, arrayUniqueByKeys, getNested, sortCrossPlatform } from './collectionUtils.js';
export { generateReports } from './reportGenerationUtils.js';
export { generateExternalClientAppMetadata, generateSSLCertificate } from './sslCertificateUtils.js';
export { findJsonInString, replaceJsonInString } from './jsonInStringUtils.js';
