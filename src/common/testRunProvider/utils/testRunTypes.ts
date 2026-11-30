// Provider-neutral types of the test run gates (testRunsPreDeploy / testRunsPostDeploy).
// Every provider converts these to and from its own API inside its class.
import type { CommonPullRequestInfo } from '../../gitProvider/index.js';

/** Config keys of the two gate lists. */
export const TEST_RUNS_PRE_DEPLOY_KEY = 'testRunsPreDeploy';
export const TEST_RUNS_POST_DEPLOY_KEY = 'testRunsPostDeploy';
/** Config key of the test tools a project uses: a gate may only use a declared one. Project config only. */
export const TEST_RUN_PROVIDERS_KEY = 'testRunProviders';

/**
 * One test tool declared in testRunProviders, with its non-secret settings. Secrets stay in CI/CD
 * variables, and a variable wins over a setting written here.
 */
export interface TestRunProviderDeclaration {
  provider: string;
  // TestZeus: API and application URLs
  baseUrl?: string;
  appUrl?: string;
  // Xray: region of the Xray Cloud API
  region?: string;
}

/** Whether a declared test tool accepts the settings sfdx-hardis has for it. */
export interface TestRunProviderConnection {
  connected: boolean;
  // What to do when it is not connected
  detail: string | null;
  // 'env' when its credentials come from CI/CD variables, null when it needs none
  tokenSource: string | null;
}

export type TestRunWhen = 'pre-deploy' | 'post-deploy';

/**
 * check: read the latest results the test tool already has.
 * run: start the tests and wait for their results (pre-deploy only).
 * Post-deployment gates always start their tests without waiting.
 */
export type TestRunMode = 'check' | 'run';
export const TEST_RUN_MODES: TestRunMode[] = ['check', 'run'];

/** tickets: the tests linked to tickets. suites: named test suites. */
export type TestRunScopeKind = 'tickets' | 'suites';
export const TEST_RUN_SCOPES: TestRunScopeKind[] = ['tickets', 'suites'];

/** Level a gate was declared at. */
export type TestRunGateOrigin = 'project' | 'branch' | 'pull-request';

/** One gate, as written in .sfdx-hardis.yml, a branch config or a Pull Request config. */
export interface TestRunGate {
  id: string;
  label?: string;
  provider: string;
  // Pre-deployment gates only. Default: check
  mode?: TestRunMode;
  // Default: tickets
  scope?: TestRunScopeKind;
  // Replaces the tickets of the Pull Requests of the deployment
  tickets?: string[];
  suites?: string[];
  // Name or id of the environment in the test tool. Default: testRunEnvironment of the branch config, then <projectName>_<branch>
  environment?: string;
  // User the tests run as, a plain value: credentials always stay in the test tool
  testUsername?: string;
  // check: a result older than this counts as missing
  maxAgeDays?: number;
  // run: how long to wait for the results. Default: 60
  timeoutMinutes?: number;
  allowFailure?: boolean;
  stopImmediatelyIfFailure?: boolean;
  // A ticket without any linked test fails the gate
  requireTestsPerTicket?: boolean;
  includeTargetBranches?: string[];
  excludeTargetBranches?: string[];
  // Provider specific settings
  parameters?: Record<string, any>;
  // Attached when the gates are loaded
  when?: TestRunWhen;
  origin?: TestRunGateOrigin;
  pullRequest?: CommonPullRequestInfo;
}

/** Org a gate tests, as the test tool knows it. Never carries a credential. */
export interface TestRunEnvironment {
  // Git branch of the org
  branch: string;
  // Name or id of the environment in the test tool
  name: string;
  // Plain values given to tools that run in the CI job
  orgUrl?: string;
  username?: string;
}

/** What a provider is asked to check or run. */
export interface TestRunScope {
  gate: TestRunGate;
  when: TestRunWhen;
  tickets: string[];
  suites: string[];
  environment: TestRunEnvironment;
  maxAgeDays?: number;
  // run mode: the caller waits for the results
  wait: boolean;
  // The job is a validation (deployment simulation), not a deployment
  checkOnly: boolean;
}

/** A run started in the test tool. */
export interface TestRunRef {
  id: string;
  url?: string;
  label?: string;
}

export type TestRunTestStatus = 'passed' | 'failed' | 'skipped' | 'missing' | 'running';

export interface TestRunTestResult {
  name: string;
  status: TestRunTestStatus;
  ticket?: string;
  suite?: string;
  run?: TestRunRef;
  finishedAt?: string;
  message?: string;
}

/** What startRun returns: the runs it started, and the results when it already has them. */
export interface TestRunStartResult {
  runs: TestRunRef[];
  tests?: TestRunTestResult[];
}

export type TestRunGateStatus = 'passed' | 'failed' | 'missing' | 'running' | 'triggered' | 'skipped' | 'error';

export type TestRunSkippedCode =
  | 'branch-not-targeted'
  | 'feature-branch'
  | 'skip-keyword'
  | 'skip-env-var'
  | 'stopped-by-failure'
  | 'no-source-branch'
  | 'invalid-definition'
  | 'not-checkable';

/** Outcome of one gate in this job: shown in the PR comment, the notification and the extension. */
export interface TestRunGateResult {
  id: string;
  label: string;
  provider: string;
  providerLabel: string;
  when: TestRunWhen;
  mode: TestRunMode | 'trigger';
  environment: string;
  branch: string;
  status: TestRunGateStatus;
  // The failure stops this job
  blocking: boolean;
  allowFailure: boolean;
  tests: TestRunTestResult[];
  runs: TestRunRef[];
  // Tickets of the scope without any linked test
  ticketsWithoutTests: string[];
  skippedCode?: TestRunSkippedCode;
  skippedReason?: string;
  message?: string;
  // Why the status is error, for the UIs: the gate is wrong, its tool is not declared, or not connected
  errorCode?: 'invalid-definition' | 'provider-not-declared' | 'provider-not-connected';
  origin?: TestRunGateOrigin;
  pullRequestId?: number;
}
