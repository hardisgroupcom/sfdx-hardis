import c from 'chalk';
import { SfError } from '@salesforce/core';
import { getConfig, getEnvVar } from '../../config/index.js';
import { CommonPullRequestInfo, GitProvider } from '../gitProvider/index.js';
import { getCurrentGitBranch, uxLog } from './index.js';
import { t } from './i18n.js';
import { listMajorOrgs } from './orgConfigUtils.js';
import { isMajorBranchCheckMode } from './majorBranchCheckUtils.js';
import { getPullRequestScopedSfdxHardisConfig, listAllPullRequestsForCurrentScope } from './pullRequestUtils.js';
import { buildActionTargetBranchCandidates, DEV_SANDBOXES_BRANCH_NAME, evaluateActionBranchFilter } from './actionUtils.js';
import { computeCommitsSummary, getPullRequestData, setPullRequestData } from './gitUtils.js';
import { isDeploymentActionsDisabled, isDraftPullRequest } from './prePostCommandUtils.js';
import { getTestRunProvider, isDeclaredTestRunProvider, isKnownTestRunProvider, TEST_RUN_PROVIDER_KEYS } from '../testRunProvider/index.js';
import { describeTestRunOutcome, isTestRunFailureStatus } from '../testRunProvider/utils/testRunFormat.js';
import type { TestRunProviderRoot } from '../testRunProvider/testRunProviderRoot.js';
import {
  TEST_RUN_MODES,
  TEST_RUN_SCOPES,
  TEST_RUNS_POST_DEPLOY_KEY,
  TEST_RUNS_PRE_DEPLOY_KEY,
  TestRunGate,
  TestRunGateResult,
  TestRunGateStatus,
  TestRunProviderConnection,
  TestRunScope,
  TestRunSkippedCode,
  TestRunTestResult,
  TestRunWhen,
} from '../testRunProvider/utils/testRunTypes.js';

const DEFAULT_TIMEOUT_MINUTES = 60;
const LOG_PREFIX = '[TestRuns]';

/** Everything the evaluation of a gate list needs to know about the job, whoever runs it. */
export interface TestRunContext {
  when: TestRunWhen;
  // A validation job (or a check asked from the command line), not a deployment
  checkOnly: boolean;
  pullRequest: CommonPullRequestInfo | null;
  targetBranch: string;
  // Branch of the Pull Request: its org is the environment of the pre-deployment gates
  sourceBranch: string | null;
  // Pull Requests whose own gates (scripts/actions/.sfdx-hardis.<PR>.yml) apply
  pullRequests: CommonPullRequestInfo[];
  // Ticket ids of the deployment, read only when a gate needs them
  getTickets: () => Promise<string[]>;
}

export interface TestRunEvaluationOptions {
  // Read the latest results only, whatever the mode of the gates (command line status, VS Code)
  readOnly?: boolean;
  // Run the tests of the gates even when their mode is check (on demand run)
  forceRun?: boolean;
  // Only these gates
  gateIds?: string[];
}

/**
 * Entry point of the deployment jobs, called with the deployment actions of the same phase.
 * - pre-deploy: the gates check or run the tests on the org of the source branch. A failure blocks
 *   a validation job (not on a draft, nor with allowFailure), and only warns in a deployment job.
 * - post-deploy: after a real deployment only, the gates start their tests on the target org,
 *   never wait for them and never block.
 */
export async function executeTestRunGates(when: TestRunWhen, options: { success: boolean; checkOnly: boolean }): Promise<void> {
  if (isMajorBranchCheckMode()) {
    return;
  }
  if (when === 'post-deploy' && (options.checkOnly || !options.success)) {
    return;
  }
  const context = await buildPipelineTestRunContext(when, options.checkOnly);
  const gates = await loadTestRunGates(context);
  if (gates.length === 0) {
    return;
  }
  const phaseLabel = t(when === 'pre-deploy' ? 'testRunsPreDeployLabel' : 'testRunsPostDeployLabel');
  uxLog('action', this, c.cyan(`${LOG_PREFIX} ${t('testRunsPhaseStart', { phase: phaseLabel, count: gates.length })}`));
  const results = await evaluateTestRunGates(gates, context);
  // Both phases of the job are shown together in the comment and the notification
  const prData = getPullRequestData();
  const otherPhase = (prData.testRuns || []).filter((result: TestRunGateResult) => result.when !== when);
  setPullRequestData({ testRuns: [...otherPhase, ...results] });
  if (when === 'pre-deploy' && !options.checkOnly && results.some((result) => isTestRunFailureStatus(result.status))) {
    uxLog('warning', this, c.yellow(`${LOG_PREFIX} ${t('testRunGatesDeploymentWarnOnly')}`));
  }
  const blocking = results.filter((result) => result.blocking);
  if (blocking.length > 0) {
    await failOnBlockingTestRunGates(blocking);
  }
}

/**
 * Context of one Pull Request, for the commands: its own gates, its tickets read from its title,
 * description and branch name. `checkOnly` is true: what a validation job of it would decide.
 */
export async function buildPullRequestTestRunContext(
  pullRequest: CommonPullRequestInfo,
  when: TestRunWhen
): Promise<TestRunContext> {
  return {
    when,
    checkOnly: true,
    pullRequest,
    targetBranch: pullRequest.targetBranch,
    sourceBranch: pullRequest.sourceBranch || null,
    pullRequests: [pullRequest],
    getTickets: memoize(async () => {
      const { TicketProvider } = await import('../ticketProvider/index.js');
      // The commits carry the tickets of the User Stories a promotion (integration -> uat) brings
      const commits = await GitProvider.getInstance()
        .then((gitProvider) => gitProvider?.listPullRequestCommits(pullRequest.idNumber) ?? null)
        .catch(() => null);
      const text = [pullRequest.title, pullRequest.description, pullRequest.sourceBranch, ...(commits || []).map((commit) => commit.message)]
        .filter(Boolean)
        .join('\n');
      const tickets = await TicketProvider.getProvidersTicketsFromString(text, { commits: [] } as any);
      return uniqueTicketIds(tickets);
    }),
  };
}

/**
 * Context of a branch with no Pull Request (DevOps Pipeline branch status): the post-deployment
 * gates that target it and the project gates, read on its own org.
 */
/**
 * Contexts of the status of a branch, read on its own org: the pre-deployment gates of each of its
 * next steps (mergeTargets of its branch config: the branch is their source), then its own
 * post-deployment gates (the branch is their target).
 */
export async function buildBranchStatusTestRunContexts(branch: string): Promise<TestRunContext[]> {
  const branchConfig = await readBranchConfig(branch);
  const nextBranches: string[] = Array.isArray(branchConfig?.mergeTargets) ? branchConfig.mergeTargets.map(String).filter(Boolean) : [];
  return [
    ...nextBranches.map((target) => ({ ...buildBranchTestRunContext(target), when: 'pre-deploy' as TestRunWhen, sourceBranch: branch })),
    { ...buildBranchTestRunContext(branch), when: 'post-deploy' as TestRunWhen },
  ];
}

export function buildBranchTestRunContext(branch: string): TestRunContext {
  return {
    when: 'post-deploy',
    checkOnly: true,
    pullRequest: null,
    targetBranch: branch,
    sourceBranch: branch,
    pullRequests: [],
    getTickets: async () => [],
  };
}

/**
 * Gates of the phase, in order: project, then branch of the target, then each Pull Request of the
 * scope. They add up. Each one gets its phase, its origin and its Pull Request.
 */
export async function loadTestRunGates(context: TestRunContext): Promise<TestRunGate[]> {
  const key = context.when === 'pre-deploy' ? TEST_RUNS_PRE_DEPLOY_KEY : TEST_RUNS_POST_DEPLOY_KEY;
  const gates: TestRunGate[] = [];
  const projectConfig = await getConfig('project');
  for (const gate of asGateList(projectConfig[key])) {
    gates.push({ ...gate, when: context.when, origin: 'project' });
  }
  const branchConfig = await readBranchConfig(context.targetBranch);
  for (const gate of asGateList(branchConfig?.[key])) {
    gates.push({ ...gate, when: context.when, origin: 'branch' });
  }
  for (const pullRequest of context.pullRequests) {
    const prConfig: any = await getPullRequestScopedSfdxHardisConfig(pullRequest);
    for (const gate of asGateList(prConfig?.[key])) {
      gates.push({
        ...gate,
        // A Pull Request testUsername applies to the gates of that Pull Request only
        testUsername: gate.testUsername || prConfig?.testUsername || undefined,
        when: context.when,
        origin: 'pull-request',
        pullRequest,
      });
    }
  }
  return gates;
}

/** Evaluate the gates in order and return one result per gate. Never throws for a gate. */
export async function evaluateTestRunGates(
  gates: TestRunGate[],
  context: TestRunContext,
  options: TestRunEvaluationOptions = {}
): Promise<TestRunGateResult[]> {
  const results: TestRunGateResult[] = [];
  const majorBranchNames = (await listMajorOrgs()).map((majorOrg: any) => majorOrg.branchName).filter(Boolean);
  const seenIds = new Set<string>();
  // Each test tool is checked once per evaluation, before its first gate
  const connections = new Map<string, Promise<TestRunProviderConnection>>();
  let stoppedBy: string | null = null;
  for (const gate of gates) {
    if (options.gateIds && options.gateIds.length > 0 && !options.gateIds.includes(gate.id)) {
      continue;
    }
    const duplicate = gate.id && seenIds.has(gate.id);
    seenIds.add(gate.id);
    let result: TestRunGateResult;
    if (stoppedBy) {
      result = buildSkippedResult(gate, context, 'stopped-by-failure', t('testRunStoppedByFailure', { label: stoppedBy }));
    } else {
      result = await evaluateOneGate(gate, context, options, { majorBranchNames, duplicate: Boolean(duplicate), connections });
    }
    results.push(result);
    logGateResult(result, options.readOnly === true);
    if (isTestRunFailureStatus(result.status) && gate.stopImmediatelyIfFailure === true && !stoppedBy) {
      stoppedBy = result.label;
    }
  }
  return results;
}

async function buildPipelineTestRunContext(when: TestRunWhen, checkOnly: boolean): Promise<TestRunContext> {
  const pullRequest = await GitProvider.getPullRequestInfo({ useCache: true });
  const targetBranch = pullRequest?.targetBranch || (await getCurrentGitBranch({ formatted: true })) || '';
  return {
    when,
    checkOnly,
    pullRequest,
    targetBranch,
    sourceBranch: pullRequest?.sourceBranch || null,
    // The kill switch of the Pull Request scope (issue #2115) also stops reading the Pull Request gates
    pullRequests: isDeploymentActionsDisabled(await getConfig('branch')) ? [] : await listAllPullRequestsForCurrentScope(checkOnly),
    getTickets: memoize(async () => {
      const prData = getPullRequestData();
      if (Array.isArray(prData.tickets)) {
        return uniqueTicketIds(prData.tickets);
      }
      // A deployment job computes the summary after the deployment: compute it once now
      const commitsSummary = await computeCommitsSummary(checkOnly, pullRequest);
      setPullRequestData({ tickets: commitsSummary.tickets });
      return uniqueTicketIds(commitsSummary.tickets);
    }),
  };
}

async function evaluateOneGate(
  gate: TestRunGate,
  context: TestRunContext,
  options: TestRunEvaluationOptions,
  facts: { majorBranchNames: string[]; duplicate: boolean; connections: Map<string, Promise<TestRunProviderConnection>> }
): Promise<TestRunGateResult> {
  // SKIP_TEST_RUNS (variable or keyword) also lets a validation through an invalid gate
  const overrideSkip = getOverrideSkip(gate, context);
  if (overrideSkip) {
    return buildSkippedResult(gate, context, overrideSkip.code, overrideSkip.reason);
  }

  // Definition
  const projectConfig = await getConfig('project');
  const definitionErrors = getGateDefinitionErrors(gate, context.when, facts.duplicate);
  let errorCode: TestRunGateResult['errorCode'] = definitionErrors.length > 0 ? 'invalid-definition' : undefined;
  // A gate may only use a test tool the project declares in testRunProviders
  if (definitionErrors.length === 0 && !isDeclaredTestRunProvider(gate.provider, projectConfig)) {
    definitionErrors.push(t('testRunProviderNotDeclared', { id: gate.id, provider: gate.provider }));
    errorCode = 'provider-not-declared';
  }
  let provider: TestRunProviderRoot | null = null;
  if (definitionErrors.length === 0) {
    provider = await getTestRunProvider(gate.provider, projectConfig);
    definitionErrors.push(...provider.getDefinitionErrors(gate, context.when));
    const runs = context.when === 'post-deploy' || (gate.mode === 'run' && !options.readOnly) || options.forceRun === true;
    if (runs && !options.readOnly && !provider.supportsRun()) {
      definitionErrors.push(t('testRunGateModeNotSupported', { id: gate.id, provider: provider.getLabel() }));
    }
  }
  if (definitionErrors.length > 0) {
    const result = buildSkippedResult(gate, context, 'invalid-definition', definitionErrors.join(' '));
    return { ...result, status: 'error', message: definitionErrors.join(' '), errorCode: errorCode || 'invalid-definition', blocking: isBlocking('error', gate, context) };
  }

  // Applicability
  const skip = getSkip(gate, provider!, context, facts.majorBranchNames, options);
  if (skip) {
    return buildSkippedResult(gate, context, skip.code, skip.reason, provider!.getLabel());
  }
  // Read only (status in VS Code, test-run:check): a gate whose results can only come from running it has nothing to read
  if (getEffectiveMode(gate, context, options) === 'check' && !provider!.canCheck(gate)) {
    return buildSkippedResult(gate, context, 'not-checkable', t('testRunSkippedNotCheckable'), provider!.getLabel());
  }
  // The tool accepts its settings: checked once for all its gates
  const connection = await getProviderConnection(provider!, facts.connections);
  if (!connection.connected) {
    const message = t('testRunProviderNotConnected', { label: provider!.getLabel(), detail: connection.detail || '' });
    const result = buildSkippedResult(gate, context, undefined, undefined, provider!.getLabel());
    return { ...result, status: 'error', message, errorCode: 'provider-not-connected', blocking: isBlocking('error', gate, context) };
  }

  // Scope
  const environmentBranch = (context.when === 'pre-deploy' ? context.sourceBranch : context.targetBranch) || context.targetBranch;
  const environmentConfig = await readBranchConfig(environmentBranch);
  const scopeKind = gate.scope || 'tickets';
  const tickets = scopeKind === 'tickets' ? (gate.tickets && gate.tickets.length > 0 ? gate.tickets.map(String) : await context.getTickets()) : [];
  const scope: TestRunScope = {
    gate,
    when: context.when,
    tickets,
    suites: scopeKind === 'suites' ? (gate.suites || []).map(String) : [],
    environment: {
      branch: environmentBranch,
      // Default <projectName>_<branch>: several projects can share one account of the tool
      name: gate.environment || environmentConfig?.testRunEnvironment || provider!.getDefaultEnvironmentName(projectConfig?.projectName, environmentBranch),
      orgUrl: environmentConfig?.instanceUrl || undefined,
      username: gate.testUsername || environmentConfig?.testUsername || projectConfig?.testUsername || environmentConfig?.targetUsername || undefined,
    },
    maxAgeDays: gate.maxAgeDays,
    wait: context.when === 'pre-deploy',
    checkOnly: context.checkOnly,
  };
  const base = buildSkippedResult(gate, context, undefined, undefined, provider!.getLabel());
  base.environment = scope.environment.name;
  base.branch = environmentBranch;

  // Evaluation
  try {
    let tests: TestRunTestResult[] = [];
    const runs: TestRunResultRuns = [];
    const mode = getEffectiveMode(gate, context, options);
    if (mode === 'check') {
      tests = await provider!.check(scope);
    } else {
      uxLog('log', this, c.grey(`${LOG_PREFIX} ${t('testRunStarting', { label: base.label, environment: scope.environment.name })}`));
      const started = await provider!.startRun(scope);
      runs.push(...started.runs);
      tests = started.tests || [];
      if (mode === 'run' && tests.length === 0 && runs.length > 0) {
        uxLog('log', this, c.grey(`${LOG_PREFIX} ${t('testRunWaiting', { label: base.label })}`));
        tests = await provider!.waitForRuns(scope, runs, gate.timeoutMinutes || DEFAULT_TIMEOUT_MINUTES);
      }
    }
    const ticketsWithoutTests = scopeKind === 'tickets' && mode !== 'trigger' ? tickets.filter((ticket) => !tests.some((test) => test.ticket === ticket)) : [];
    const status = computeGateStatus(tests, ticketsWithoutTests, gate, mode, runs.length);
    return {
      ...base,
      mode,
      status,
      tests,
      runs: runs.length > 0 ? runs : uniqueRuns(tests),
      ticketsWithoutTests,
      // A trigger that started nothing says so, instead of "started"
      message: tests.length === 0 && (mode !== 'trigger' || runs.length === 0) ? (tickets.length === 0 && scopeKind === 'tickets' ? t('testRunsNoTickets') : t('testRunsNoTests')) : undefined,
      blocking: isBlocking(status, gate, context),
    };
  } catch (e) {
    const message = (e as Error)?.message || String(e);
    return { ...base, status: 'error', message, blocking: isBlocking('error', gate, context) };
  }
}

type TestRunResultRuns = TestRunGateResult['runs'];

/** Connection of a test tool, probed once per evaluation; a failure is logged once. */
function getProviderConnection(provider: TestRunProviderRoot, connections: Map<string, Promise<TestRunProviderConnection>>): Promise<TestRunProviderConnection> {
  const key = provider.getLabel();
  if (!connections.has(key)) {
    connections.set(
      key,
      provider.checkConnection().then((connection) => {
        if (!connection.connected) {
          uxLog('warning', this, c.yellow(`${LOG_PREFIX} ${t('testRunProviderNotConnected', { label: key, detail: connection.detail || '' })}`));
        }
        return connection;
      })
    );
  }
  return connections.get(key)!;
}

function getEffectiveMode(gate: TestRunGate, context: TestRunContext, options: TestRunEvaluationOptions): TestRunGateResult['mode'] {
  if (options.readOnly) {
    return 'check';
  }
  if (context.when === 'post-deploy') {
    return 'trigger';
  }
  if (options.forceRun) {
    return 'run';
  }
  return gate.mode === 'run' ? 'run' : 'check';
}

function getGateDefinitionErrors(gate: TestRunGate, when: TestRunWhen, duplicate: boolean): string[] {
  const errors: string[] = [];
  if (!gate.id || !String(gate.id).trim()) {
    errors.push(t('testRunGateMissingId'));
  }
  if (duplicate) {
    errors.push(t('testRunGateDuplicateId', { id: gate.id }));
  }
  if (!isKnownTestRunProvider(gate.provider)) {
    errors.push(t('testRunProviderUnknown', { provider: gate.provider, providers: TEST_RUN_PROVIDER_KEYS.join(', ') }));
  }
  if (gate.mode && !TEST_RUN_MODES.includes(gate.mode)) {
    errors.push(t('testRunGateInvalidValue', { id: gate.id, field: 'mode', value: gate.mode, allowed: TEST_RUN_MODES.join(', ') }));
  }
  if (gate.scope && !TEST_RUN_SCOPES.includes(gate.scope)) {
    errors.push(t('testRunGateInvalidValue', { id: gate.id, field: 'scope', value: gate.scope, allowed: TEST_RUN_SCOPES.join(', ') }));
  }
  if (gate.scope === 'suites' && (!gate.suites || gate.suites.length === 0)) {
    errors.push(t('testRunGateNoSuites', { id: gate.id }));
  }
  const branchFilter = evaluateActionBranchFilter(gate, []);
  if (branchFilter.invalid) {
    errors.push(branchFilter.reason || '');
  }
  if (when === 'post-deploy' && gate.mode === 'check') {
    errors.push(t('testRunGatePostDeployCheck', { id: gate.id }));
  }
  return errors.filter(Boolean);
}

/** SKIP_TEST_RUNS / SKIP_TEST_RUN:<id> in the variables or in the Pull Request description. */
function getOverrideSkip(gate: TestRunGate, context: TestRunContext): { code: TestRunSkippedCode; reason: string } | null {
  const envSkip = getEnvVarSkip(gate.id, context.targetBranch);
  if (envSkip) {
    return { code: 'skip-env-var', reason: t('testRunSkippedEnvVar', { variable: envSkip }) };
  }
  const behaviors = context.pullRequest?.customBehaviors;
  if (behaviors?.skipTestRuns === true) {
    return { code: 'skip-keyword', reason: t('testRunSkippedKeyword', { keyword: 'SKIP_TEST_RUNS' }) };
  }
  if ((behaviors?.skipTestRunIds || []).includes(gate.id)) {
    return { code: 'skip-keyword', reason: t('testRunSkippedKeyword', { keyword: `SKIP_TEST_RUN:${gate.id}` }) };
  }
  return null;
}

function getSkip(
  gate: TestRunGate,
  provider: TestRunProviderRoot,
  context: TestRunContext,
  majorBranchNames: string[],
  options: TestRunEvaluationOptions
): { code: TestRunSkippedCode; reason: string } | null {
  const targetCandidates = buildActionTargetBranchCandidates(context.targetBranch, majorBranchNames);
  const branchFilter = evaluateActionBranchFilter(gate, targetCandidates);
  if (!branchFilter.run) {
    return { code: 'branch-not-targeted', reason: branchFilter.reason || '' };
  }
  // A deployment to a developer org (backpromote, local run on a feature branch) is not a step of
  // the pipeline: gates only apply there when they name dev-sandboxes or the branch explicitly
  const targetIsMajor = !targetCandidates.includes(DEV_SANDBOXES_BRANCH_NAME);
  if (!targetIsMajor && (gate.includeTargetBranches || []).length === 0) {
    return { code: 'branch-not-targeted', reason: t('testRunSkippedDevOrgTarget', { target: context.targetBranch }) };
  }
  if (context.when === 'pre-deploy') {
    const needsOrg = provider.needsOrg(gate);
    if (!context.sourceBranch && needsOrg) {
      return { code: 'no-source-branch', reason: t('testRunSkippedNoSourceBranch') };
    }
    const sourceIsMajor = majorBranchNames.some((name) => name.toLowerCase() === String(context.sourceBranch || '').toLowerCase());
    // A feature branch has no org with the change: only tests that run on the sources apply
    if (context.sourceBranch && !sourceIsMajor) {
      const mode = getEffectiveMode(gate, context, options);
      if (mode === 'check' || needsOrg) {
        return { code: 'feature-branch', reason: t('testRunSkippedFeatureBranch') };
      }
    }
  }
  return null;
}

/** SKIP_TEST_RUNS / SKIP_TEST_RUNS_<branch>: "true" skips every gate, a comma-separated list skips these ids. */
function getEnvVarSkip(gateId: string, targetBranch: string): string | null {
  for (const variable of ['SKIP_TEST_RUNS', `SKIP_TEST_RUNS_${targetBranch}`]) {
    const value = String(getEnvVar(variable) || '').trim();
    if (!value || value.toLowerCase() === 'false') {
      continue;
    }
    if (value.toLowerCase() === 'true') {
      return variable;
    }
    if (value.split(',').map((id) => id.trim()).includes(gateId)) {
      return variable;
    }
  }
  return null;
}

function computeGateStatus(
  tests: TestRunTestResult[],
  ticketsWithoutTests: string[],
  gate: TestRunGate,
  mode: TestRunGateResult['mode'],
  startedRuns: number
): TestRunGateStatus {
  if (mode === 'trigger' && (tests.length === 0 || startedRuns > 0)) {
    return 'triggered';
  }
  // Runs were started and nothing came back from them: nothing proves the tests passed
  if (mode === 'run' && startedRuns > 0 && tests.length === 0) {
    return 'missing';
  }
  if (tests.some((test) => test.status === 'failed')) {
    return 'failed';
  }
  if (tests.some((test) => test.status === 'missing')) {
    return 'missing';
  }
  if (tests.some((test) => test.status === 'running')) {
    return 'running';
  }
  if (gate.requireTestsPerTicket === true && ticketsWithoutTests.length > 0) {
    return 'missing';
  }
  return 'passed';
}

/**
 * Blocks only a validation job of a Pull Request that is not a draft, for a pre-deployment gate
 * without allowFailure. A deployment job has already merged: blocking would leave the org behind.
 */
function isBlocking(status: TestRunGateStatus, gate: TestRunGate, context: TestRunContext): boolean {
  if (!isTestRunFailureStatus(status)) {
    return false;
  }
  if (context.when !== 'pre-deploy' || !context.checkOnly || gate.allowFailure === true) {
    return false;
  }
  return !isDraftPullRequest(context.pullRequest);
}

function buildSkippedResult(
  gate: TestRunGate,
  context: TestRunContext,
  skippedCode: TestRunSkippedCode | undefined,
  skippedReason: string | undefined,
  providerLabel?: string
): TestRunGateResult {
  const branch = (context.when === 'pre-deploy' ? context.sourceBranch : context.targetBranch) || context.targetBranch;
  return {
    id: String(gate.id || ''),
    label: gate.label || String(gate.id || gate.provider || 'test run'),
    provider: String(gate.provider || ''),
    providerLabel: providerLabel || String(gate.provider || ''),
    when: context.when,
    mode: context.when === 'post-deploy' ? 'trigger' : gate.mode === 'run' ? 'run' : 'check',
    environment: gate.environment || branch,
    branch,
    status: 'skipped',
    blocking: false,
    allowFailure: gate.allowFailure === true,
    tests: [],
    runs: [],
    ticketsWithoutTests: [],
    skippedCode,
    skippedReason,
    origin: gate.origin,
    pullRequestId: gate.pullRequest?.idNumber,
  };
}

// A read only check reports what a validation would decide: a blocking gate is a warning there, as
// nothing failed in the command itself (the VS Code runner shows any error line as a failed command)
function logGateResult(result: TestRunGateResult, readOnly: boolean): void {
  const text = `${LOG_PREFIX} ${result.label} (${result.environment}): ${describeTestRunOutcome(result)}`;
  if (result.status === 'passed' || result.status === 'triggered') {
    uxLog('success', this, c.green(text));
  } else if (result.status === 'skipped') {
    uxLog('log', this, c.grey(text));
  } else if (result.blocking && !readOnly) {
    uxLog('error', this, c.red(text));
  } else {
    uxLog('warning', this, c.yellow(text));
  }
  for (const test of result.tests.filter((candidate) => candidate.status !== 'passed')) {
    uxLog('log', this, c.grey(`  - ${test.status}: ${test.name}${test.ticket ? ` (${test.ticket})` : ''}${test.run?.url ? ` ${test.run.url}` : ''}`));
  }
}

async function failOnBlockingTestRunGates(blocking: TestRunGateResult[]): Promise<void> {
  const labels = blocking.map((result) => result.label).join(', ');
  let prData = getPullRequestData();
  prData = Object.assign(prData, {
    title: '❌ Error: Test runs failed',
    messageKey: prData.messageKey ?? 'deployment',
    status: 'invalid',
  });
  setPullRequestData(prData);
  await GitProvider.managePostPullRequestComment(true);
  throw new SfError(t('testRunGatesBlockingError', { count: blocking.length, labels }));
}

/** The branch config file of `branch`, as written (no merge with the project config). */
async function readBranchConfig(branch: string): Promise<any | null> {
  if (!branch) {
    return null;
  }
  const majorOrgs = await listMajorOrgs();
  return majorOrgs.find((majorOrg: any) => String(majorOrg.branchName || '').toLowerCase() === branch.toLowerCase()) || null;
}

function asGateList(value: unknown): TestRunGate[] {
  return Array.isArray(value) ? (value.filter((item) => item && typeof item === 'object') as TestRunGate[]) : [];
}

function uniqueTicketIds(tickets: Array<{ id?: string }>): string[] {
  return [...new Set((tickets || []).map((ticket) => String(ticket?.id || '')).filter(Boolean))];
}

function uniqueRuns(tests: TestRunTestResult[]): TestRunResultRuns {
  const runs: TestRunResultRuns = [];
  for (const test of tests) {
    if (test.run && !runs.some((run) => run.id === test.run!.id)) {
      runs.push(test.run);
    }
  }
  return runs;
}

function memoize<T>(producer: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | null = null;
  return () => {
    promise = promise || producer();
    return promise;
  };
}
