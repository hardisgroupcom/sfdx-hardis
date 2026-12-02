/*
Started runs of external tests, refreshed from their test tool. A post-deployment run is only
started by its job, which never waits for it: its stored result says "started" until someone with
the credentials of the tool reads it again. The check command, the next validation job and the
release notes do, and write the final result back to the Pull Request comment.
*/

import c from 'chalk';
import type { CommonPullRequestInfo } from '../../gitProvider/index.js';
import { t } from '../../utils/i18n.js';
import { uxLog } from '../../utils/index.js';
import {
  applyRefreshedExternalTestResult,
  listStartedExternalTestEntries,
  loadExternalTestState,
  persistExternalTestState,
  type ExternalTestStateEntry,
} from './externalTestStateUtils.js';

const LOG_PREFIX = '[ExternalTests]';

/**
 * Read the started runs of these Pull Requests from their tools, and store the final results.
 * `orgBranch` limits the refresh to the results of one org. Never throws: a tool that cannot be
 * read leaves its result as it was. Returns how many results changed.
 */
export async function refreshStartedExternalTestResults(pullRequests: CommonPullRequestInfo[], options: { orgBranch?: string } = {}): Promise<number> {
  const withNumber = pullRequests.filter((pullRequest) => pullRequest?.idNumber > 0);
  if (withNumber.length === 0) {
    return 0;
  }
  try {
    await loadExternalTestState(withNumber.map((pullRequest) => pullRequest.idNumber));
  } catch (e) {
    uxLog('warning', null, c.yellow(`${LOG_PREFIX} ${t('externalTestRefreshFailed', { id: '*', message: (e as Error).message })}`));
    return 0;
  }
  let refreshed = 0;
  for (const pullRequest of withNumber) {
    const started = listStartedExternalTestEntries(pullRequest.idNumber).filter(
      (entry) => (!options.orgBranch || entry.orgBranch === options.orgBranch) && canBeReadAgain(entry, pullRequest)
    );
    for (const group of groupByCell(started)) {
      refreshed += await refreshGroup(pullRequest, group);
    }
  }
  if (refreshed > 0) {
    uxLog('log', null, c.grey(`${LOG_PREFIX} ${t('externalTestStartedRunsRefreshed', { count: refreshed })}`));
    await persistExternalTestState();
  }
  return refreshed;
}

// A pre-deployment result is read on the org of the source branch of the Pull Request: only when
// it was recorded for the target of that Pull Request (not when a promotion carried it further)
function canBeReadAgain(entry: ExternalTestStateEntry, pullRequest: CommonPullRequestInfo): boolean {
  return entry.when === 'post-deploy' || entry.orgBranch === pullRequest.targetBranch;
}

// The started results of one phase in one org: one evaluation of the external tests reads them all
function groupByCell(entries: ExternalTestStateEntry[]): ExternalTestStateEntry[][] {
  const groups = new Map<string, ExternalTestStateEntry[]>();
  for (const entry of entries) {
    const key = `${entry.when}|${entry.orgBranch}`;
    groups.set(key, [...(groups.get(key) || []), entry]);
  }
  return [...groups.values()];
}

async function refreshGroup(pullRequest: CommonPullRequestInfo, entries: ExternalTestStateEntry[]): Promise<number> {
  const { when, orgBranch } = entries[0];
  try {
    // Dynamic import: externalTestUtils refreshes the started runs before its own evaluation
    const { buildPullRequestExternalTestContext, evaluateExternalTestGates, loadExternalTestGates } = await import('../../utils/externalTestUtils.js');
    const context = await buildPullRequestExternalTestContext(pullRequest, when, { targetBranch: orgBranch });
    const gateIds = entries.map((entry) => entry.id);
    const results = await evaluateExternalTestGates(await loadExternalTestGates(context), context, { readOnly: true, gateIds, quiet: true });
    let changed = 0;
    for (const entry of entries) {
      const result = results.find((candidate) => candidate.id === entry.id);
      if (result && applyRefreshedExternalTestResult(entry, result)) {
        changed++;
      }
    }
    return changed;
  } catch (e) {
    uxLog('warning', null, c.yellow(`${LOG_PREFIX} ${t('externalTestRefreshFailed', { id: entries.map((entry) => entry.id).join(', '), message: (e as Error).message })}`));
    return 0;
  }
}
