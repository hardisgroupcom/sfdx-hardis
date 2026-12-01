// Provider-neutral types of the external tests (externalTestsPreDeploy / externalTestsPostDeploy).
// Every provider converts these to and from its own API inside its class.
import type { CommonPullRequestInfo } from '../../gitProvider/index.js';

/** Config keys of the two gate lists. */
export const EXTERNAL_TESTS_PRE_DEPLOY_KEY = 'externalTestsPreDeploy';
export const EXTERNAL_TESTS_POST_DEPLOY_KEY = 'externalTestsPostDeploy';
/** Config key of the test tools a project uses: a gate may only use a declared one. Project config only. */
export const EXTERNAL_TEST_PROVIDERS_KEY = 'externalTestProviders';

/**
 * What a test tool can do. tests: read and run tests (external tests, gates). test-cases: write test
 * cases (hardis:ticket:test-cases:upsert).
 */
export type ExternalTestProviderCapability = 'tests' | 'test-cases';

/**
 * One test tool declared in externalTestProviders, with its non-secret settings. Secrets stay in CI/CD
 * variables, and a variable wins over a setting written here.
 */
export interface ExternalTestProviderDeclaration {
  provider: string;
  // What the `provider` of an external test names: the provider key when not given. Required to
  // declare a tool twice, such as two generic commands (aer, playwright)
  id?: string;
  // TestZeus: API and application URLs
  baseUrl?: string;
  appUrl?: string;
  // Xray: region of the Xray Cloud API
  region?: string;
  // Generic command: name of the tool its commands run (ex: aer), shown instead of "Generic command"
  label?: string;
  // Generic command: prints the latest results (mode check), runs or starts the tests (mode run,
  // post-deployment external tests), and whether the tests need an org (default true)
  checkCommand?: string;
  runCommand?: string;
  needsOrg?: boolean;
}

/**
 * A secret a test tool reads from a variable. In CI/CD it is a variable of the pipeline; VS Code asks for
 * it, keeps it in its secret storage, and passes it to the commands it runs. Never its value: only its name.
 */
export interface ExternalTestCredential {
  variable: string;
  label: string;
  // False for a value that is not a secret, shown as it is typed (an email)
  secret?: boolean;
}

/** One way to sign in to a test tool (a token, or an email and a password): the variables it reads, all of them needed. */
export interface ExternalTestCredentialMethod {
  id: string;
  label: string;
  credentials: ExternalTestCredential[];
}

/**
 * One field of the editor of an external test, for one test tool, in the order VS Code shows it. The
 * properties of an external test (mode, suites...) are described by the JSON schema; a setting of
 * the tool (parameters.<name>) is described here.
 */
export interface ExternalTestGateField {
  // A property of the external test, or parameters.<name>
  key: string;
  // essential: first; tests: which tests; advanced: folded, rarely changed
  group: 'essential' | 'tests' | 'advanced';
  // Shown only when another field has one of these values (its default when it is empty)
  showWhen?: { key: string; values: string[] };
  // Replaces the description of the schema, said for this tool
  description?: string;
  // parameters.<name> only: what the schema would say
  label?: string;
  kind?: 'text' | 'command' | 'boolean';
  default?: string | boolean;
  placeholder?: string;
}

/** Whether a declared test tool accepts the settings sfdx-hardis has for it. */
export interface ExternalTestProviderConnection {
  connected: boolean;
  // What to do when it is not connected
  detail: string | null;
  // 'env' when its credentials come from CI/CD variables, null when it needs none
  tokenSource: string | null;
}

export type ExternalTestWhen = 'pre-deploy' | 'post-deploy';

/**
 * check: read the latest results the test tool already has.
 * run: start the tests and wait for their results (pre-deploy only).
 * Post-deployment gates always start their tests without waiting.
 */
export type ExternalTestMode = 'check' | 'run';
export const EXTERNAL_TEST_MODES: ExternalTestMode[] = ['check', 'run'];

/** tickets: the tests linked to tickets. suites: named test suites. */
export type ExternalTestScopeKind = 'tickets' | 'suites';
export const EXTERNAL_TEST_SCOPES: ExternalTestScopeKind[] = ['tickets', 'suites'];

/** Level a gate was declared at. */
export type ExternalTestGateOrigin = 'project' | 'branch' | 'pull-request';

/** One gate, as written in .sfdx-hardis.yml, a branch config or a Pull Request config. */
export interface ExternalTestGate {
  id: string;
  label?: string;
  provider: string;
  // Pre-deployment gates only. Default: check
  mode?: ExternalTestMode;
  // Default: tickets
  scope?: ExternalTestScopeKind;
  // Replaces the tickets of the Pull Requests of the deployment
  tickets?: string[];
  suites?: string[];
  // Name or id of the environment in the test tool. Default: externalTestEnvironment of the branch config, then <projectName>_<branch>
  environment?: string;
  // User the tests run as, a plain value: credentials always stay in the test tool
  externalTestUsername?: string;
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
  when?: ExternalTestWhen;
  origin?: ExternalTestGateOrigin;
  pullRequest?: CommonPullRequestInfo;
}

/** Org a gate tests, as the test tool knows it. Never carries a credential. */
export interface ExternalTestEnvironment {
  // Git branch of the org
  branch: string;
  // Name or id of the environment in the test tool
  name: string;
  // Plain values given to tools that run in the CI job
  orgUrl?: string;
  username?: string;
}

/** What a provider is asked to check or run. */
export interface ExternalTestScope {
  gate: ExternalTestGate;
  when: ExternalTestWhen;
  tickets: string[];
  suites: string[];
  environment: ExternalTestEnvironment;
  maxAgeDays?: number;
  // run mode: the caller waits for the results
  wait: boolean;
  // The job is a validation (deployment simulation), not a deployment
  checkOnly: boolean;
}

/** A run started in the test tool. */
export interface ExternalTestRunRef {
  id: string;
  url?: string;
  label?: string;
}

export type ExternalTestStatus = 'passed' | 'failed' | 'skipped' | 'missing' | 'running';

export interface ExternalTestResult {
  name: string;
  status: ExternalTestStatus;
  ticket?: string;
  suite?: string;
  run?: ExternalTestRunRef;
  finishedAt?: string;
  // How long the test ran, when the tool says when it started and ended
  durationSeconds?: number;
  message?: string;
  // The tests a suite run ran, each with its own result
  children?: ExternalTestResult[];
}

/** What startRun returns: the runs it started, and the results when it already has them. */
export interface ExternalTestStartResult {
  runs: ExternalTestRunRef[];
  tests?: ExternalTestResult[];
}

// unknown: outside a CI job, the test tool is not connected, so nothing is known of its tests
export type ExternalTestGateStatus = 'passed' | 'failed' | 'missing' | 'running' | 'triggered' | 'skipped' | 'error' | 'unknown';

export type ExternalTestSkippedCode =
  | 'branch-not-targeted'
  | 'feature-branch'
  | 'skip-keyword'
  | 'skip-env-var'
  | 'stopped-by-failure'
  | 'no-source-branch'
  | 'invalid-definition'
  | 'not-checkable';

/** Outcome of one gate in this job: shown in the PR comment, the notification and the extension. */
export interface ExternalTestGateResult {
  id: string;
  label: string;
  provider: string;
  providerLabel: string;
  when: ExternalTestWhen;
  mode: ExternalTestMode | 'trigger';
  environment: string;
  branch: string;
  status: ExternalTestGateStatus;
  // The failure stops this job
  blocking: boolean;
  allowFailure: boolean;
  tests: ExternalTestResult[];
  runs: ExternalTestRunRef[];
  // Tickets of the scope without any linked test
  ticketsWithoutTests: string[];
  skippedCode?: ExternalTestSkippedCode;
  skippedReason?: string;
  message?: string;
  // Why the status is error, for the UIs: the gate is wrong, its tool is not declared, or not connected
  errorCode?: 'invalid-definition' | 'provider-not-declared' | 'provider-not-connected';
  origin?: ExternalTestGateOrigin;
  pullRequestId?: number;
}
