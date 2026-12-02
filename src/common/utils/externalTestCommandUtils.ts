import c from 'chalk';
import { SfError } from '@salesforce/core';
import { CommonPullRequestInfo, GitProvider } from '../gitProvider/index.js';
import { getCurrentGitBranch, uxLog } from './index.js';
import { prompts } from './prompts.js';
import { normalizeBranchName } from './actionUtils.js';
import { t } from './i18n.js';
import {
  buildBranchStatusExternalTestContexts,
  buildBranchExternalTestContext,
  buildPullRequestExternalTestContext,
  evaluateExternalTestGates,
  loadExternalTestGates,
} from './externalTestUtils.js';
import { describeExternalTestOutcome } from '../externalTestProvider/utils/externalTestFormat.js';
import type { ExternalTestGate, ExternalTestGateResult, ExternalTestProviderDeclaration, ExternalTestWhen } from '../externalTestProvider/utils/externalTestTypes.js';
import { allExternalTestProviders, describeExternalTestGateFields, getDeclaredExternalTestProviders, getExternalTestProvider, isKnownExternalTestProvider } from '../externalTestProvider/index.js';
import { getConfig } from '../../config/index.js';
import { refreshStartedExternalTestResults } from '../externalTestProvider/utils/externalTestRefresh.js';
import {
  getExternalTestStateEntries,
  loadExternalTestState,
  persistExternalTestState,
  recordExternalTestResults,
  type ExternalTestStateEntry,
} from '../externalTestProvider/utils/externalTestStateUtils.js';

/** A gate as the commands return it: the definition, its phase and where it was declared. */
// canRun: its tool can start its tests (a Run button), not only read their results
export type SerializedExternalTestGate = Omit<ExternalTestGate, 'pullRequest'> & { pullRequestId?: number; canRun?: boolean };

/**
 * The Pull Request a command works on: --pr, else the open Pull Request of the current branch,
 * else (interactive only) a number typed by the user.
 */
export async function resolveExternalTestPullRequest(prFlag: string | undefined, headless: boolean): Promise<CommonPullRequestInfo | null> {
  let prNumber = prFlag ? Number(String(prFlag).replace(/^#/, '')) : NaN;
  if (!prFlag) {
    const current = await GitProvider.getPullRequestInfo({ useCache: true });
    if (current) {
      return current;
    }
    if (headless) {
      return null;
    }
    const answer = await prompts({
      type: 'number',
      name: 'value',
      message: t('externalTestPromptPullRequest'),
      description: t('externalTestPromptPullRequestDescription'),
    });
    prNumber = Number(answer.value);
  }
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    throw new SfError(t('externalTestInvalidPullRequest', { value: prFlag ?? '' }));
  }
  const gitProvider = await GitProvider.getInstance();
  if (!gitProvider) {
    throw new SfError(t('externalTestGitProviderRequired'));
  }
  const pullRequest = await gitProvider.getPullRequestById(prNumber);
  if (!pullRequest) {
    throw new SfError(t('externalTestPullRequestNotFound', { pr: prNumber }));
  }
  return pullRequest;
}

/** The test tools the project declares, with their label and whether sfdx-hardis knows them. No call to the tools. */
export async function listDeclaredExternalTestProviders(): Promise<
  Array<ExternalTestProviderDeclaration & { label: string; known: boolean; gateFields: ReturnType<typeof describeExternalTestGateFields> | null }>
> {
  const projectConfig = await getConfig('project');
  const providers: Array<ExternalTestProviderDeclaration & { label: string; known: boolean; gateFields: ReturnType<typeof describeExternalTestGateFields> | null }> = [];
  for (const declaration of getDeclaredExternalTestProviders(projectConfig)) {
    const descriptor = allExternalTestProviders.find((candidate) => candidate.key === declaration.provider);
    const known = isKnownExternalTestProvider(declaration.provider);
    // The fields VS Code shows in the editor of an external test of this tool
    const provider = known ? await getExternalTestProvider(declaration.id, projectConfig) : null;
    const gateFields = provider ? describeExternalTestGateFields(provider) : null;
    // The name of the tool: the label a generic command declares (aer), else the name of its kind
    providers.push({ ...declaration, label: provider?.getLabel() || descriptor?.label || declaration.id, known, gateFields });
  }
  return providers;
}

/** The gates of both phases that apply to a Pull Request, or to a target branch when there is none. */
export async function listExternalTestGatesForCommand(
  pullRequest: CommonPullRequestInfo | null,
  targetBranch: string | null
): Promise<{ preDeploy: SerializedExternalTestGate[]; postDeploy: SerializedExternalTestGate[] }> {
  const gatesOf = async (when: ExternalTestWhen): Promise<SerializedExternalTestGate[]> => {
    const context = pullRequest
      ? await buildPullRequestExternalTestContext(pullRequest, when)
      : { ...buildBranchExternalTestContext(targetBranch || (await getCurrentGitBranch({ formatted: true })) || ''), when };
    const projectConfig = await getConfig('project');
    const gates: SerializedExternalTestGate[] = [];
    for (const gate of await loadExternalTestGates(context)) {
      gates.push({ ...serializeExternalTestGate(gate), canRun: await canRunGate(gate, projectConfig) });
    }
    return gates;
  };
  return { preDeploy: await gatesOf('pre-deploy'), postDeploy: await gatesOf('post-deploy') };
}

/**
 * Latest results of the gates of a Pull Request: nothing is started. Pre-deployment gates on the
 * org of its source branch (what its validation would decide), post-deployment gates on the org of
 * its target branch (the tests started by the last deployments).
 * The results are kept on the Pull Request (External tests comment): the started runs it recorded
 * are read again first, and the pre-deployment results are recorded while it is open. `recorded`
 * holds what the comment keeps, in every org.
 */
export async function checkExternalTestsOfPullRequest(
  pullRequest: CommonPullRequestInfo,
  gateIds?: string[]
): Promise<{ preDeploy: ExternalTestGateResult[]; postDeploy: ExternalTestGateResult[]; recorded: ExternalTestStateEntry[] }> {
  const keepsResults = getDeclaredExternalTestProviders(await getConfig('project')).length > 0;
  if (keepsResults) {
    await refreshStartedExternalTestResults([pullRequest]);
  }
  const evaluate = async (when: ExternalTestWhen) => {
    const context = await buildPullRequestExternalTestContext(pullRequest, when);
    return evaluateExternalTestGates(await loadExternalTestGates(context), context, { readOnly: true, gateIds });
  };
  const preDeploy = await evaluate('pre-deploy');
  const postDeploy = await evaluate('post-deploy');
  if (keepsResults && !pullRequest.mergedDate) {
    await recordPullRequestExternalTestResults(pullRequest, preDeploy, { skipUnchanged: true });
  }
  return { preDeploy, postDeploy, recorded: keepsResults ? await readRecordedExternalTestResults(pullRequest) : [] };
}

/**
 * Latest results on the org of a branch, without a Pull Request (DevOps Pipeline branch status).
 * Only the gates that name their tests (suites, or a written list of tickets): the tickets of a
 * deployment are only known from its Pull Requests.
 */
export async function checkExternalTestsOfBranch(branch: string, gateIds?: string[]): Promise<Array<ExternalTestGateResult & { canRun: boolean }>> {
  const results: Array<ExternalTestGateResult & { canRun: boolean }> = [];
  const projectConfig = await getConfig('project');
  // A branch is the source of the pre-deployment gates of its next steps, and the target of its own post-deployment ones
  for (const context of await buildBranchStatusExternalTestContexts(branch)) {
    const gates = (await loadExternalTestGates(context)).filter((gate) => gate.scope === 'suites' || (gate.tickets || []).length > 0);
    for (const result of await evaluateExternalTestGates(gates, context, { readOnly: true, gateIds })) {
      const gate = gates.find((candidate) => candidate.id === result.id);
      // Run from the branch (external-test:run --branch): a pre-deployment gate whose tests run on its sources.
      // A branch has no Pull Request to block: its results never block (the count of the answer says 0)
      results.push({ ...result, blocking: false, canRun: context.when === 'pre-deploy' && !!gate && (await canRunOnSources(gate, projectConfig)) });
    }
  }
  return results;
}

/**
 * Run now a pre-deployment gate of the next steps of a branch whose tests run on the sources: the
 * branch is their source. Its sources are the working copy, so the branch must be checked out.
 */
export async function runExternalTestOfBranch(branch: string, gateId: string): Promise<ExternalTestGateResult> {
  const current = (await getCurrentGitBranch()) || '';
  if (normalizeBranchName(current) !== normalizeBranchName(branch)) {
    throw new SfError(t('externalTestBranchRunNotCheckedOut', { branch, current: current || '?' }));
  }
  const projectConfig = await getConfig('project');
  for (const context of (await buildBranchStatusExternalTestContexts(branch)).filter((candidate) => candidate.when === 'pre-deploy')) {
    const gates = (await loadExternalTestGates(context)).filter((gate) => gate.id === gateId);
    if (gates.length === 0) {
      continue;
    }
    if (!(await canRunOnSources(gates[0], projectConfig))) {
      throw new SfError(t('externalTestBranchRunNeedsOrg', { id: gateId, branch }));
    }
    const [result] = await evaluateExternalTestGates(gates, context, { forceRun: true, gateIds: [gateId] });
    return result;
  }
  throw new SfError(t('externalTestGateNotFoundOnBranch', { id: gateId, branch }));
}

/**
 * Run one gate of a Pull Request now: a pre-deployment gate runs its tests on the org of the source
 * branch and waits for them, a post-deployment gate starts its tests on the org of the target branch.
 */
export async function runExternalTestOfPullRequest(pullRequest: CommonPullRequestInfo, gateId: string): Promise<ExternalTestGateResult> {
  for (const when of ['pre-deploy', 'post-deploy'] as ExternalTestWhen[]) {
    const context = await buildPullRequestExternalTestContext(pullRequest, when);
    const gates = (await loadExternalTestGates(context)).filter((gate) => gate.id === gateId);
    if (gates.length > 0) {
      const [result] = await evaluateExternalTestGates(gates, context, { forceRun: when === 'pre-deploy', gateIds: [gateId] });
      await recordPullRequestExternalTestResults(pullRequest, [result]);
      return result;
    }
  }
  throw new SfError(t('externalTestGateNotFound', { id: gateId, pr: pullRequest.idStr }));
}

/** The ids of the gates of a Pull Request, for the interactive choice of the gate to run. */
export async function promptExternalTestGate(pullRequest: CommonPullRequestInfo): Promise<string> {
  const { preDeploy, postDeploy } = await listExternalTestGatesForCommand(pullRequest, null);
  const gates = [...preDeploy, ...postDeploy];
  if (gates.length === 0) {
    throw new SfError(t('externalTestNoGates', { pr: pullRequest.idStr }));
  }
  const answer = await prompts({
    type: 'select',
    name: 'value',
    message: t('externalTestPromptGate'),
    description: t('externalTestPromptGateDescription'),
    choices: gates.map((gate) => ({
      title: `${gate.label || gate.id} (${gate.when === 'pre-deploy' ? t('externalTestsPreDeployLabel') : t('externalTestsPostDeployLabel')})`,
      value: gate.id,
    })),
  });
  return String(answer.value);
}

export function serializeExternalTestGate(gate: ExternalTestGate): SerializedExternalTestGate {
  const { pullRequest, ...definition } = gate;
  return { ...definition, pullRequestId: pullRequest?.idNumber };
}

/** One row per gate, for the console table and its report file. */
export function buildExternalTestResultRows(results: ExternalTestGateResult[]): Array<Record<string, string>> {
  return results.map((result) => ({
    label: result.label,
    when: result.when,
    provider: result.providerLabel,
    environment: result.environment,
    status: result.blocking ? `${result.status} (blocking)` : result.status,
    result: describeExternalTestOutcome(result),
    link: result.runs.find((run) => run.url)?.url || '',
  }));
}

export function logNoExternalTestGates(commandThis: any, subject: string): void {
  uxLog('action', commandThis, c.cyan(t('externalTestNoGatesFor', { subject })));
}

/** The tool of the gate can start its tests on the sources alone, without an org. */
async function canRunOnSources(gate: ExternalTestGate, projectConfig: any): Promise<boolean> {
  try {
    const provider = await getExternalTestProvider(gate.provider, projectConfig);
    return provider.supportsRun() && !provider.needsOrg(gate);
  } catch {
    return false;
  }
}

/** The tool of the gate can start its tests. An unknown tool cannot. */
async function canRunGate(gate: ExternalTestGate, projectConfig: any): Promise<boolean> {
  try {
    return (await getExternalTestProvider(gate.provider, projectConfig)).supportsRun();
  } catch {
    return false;
  }
}

// Results of a check or a run asked for a Pull Request: kept in the org of its target branch
// skipUnchanged: a read of the tools leaves the comment alone when it already holds these results
async function recordPullRequestExternalTestResults(
  pullRequest: CommonPullRequestInfo,
  results: ExternalTestGateResult[],
  options: { skipUnchanged?: boolean } = {}
): Promise<void> {
  if (options.skipUnchanged) {
    // The stored results are compared with these ones
    await loadExternalTestState([pullRequest.idNumber]);
  }
  if (recordExternalTestResults(results, { orgBranch: pullRequest.targetBranch, jobPrNumber: pullRequest.idNumber, skipUnchanged: options.skipUnchanged }) > 0) {
    await persistExternalTestState();
  }
}

async function readRecordedExternalTestResults(pullRequest: CommonPullRequestInfo): Promise<ExternalTestStateEntry[]> {
  await loadExternalTestState([pullRequest.idNumber]);
  return getExternalTestStateEntries(pullRequest.idNumber);
}
