import c from 'chalk';
import { SfError } from '@salesforce/core';
import { getConfig, getEnvVar } from '../../config/index.js';
import { CommonPullRequestInfo, GitProvider } from '../gitProvider/index.js';
import { getCurrentGitBranch, uxLog } from './index.js';
import { isCiJob } from './envUtils.js';
import { t } from './i18n.js';
import { listMajorOrgs } from './orgConfigUtils.js';
import { isMajorBranchCheckMode } from './majorBranchCheckUtils.js';
import { getPullRequestScopedSfdxHardisConfig, listAllPullRequestsForCurrentScope } from './pullRequestUtils.js';
import { buildActionTargetBranchCandidates, DEV_SANDBOXES_BRANCH_NAME, evaluateActionBranchFilter, normalizeBranchName } from './actionUtils.js';
import { computeCommitsSummary, getPullRequestData, setPullRequestData } from './gitUtils.js';
import { isDeploymentActionsDisabled, isDraftPullRequest } from './prePostCommandUtils.js';
import { getJobInfoWithUrl } from './deploymentActionsStateUtils.js';
import { getDeclaredExternalTestProviders, getExternalTestProvider, getExternalTestProviderDeclaration, isKnownExternalTestProvider, EXTERNAL_TEST_PROVIDER_KEYS } from '../externalTestProvider/index.js';
import { describeExternalTestOutcome, flattenExternalTestResults, isExternalTestFailureStatus } from '../externalTestProvider/utils/externalTestFormat.js';
import type { ExternalTestProviderRoot } from '../externalTestProvider/externalTestProviderRoot.js';
import {
  EXTERNAL_TEST_MODES,
  EXTERNAL_TEST_SCOPES,
  EXTERNAL_TESTS_POST_DEPLOY_KEY,
  EXTERNAL_TESTS_PRE_DEPLOY_KEY,
  ExternalTestGate,
  ExternalTestGateResult,
  ExternalTestGateStatus,
  ExternalTestProviderConnection,
  ExternalTestScope,
  ExternalTestSkippedCode,
  ExternalTestResult,
  ExternalTestWhen,
} from '../externalTestProvider/utils/externalTestTypes.js';

const DEFAULT_TIMEOUT_MINUTES = 60;
const LOG_PREFIX = '[ExternalTests]';

/** Everything the evaluation of a gate list needs to know about the job, whoever runs it. */
export interface ExternalTestContext {
  when: ExternalTestWhen;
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

export interface ExternalTestEvaluationOptions {
  // Read the latest results only, whatever the mode of the gates (command line status, VS Code)
  readOnly?: boolean;
  // Run the tests of the gates even when their mode is check (on demand run)
  forceRun?: boolean;
  // Only these gates
  gateIds?: string[];
  // No log line per gate (a background refresh of started runs)
  quiet?: boolean;
}

/**
 * Entry point of the deployment jobs, called with the deployment actions of the same phase.
 * - pre-deploy: the gates check or run the tests on the org of the source branch. A failure blocks
 *   a validation job (not on a draft, nor with allowFailure), and only warns in a deployment job.
 * - post-deploy: after a real deployment only, the gates start their tests on the target org,
 *   never wait for them and never block.
 */
export async function executeExternalTestGates(when: ExternalTestWhen, options: { success: boolean; checkOnly: boolean }): Promise<void> {
  if (isMajorBranchCheckMode()) {
    return;
  }
  if (when === 'post-deploy' && (options.checkOnly || !options.success)) {
    return;
  }
  const context = await buildPipelineExternalTestContext(when, options.checkOnly);
  // The runs the previous deployment of the source branch only started have ended by now: their
  // results are read from the tools and written to the Pull Requests that started them
  if (when === 'pre-deploy' && context.sourceBranch && getDeclaredExternalTestProviders(await getConfig('project')).length > 0) {
    const { refreshStartedExternalTestResults } = await import('../externalTestProvider/utils/externalTestRefresh.js');
    await refreshStartedExternalTestResults(context.pullRequests, { orgBranch: context.sourceBranch });
  }
  const gates = await loadExternalTestGates(context);
  if (gates.length === 0) {
    return;
  }
  const phaseLabel = t(when === 'pre-deploy' ? 'externalTestsPreDeployLabel' : 'externalTestsPostDeployLabel');
  uxLog('action', this, c.cyan(`${LOG_PREFIX} ${t('externalTestsPhaseStart', { phase: phaseLabel, count: gates.length })}`));
  const results = await evaluateExternalTestGates(gates, context);
  // Both phases of the job are shown together in the comment and the notification
  const prData = getPullRequestData();
  const otherPhase = (prData.externalTests || []).filter((result: ExternalTestGateResult) => result.when !== when);
  setPullRequestData({ externalTests: [...otherPhase, ...results] });
  await recordJobExternalTestResults(results, context);
  if (when === 'pre-deploy' && !options.checkOnly && results.some((result) => isExternalTestFailureStatus(result.status))) {
    uxLog('warning', this, c.yellow(`${LOG_PREFIX} ${t('externalTestGatesDeploymentWarnOnly')}`));
  }
  const blocking = results.filter((result) => result.blocking);
  if (blocking.length > 0) {
    await failOnBlockingExternalTestGates(blocking);
  }
}

/**
 * Context of one Pull Request, for the commands: its own gates, its tickets read from its title,
 * description and branch name. `checkOnly` is true: what a validation job of it would decide.
 */
export async function buildPullRequestExternalTestContext(
  pullRequest: CommonPullRequestInfo,
  when: ExternalTestWhen,
  // Another org than the target of the Pull Request: one a promotion carried its changes to
  options: { targetBranch?: string } = {}
): Promise<ExternalTestContext> {
  return {
    when,
    checkOnly: true,
    pullRequest,
    targetBranch: options.targetBranch || pullRequest.targetBranch,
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
export async function buildBranchStatusExternalTestContexts(branch: string): Promise<ExternalTestContext[]> {
  const branchConfig = await readBranchConfig(branch);
  const nextBranches: string[] = Array.isArray(branchConfig?.mergeTargets) ? branchConfig.mergeTargets.map(String).filter(Boolean) : [];
  return [
    ...nextBranches.map((target) => ({ ...buildBranchExternalTestContext(target), when: 'pre-deploy' as ExternalTestWhen, sourceBranch: branch })),
    { ...buildBranchExternalTestContext(branch), when: 'post-deploy' as ExternalTestWhen },
  ];
}

export function buildBranchExternalTestContext(branch: string): ExternalTestContext {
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
export async function loadExternalTestGates(context: ExternalTestContext): Promise<ExternalTestGate[]> {
  const key = context.when === 'pre-deploy' ? EXTERNAL_TESTS_PRE_DEPLOY_KEY : EXTERNAL_TESTS_POST_DEPLOY_KEY;
  const gates: ExternalTestGate[] = [];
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
        // A Pull Request externalTestUsername applies to the gates of that Pull Request only
        externalTestUsername: gate.externalTestUsername || prConfig?.externalTestUsername || undefined,
        when: context.when,
        origin: 'pull-request',
        pullRequest,
      });
    }
  }
  return gates;
}

/** Evaluate the gates in order and return one result per gate. Never throws for a gate. */
export async function evaluateExternalTestGates(
  gates: ExternalTestGate[],
  context: ExternalTestContext,
  options: ExternalTestEvaluationOptions = {}
): Promise<ExternalTestGateResult[]> {
  const results: ExternalTestGateResult[] = [];
  const majorBranchNames = (await listMajorOrgs()).map((majorOrg: any) => majorOrg.branchName).filter(Boolean);
  const seenIds = new Set<string>();
  // Each test tool is checked once per evaluation, before its first gate
  const connections = new Map<string, Promise<ExternalTestProviderConnection>>();
  let stoppedBy: string | null = null;
  for (const gate of gates) {
    if (options.gateIds && options.gateIds.length > 0 && !options.gateIds.includes(gate.id)) {
      continue;
    }
    const duplicate = gate.id && seenIds.has(gate.id);
    seenIds.add(gate.id);
    let result: ExternalTestGateResult;
    if (stoppedBy) {
      result = buildSkippedResult(gate, context, 'stopped-by-failure', t('externalTestStoppedByFailure', { label: stoppedBy }));
    } else {
      result = await evaluateOneGate(gate, context, options, { majorBranchNames, duplicate: Boolean(duplicate), connections });
    }
    results.push(result);
    if (!options.quiet) {
      logGateResult(result, options.readOnly === true);
    }
    if (isExternalTestFailureStatus(result.status) && gate.stopImmediatelyIfFailure === true && !stoppedBy) {
      stoppedBy = result.label;
    }
  }
  return results;
}

async function buildPipelineExternalTestContext(when: ExternalTestWhen, checkOnly: boolean): Promise<ExternalTestContext> {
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
  gate: ExternalTestGate,
  context: ExternalTestContext,
  options: ExternalTestEvaluationOptions,
  facts: { majorBranchNames: string[]; duplicate: boolean; connections: Map<string, Promise<ExternalTestProviderConnection>> }
): Promise<ExternalTestGateResult> {
  // SKIP_EXTERNAL_TESTS (variable or keyword) also lets a validation through an invalid gate
  const overrideSkip = getOverrideSkip(gate, context);
  if (overrideSkip) {
    return buildSkippedResult(gate, context, overrideSkip.code, overrideSkip.reason);
  }

  // Definition
  const projectConfig = await getConfig('project');
  const definitionErrors = getGateDefinitionErrors(gate, context.when, facts.duplicate);
  let errorCode: ExternalTestGateResult['errorCode'] = definitionErrors.length > 0 ? 'invalid-definition' : undefined;
  // A gate may only use a test tool the project declares in externalTestProviders
  // The provider of a gate is the id of a declared tool (testzeus, or aer for a generic command named aer)
  const declaration = getExternalTestProviderDeclaration(gate.provider, projectConfig);
  if (definitionErrors.length === 0 && !declaration) {
    definitionErrors.push(t('externalTestProviderNotDeclared', { id: gate.id, provider: gate.provider }));
    errorCode = 'provider-not-declared';
  } else if (definitionErrors.length === 0 && declaration && !isKnownExternalTestProvider(declaration.provider)) {
    definitionErrors.push(t('externalTestProviderUnknown', { provider: declaration.provider, providers: EXTERNAL_TEST_PROVIDER_KEYS.join(', ') }));
  }
  let provider: ExternalTestProviderRoot | null = null;
  if (definitionErrors.length === 0) {
    provider = await getExternalTestProvider(gate.provider, projectConfig);
    definitionErrors.push(...provider.getDefinitionErrors(gate, context.when));
    const runs = context.when === 'post-deploy' || (gate.mode === 'run' && !options.readOnly) || options.forceRun === true;
    if (runs && !options.readOnly && !provider.supportsRun()) {
      definitionErrors.push(t('externalTestGateModeNotSupported', { id: gate.id, provider: provider.getLabel() }));
    }
  }
  if (definitionErrors.length > 0) {
    const result = buildSkippedResult(gate, context, 'invalid-definition', definitionErrors.join(' '));
    return { ...result, status: 'error', message: definitionErrors.join(' '), errorCode: errorCode || 'invalid-definition', blocking: isBlocking('error', gate, context) };
  }

  // Applicability
  // A skipped gate whose tool is known names the environment it would use, as an evaluated one does
  const skippedWithEnvironment = async (code: ExternalTestSkippedCode, reason: string): Promise<ExternalTestGateResult> => ({
    ...buildSkippedResult(gate, context, code, reason, provider!.getLabel()),
    environment: (await resolveGateEnvironment(gate, context, provider!, projectConfig)).name,
  });
  const skip = getSkip(gate, provider!, context, facts.majorBranchNames, options);
  if (skip) {
    return skippedWithEnvironment(skip.code, skip.reason);
  }
  // Read only (status in VS Code, external-test:check): a gate whose results can only come from running it has nothing to read
  if (getEffectiveMode(gate, context, options) === 'check' && !provider!.canCheck(gate)) {
    return skippedWithEnvironment('not-checkable', t('externalTestSkippedNotCheckable'));
  }
  // The tool accepts its settings: checked once for all its gates
  const connection = await getProviderConnection(provider!, String(gate.provider).trim().toLowerCase(), facts.connections);
  if (!connection.connected) {
    const message = t('externalTestProviderNotConnected', { label: provider!.getLabel(), detail: connection.detail || '' });
    // The environment it would use is named without calling the tool
    const result = { ...buildSkippedResult(gate, context, undefined, undefined, provider!.getLabel()), environment: (await resolveGateEnvironment(gate, context, provider!, projectConfig)).name };
    // Outside a CI job (VS Code, a terminal) nothing is known of the tests: unknown, never blocking.
    // A CI job with its variables missing is a broken pipeline: an error, that blocks a blocking gate
    if (!isCiJob()) {
      return { ...result, status: 'unknown', message, errorCode: 'provider-not-connected', blocking: false };
    }
    return { ...result, status: 'error', message, errorCode: 'provider-not-connected', blocking: isBlocking('error', gate, context) };
  }

  // Scope
  const { branch: environmentBranch, config: environmentConfig, name: environmentName } = await resolveGateEnvironment(gate, context, provider!, projectConfig);
  const scopeKind = gate.scope || 'tickets';
  const tickets = scopeKind === 'tickets' ? (gate.tickets && gate.tickets.length > 0 ? gate.tickets.map(String) : await context.getTickets()) : [];
  const scope: ExternalTestScope = {
    gate,
    when: context.when,
    tickets,
    suites: scopeKind === 'suites' ? (gate.suites || []).map(String) : [],
    environment: {
      branch: environmentBranch,
      name: environmentName,
      orgUrl: environmentConfig?.instanceUrl || undefined,
      username: gate.externalTestUsername || environmentConfig?.externalTestUsername || projectConfig?.externalTestUsername || environmentConfig?.targetUsername || undefined,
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
    let tests: ExternalTestResult[] = [];
    const runs: ExternalTestResultRuns = [];
    const mode = getEffectiveMode(gate, context, options);
    if (mode === 'check') {
      tests = await provider!.check(scope);
    } else {
      uxLog('log', this, c.grey(`${LOG_PREFIX} ${t('externalTestStarting', { label: base.label, environment: scope.environment.name })}`));
      const started = await provider!.startRun(scope);
      runs.push(...started.runs);
      tests = started.tests || [];
      if (mode === 'run' && tests.length === 0 && runs.length > 0) {
        uxLog('log', this, c.grey(`${LOG_PREFIX} ${t('externalTestWaiting', { label: base.label })}`));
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
      message: tests.length === 0 && (mode !== 'trigger' || runs.length === 0) ? (tickets.length === 0 && scopeKind === 'tickets' ? t('externalTestsNoTickets') : t('externalTestsNoTests')) : undefined,
      blocking: isBlocking(status, gate, context),
    };
  } catch (e) {
    const message = (e as Error)?.message || String(e);
    return { ...base, status: 'error', message, blocking: isBlocking('error', gate, context) };
  }
}

type ExternalTestResultRuns = ExternalTestGateResult['runs'];

/**
 * The results of a job, kept on its Pull Requests (External tests comment). Never stops the job:
 * a comment the git provider refuses is a warning.
 */
async function recordJobExternalTestResults(results: ExternalTestGateResult[], context: ExternalTestContext): Promise<void> {
  try {
    const { recordExternalTestResults, persistExternalTestState } = await import('../externalTestProvider/utils/externalTestStateUtils.js');
    const { jobUrl } = await getJobInfoWithUrl();
    if (recordExternalTestResults(results, { orgBranch: context.targetBranch, jobPrNumber: context.pullRequest?.idNumber || null, jobUrl }) > 0) {
      await persistExternalTestState();
    }
  } catch (e) {
    uxLog('warning', this, c.yellow(`${LOG_PREFIX} ${t('externalTestResultsNotRecorded', { pr: context.pullRequest?.idNumber || '?', message: (e as Error).message })}`));
  }
}

/**
 * Connection of a test tool, probed once per evaluation; a failure is logged once. Keyed by the id
 * of the tool: two declarations of the same kind (two TestZeus instances) are two tools.
 */
function getProviderConnection(
  provider: ExternalTestProviderRoot,
  toolId: string,
  connections: Map<string, Promise<ExternalTestProviderConnection>>
): Promise<ExternalTestProviderConnection> {
  const key = toolId || provider.getLabel();
  if (!connections.has(key)) {
    connections.set(
      key,
      provider.checkConnection().then((connection) => {
        if (!connection.connected) {
          uxLog('warning', this, c.yellow(`${LOG_PREFIX} ${t('externalTestProviderNotConnected', { label: provider.getLabel(), detail: connection.detail || '' })}`));
        }
        return connection;
      })
    );
  }
  return connections.get(key)!;
}

function getEffectiveMode(gate: ExternalTestGate, context: ExternalTestContext, options: ExternalTestEvaluationOptions): ExternalTestGateResult['mode'] {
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

function getGateDefinitionErrors(gate: ExternalTestGate, when: ExternalTestWhen, duplicate: boolean): string[] {
  const errors: string[] = [];
  if (!gate.id || !String(gate.id).trim()) {
    errors.push(t('externalTestGateMissingId'));
  }
  if (duplicate) {
    errors.push(t('externalTestGateDuplicateId', { id: gate.id }));
  }
  if (!String(gate.provider || '').trim()) {
    errors.push(t('externalTestGateMissingProvider', { id: gate.id }));
  }
  if (gate.mode && !EXTERNAL_TEST_MODES.includes(gate.mode)) {
    errors.push(t('externalTestGateInvalidValue', { id: gate.id, field: 'mode', value: gate.mode, allowed: EXTERNAL_TEST_MODES.join(', ') }));
  }
  if (gate.scope && !EXTERNAL_TEST_SCOPES.includes(gate.scope)) {
    errors.push(t('externalTestGateInvalidValue', { id: gate.id, field: 'scope', value: gate.scope, allowed: EXTERNAL_TEST_SCOPES.join(', ') }));
  }
  if (gate.scope === 'suites' && (!gate.suites || gate.suites.length === 0)) {
    errors.push(t('externalTestGateNoSuites', { id: gate.id }));
  }
  const branchFilter = evaluateActionBranchFilter(gate, []);
  if (branchFilter.invalid) {
    errors.push(branchFilter.reason || '');
  }
  if (when === 'post-deploy' && gate.mode === 'check') {
    errors.push(t('externalTestGatePostDeployCheck', { id: gate.id }));
  }
  return errors.filter(Boolean);
}

/** SKIP_EXTERNAL_TESTS / SKIP_EXTERNAL_TEST:<id> in the variables or in the Pull Request description. */
function getOverrideSkip(gate: ExternalTestGate, context: ExternalTestContext): { code: ExternalTestSkippedCode; reason: string } | null {
  const envSkip = getEnvVarSkip(gate.id, context.targetBranch);
  if (envSkip) {
    return { code: 'skip-env-var', reason: t('externalTestSkippedEnvVar', { variable: envSkip }) };
  }
  const behaviors = context.pullRequest?.customBehaviors;
  if (behaviors?.skipExternalTests === true) {
    return { code: 'skip-keyword', reason: t('externalTestSkippedKeyword', { keyword: 'SKIP_EXTERNAL_TESTS' }) };
  }
  if ((behaviors?.skipExternalTestIds || []).includes(gate.id)) {
    return { code: 'skip-keyword', reason: t('externalTestSkippedKeyword', { keyword: `SKIP_EXTERNAL_TEST:${gate.id}` }) };
  }
  return null;
}

function getSkip(
  gate: ExternalTestGate,
  provider: ExternalTestProviderRoot,
  context: ExternalTestContext,
  majorBranchNames: string[],
  options: ExternalTestEvaluationOptions
): { code: ExternalTestSkippedCode; reason: string } | null {
  const targetCandidates = buildActionTargetBranchCandidates(context.targetBranch, majorBranchNames);
  const branchFilter = evaluateActionBranchFilter(gate, targetCandidates);
  if (!branchFilter.run) {
    return { code: 'branch-not-targeted', reason: branchFilter.reason || '' };
  }
  // A deployment to a developer org (backpromote, local run on a feature branch) is not a step of
  // the pipeline: gates only apply there when they name dev-sandboxes or the branch explicitly
  const targetIsMajor = !targetCandidates.includes(DEV_SANDBOXES_BRANCH_NAME);
  if (!targetIsMajor && (gate.includeTargetBranches || []).length === 0) {
    return { code: 'branch-not-targeted', reason: t('externalTestSkippedDevOrgTarget', { target: context.targetBranch }) };
  }
  if (context.when === 'pre-deploy') {
    const needsOrg = provider.needsOrg(gate);
    if (!context.sourceBranch && needsOrg) {
      return { code: 'no-source-branch', reason: t('externalTestSkippedNoSourceBranch') };
    }
    // Major branch names come from the config file names, where release/uat is written release__uat
    const sourceIsMajor = majorBranchNames.some((name) => normalizeBranchName(name) === normalizeBranchName(context.sourceBranch || ''));
    // A feature branch has no org with the change: only tests that run on the sources apply
    if (context.sourceBranch && !sourceIsMajor) {
      const mode = getEffectiveMode(gate, context, options);
      if (mode === 'check' || needsOrg) {
        return { code: 'feature-branch', reason: t('externalTestSkippedFeatureBranch') };
      }
    }
  }
  return null;
}

/**
 * SKIP_EXTERNAL_TESTS / SKIP_EXTERNAL_TESTS_<branch>: "true" skips every gate, a comma-separated list skips these ids.
 * A variable name cannot hold a "/": release/uat is also read as SKIP_EXTERNAL_TESTS_release__uat.
 */
function getEnvVarSkip(gateId: string, targetBranch: string): string | null {
  const branchVariables = [...new Set([targetBranch, targetBranch.replace(/\//g, '__')])].map((branch) => `SKIP_EXTERNAL_TESTS_${branch}`);
  for (const variable of ['SKIP_EXTERNAL_TESTS', ...branchVariables]) {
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
  tests: ExternalTestResult[],
  ticketsWithoutTests: string[],
  gate: ExternalTestGate,
  mode: ExternalTestGateResult['mode'],
  startedRuns: number
): ExternalTestGateStatus {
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
function isBlocking(status: ExternalTestGateStatus, gate: ExternalTestGate, context: ExternalTestContext): boolean {
  if (!isExternalTestFailureStatus(status)) {
    return false;
  }
  if (context.when !== 'pre-deploy' || !context.checkOnly || gate.allowFailure === true) {
    return false;
  }
  return !isDraftPullRequest(context.pullRequest);
}

/**
 * Branch whose org a gate tests (source branch before a deployment, target branch after), its branch
 * config, and the name of its environment in the tool. Default <projectName>_<branch>: several
 * projects can share one account of the tool.
 */
async function resolveGateEnvironment(
  gate: ExternalTestGate,
  context: ExternalTestContext,
  provider: ExternalTestProviderRoot,
  projectConfig: any
): Promise<{ branch: string; config: any; name: string }> {
  const branch = (context.when === 'pre-deploy' ? context.sourceBranch : context.targetBranch) || context.targetBranch;
  const config = await readBranchConfig(branch);
  const name = gate.environment || config?.externalTestEnvironment || provider.getDefaultEnvironmentName(projectConfig?.projectName, branch);
  return { branch, config, name };
}

function buildSkippedResult(
  gate: ExternalTestGate,
  context: ExternalTestContext,
  skippedCode: ExternalTestSkippedCode | undefined,
  skippedReason: string | undefined,
  providerLabel?: string
): ExternalTestGateResult {
  const branch = (context.when === 'pre-deploy' ? context.sourceBranch : context.targetBranch) || context.targetBranch;
  return {
    id: String(gate.id || ''),
    label: gate.label || String(gate.id || gate.provider || 'external test'),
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
function logGateResult(result: ExternalTestGateResult, readOnly: boolean): void {
  const text = `${LOG_PREFIX} ${result.label} (${result.environment}): ${describeExternalTestOutcome(result)}`;
  if (result.status === 'passed' || result.status === 'triggered') {
    uxLog('success', this, c.green(text));
  } else if (result.status === 'skipped') {
    uxLog('log', this, c.grey(text));
  } else if (result.blocking && !readOnly) {
    uxLog('error', this, c.red(text));
  } else {
    uxLog('warning', this, c.yellow(text));
  }
  for (const test of flattenExternalTestResults(result.tests).filter((candidate) => candidate.status !== 'passed')) {
    uxLog('log', this, c.grey(`  - ${test.status}: ${test.name}${test.ticket ? ` (${test.ticket})` : ''}${test.run?.url ? ` ${test.run.url}` : ''}`));
  }
}

async function failOnBlockingExternalTestGates(blocking: ExternalTestGateResult[]): Promise<void> {
  const labels = blocking.map((result) => result.label).join(', ');
  let prData = getPullRequestData();
  prData = Object.assign(prData, {
    title: '❌ Error: External tests failed',
    messageKey: prData.messageKey ?? 'deployment',
    status: 'invalid',
  });
  setPullRequestData(prData);
  await GitProvider.managePostPullRequestComment(true);
  throw new SfError(t('externalTestGatesBlockingError', { count: blocking.length, labels }));
}

/** The branch config file of `branch`, as written (no merge with the project config). */
async function readBranchConfig(branch: string): Promise<any | null> {
  if (!branch) {
    return null;
  }
  const majorOrgs = await listMajorOrgs();
  // branchName comes from the file name, where release/uat is written release__uat
  return majorOrgs.find((majorOrg: any) => normalizeBranchName(majorOrg.branchName) === normalizeBranchName(branch)) || null;
}

function asGateList(value: unknown): ExternalTestGate[] {
  return Array.isArray(value) ? (value.filter((item) => item && typeof item === 'object') as ExternalTestGate[]) : [];
}

function uniqueTicketIds(tickets: Array<{ id?: string }>): string[] {
  return [...new Set((tickets || []).map((ticket) => String(ticket?.id || '')).filter(Boolean))];
}

function uniqueRuns(tests: ExternalTestResult[]): ExternalTestResultRuns {
  const runs: ExternalTestResultRuns = [];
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
