import c from 'chalk';
import { SfError } from '@salesforce/core';
import { CommonPullRequestInfo, GitProvider } from '../gitProvider/index.js';
import { getCurrentGitBranch, uxLog } from './index.js';
import { prompts } from './prompts.js';
import { t } from './i18n.js';
import {
  buildBranchStatusTestRunContexts,
  buildBranchTestRunContext,
  buildPullRequestTestRunContext,
  evaluateTestRunGates,
  loadTestRunGates,
} from './testRunUtils.js';
import { describeTestRunOutcome } from '../testRunProvider/utils/testRunFormat.js';
import type { TestRunGate, TestRunGateResult, TestRunProviderDeclaration, TestRunWhen } from '../testRunProvider/utils/testRunTypes.js';
import { allTestRunProviders, getDeclaredTestRunProviders } from '../testRunProvider/index.js';
import { getConfig } from '../../config/index.js';

/** A gate as the commands return it: the definition, its phase and where it was declared. */
export type SerializedTestRunGate = Omit<TestRunGate, 'pullRequest'> & { pullRequestId?: number };

/**
 * The Pull Request a command works on: --pr, else the open Pull Request of the current branch,
 * else (interactive only) a number typed by the user.
 */
export async function resolveTestRunPullRequest(prFlag: string | undefined, headless: boolean): Promise<CommonPullRequestInfo | null> {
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
      message: t('testRunPromptPullRequest'),
      description: t('testRunPromptPullRequestDescription'),
    });
    prNumber = Number(answer.value);
  }
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    throw new SfError(t('testRunInvalidPullRequest', { value: prFlag ?? '' }));
  }
  const gitProvider = await GitProvider.getInstance();
  if (!gitProvider) {
    throw new SfError(t('testRunGitProviderRequired'));
  }
  const pullRequest = await gitProvider.getPullRequestById(prNumber);
  if (!pullRequest) {
    throw new SfError(t('testRunPullRequestNotFound', { pr: prNumber }));
  }
  return pullRequest;
}

/** The test tools the project declares, with their label and whether sfdx-hardis knows them. No call to the tools. */
export async function listDeclaredTestRunProviders(): Promise<Array<TestRunProviderDeclaration & { label: string; known: boolean }>> {
  return getDeclaredTestRunProviders(await getConfig('project')).map((declaration) => {
    const descriptor = allTestRunProviders.find((candidate) => candidate.key === declaration.provider);
    return { ...declaration, label: descriptor?.label || declaration.provider, known: Boolean(descriptor) };
  });
}

/** The gates of both phases that apply to a Pull Request, or to a target branch when there is none. */
export async function listTestRunGatesForCommand(
  pullRequest: CommonPullRequestInfo | null,
  targetBranch: string | null
): Promise<{ preDeploy: SerializedTestRunGate[]; postDeploy: SerializedTestRunGate[] }> {
  const gatesOf = async (when: TestRunWhen): Promise<SerializedTestRunGate[]> => {
    const context = pullRequest
      ? await buildPullRequestTestRunContext(pullRequest, when)
      : { ...buildBranchTestRunContext(targetBranch || (await getCurrentGitBranch({ formatted: true })) || ''), when };
    return (await loadTestRunGates(context)).map(serializeTestRunGate);
  };
  return { preDeploy: await gatesOf('pre-deploy'), postDeploy: await gatesOf('post-deploy') };
}

/**
 * Latest results of the gates of a Pull Request, read only: nothing is started. Pre-deployment
 * gates on the org of its source branch (what its validation would decide), post-deployment gates
 * on the org of its target branch (the tests started by the last deployments).
 */
export async function checkTestRunsOfPullRequest(
  pullRequest: CommonPullRequestInfo,
  gateIds?: string[]
): Promise<{ preDeploy: TestRunGateResult[]; postDeploy: TestRunGateResult[] }> {
  const evaluate = async (when: TestRunWhen) => {
    const context = await buildPullRequestTestRunContext(pullRequest, when);
    return evaluateTestRunGates(await loadTestRunGates(context), context, { readOnly: true, gateIds });
  };
  return { preDeploy: await evaluate('pre-deploy'), postDeploy: await evaluate('post-deploy') };
}

/**
 * Latest results on the org of a branch, without a Pull Request (DevOps Pipeline branch status).
 * Only the gates that name their tests (suites, or a written list of tickets): the tickets of a
 * deployment are only known from its Pull Requests.
 */
export async function checkTestRunsOfBranch(branch: string): Promise<TestRunGateResult[]> {
  const results: TestRunGateResult[] = [];
  // A branch is the source of the pre-deployment gates of its next steps, and the target of its own post-deployment ones
  for (const context of await buildBranchStatusTestRunContexts(branch)) {
    const gates = (await loadTestRunGates(context)).filter((gate) => gate.scope === 'suites' || (gate.tickets || []).length > 0);
    results.push(...(await evaluateTestRunGates(gates, context, { readOnly: true })));
  }
  return results;
}

/**
 * Run one gate of a Pull Request now: a pre-deployment gate runs its tests on the org of the source
 * branch and waits for them, a post-deployment gate starts its tests on the org of the target branch.
 */
export async function runTestRunOfPullRequest(pullRequest: CommonPullRequestInfo, gateId: string): Promise<TestRunGateResult> {
  for (const when of ['pre-deploy', 'post-deploy'] as TestRunWhen[]) {
    const context = await buildPullRequestTestRunContext(pullRequest, when);
    const gates = (await loadTestRunGates(context)).filter((gate) => gate.id === gateId);
    if (gates.length > 0) {
      const [result] = await evaluateTestRunGates(gates, context, { forceRun: when === 'pre-deploy', gateIds: [gateId] });
      return result;
    }
  }
  throw new SfError(t('testRunGateNotFound', { id: gateId, pr: pullRequest.idStr }));
}

/** The ids of the gates of a Pull Request, for the interactive choice of the gate to run. */
export async function promptTestRunGate(pullRequest: CommonPullRequestInfo): Promise<string> {
  const { preDeploy, postDeploy } = await listTestRunGatesForCommand(pullRequest, null);
  const gates = [...preDeploy, ...postDeploy];
  if (gates.length === 0) {
    throw new SfError(t('testRunNoGates', { pr: pullRequest.idStr }));
  }
  const answer = await prompts({
    type: 'select',
    name: 'value',
    message: t('testRunPromptGate'),
    description: t('testRunPromptGateDescription'),
    choices: gates.map((gate) => ({
      title: `${gate.label || gate.id} (${gate.when === 'pre-deploy' ? t('testRunsPreDeployLabel') : t('testRunsPostDeployLabel')})`,
      value: gate.id,
    })),
  });
  return String(answer.value);
}

export function serializeTestRunGate(gate: TestRunGate): SerializedTestRunGate {
  const { pullRequest, ...definition } = gate;
  return { ...definition, pullRequestId: pullRequest?.idNumber };
}

/** One row per gate, for the console table and its report file. */
export function buildTestRunResultRows(results: TestRunGateResult[]): Array<Record<string, string>> {
  return results.map((result) => ({
    gate: result.label,
    when: result.when,
    provider: result.providerLabel,
    environment: result.environment,
    status: result.blocking ? `${result.status} (blocking)` : result.status,
    result: describeTestRunOutcome(result),
    link: result.runs.find((run) => run.url)?.url || '',
  }));
}

export function logNoTestRunGates(commandThis: any, subject: string): void {
  uxLog('action', commandThis, c.cyan(t('testRunNoGatesFor', { subject })));
}
