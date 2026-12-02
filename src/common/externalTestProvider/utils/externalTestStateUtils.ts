/*
Results of the external tests of a Pull Request, kept in a comment of that Pull Request, like the
state of its deployment actions: one row per external test and phase, one column per org, each cell
the latest result there. Each result also keeps what the test tool ran and returned: its runs, and
every test with its status, suite or ticket, link, duration and finish date.

What the code reads back is the hidden data at the end of the comment (one marker per result); the
visible text is drawn from it and may be shortened to fit the size limit of the git provider.

Written by the CI jobs, the external-test check and run commands and the release notes. A result
whose run was only started (post-deployment tests) is replaced once the tool reports its end.
*/

import c from 'chalk';
import { GitProvider } from '../../gitProvider/index.js';
import { EXTERNAL_TESTS_STATE_MARKER, extractPrCommentNavLine, getPrCommentNavLinks, isPrCommentNavEnabled, renderPrCommentNav, wrapPrCommentNav } from '../../gitProvider/utils/prCommentNav.js';
import { decodeAllHiddenJsonMarkers, encodeHiddenJsonMarker } from '../../gitProvider/utils/prCommentHiddenData.js';
import { formatShortDate } from '../../gitProvider/utils/utilsPrCommentDates.js';
import { escapePrCommentCell, escapePrCommentInline, getOrgBranchWeight } from '../../gitProvider/utils/prCommentMarkdown.js';
import { gitProviderBatchSizes, mapInAdaptiveBatchesSettled } from '../../utils/adaptiveBatch.js';
import { t } from '../../utils/i18n.js';
import { uxLog } from '../../utils/index.js';
import { externalTestCaseIcon, flattenExternalTestResults, formatExternalTestDuration } from './externalTestFormat.js';
import type { ExternalTestGateResult, ExternalTestGateStatus, ExternalTestResult, ExternalTestRunRef, ExternalTestStatus, ExternalTestWhen } from './externalTestTypes.js';

export { EXTERNAL_TESTS_STATE_MARKER };

// Name of the hidden marker carrying one result
const ENTRY_MARKER_NAME = 'external-test-result';
// What one result keeps at most of what the tool returned
export const MAX_STORED_TESTS = 200;
export const MAX_STORED_RUNS = 20;
const MAX_MESSAGE_CHARS = 200;
// Room for the frame the git provider adds around a comment (markers, footer)
const FRAME_RESERVE = 2000;
const LOG_PREFIX = '[ExternalTests]';

/** One test as the tool returned it, kept in a stored result. */
export interface ExternalTestStateTest {
  name: string;
  status: ExternalTestStatus;
  ticket?: string;
  suite?: string;
  url?: string;
  finishedAt?: string;
  durationSeconds?: number;
  message?: string;
}

/** The latest result of one external test, in one phase, in one org, kept on one Pull Request. */
export interface ExternalTestStateEntry {
  id: string;
  label: string;
  provider: string;
  providerLabel: string;
  when: ExternalTestWhen;
  // Org branch the job deployed to: the column of the result
  orgBranch: string;
  // Test tool environment the tests ran on
  environment: string;
  status: Exclude<ExternalTestGateStatus, 'skipped' | 'unknown'>;
  passed: number;
  failed: number;
  missing: number;
  running: number;
  // Tickets of the deployment with no test in the tool: only reported, unless requireTestsPerTicket
  withoutTests?: number;
  date: string;
  jobUrl?: string;
  // Set when a check replaced a started run with its final result
  refreshedAt?: string;
  message?: string;
  runs: ExternalTestRunRef[];
  tests: ExternalTestStateTest[];
  // Tests of the run left out of `tests` (size caps)
  testsLeftOut?: number;
  prNumber: number;
}

interface ExternalTestStateBucket {
  entriesByPr: Map<number, ExternalTestStateEntry[]>;
  dirtyPrs: Set<number>;
}

declare global {
  // eslint-disable-next-line no-var
  var _externalTestState: ExternalTestStateBucket | undefined;
}

/** Results of a job, as stored: where each one goes is decided by recordExternalTestResults. */
export interface ExternalTestRecordTarget {
  // Org branch the job deploys to
  orgBranch: string;
  // Pull Request of the job: the project and branch external tests are recorded there
  jobPrNumber: number | null;
  jobUrl?: string;
  // A read of the tools (check command, VS Code statuses): a result the comment already holds is
  // not written again, so reading the statuses does not edit the comment each time
  skipUnchanged?: boolean;
}

/**
 * Load the stored results of these Pull Requests (once per process and Pull Request), in the
 * adaptive batches of the git provider.
 */
export async function loadExternalTestState(prNumbers: number[]): Promise<void> {
  const state = getState();
  const toLoad = [...new Set(prNumbers)].filter((prNumber) => prNumber > 0 && !state.entriesByPr.has(prNumber));
  if (toLoad.length === 0) {
    return;
  }
  const bodies = await mapInAdaptiveBatchesSettled(toLoad, (prNumber) => GitProvider.tryGetCommentBodyByMarkerForPr(EXTERNAL_TESTS_STATE_MARKER, prNumber, 'External tests'), {
    sizes: gitProviderBatchSizes(await GitProvider.getInstance()),
    onBackoff: (size, e, waitMs) =>
      uxLog('log', null, c.grey(`${LOG_PREFIX} ${t('providerThrottledBackoff', { count: size, waitSeconds: Math.round(waitMs / 1000), message: (e as Error)?.message || '' })}`)),
    onError: () => undefined,
  });
  for (const [index, prNumber] of toLoad.entries()) {
    const body = bodies[index];
    state.entriesByPr.set(prNumber, body ? parseExternalTestCommentBody(body, prNumber) : []);
  }
}

/** Stored results of a Pull Request (its state must have been loaded or recorded first). */
export function getExternalTestStateEntries(prNumber: number): ExternalTestStateEntry[] {
  return [...(getState().entriesByPr.get(prNumber) || [])];
}

/**
 * Record the results of a job. A Pull Request external test goes to its own Pull Request, a
 * project or branch one to the Pull Request of the job. A skipped external test records nothing:
 * a skip is not a result and must not hide the one already known. Nor does an unknown one (its
 * tool is not connected where the command runs).
 */
export function recordExternalTestResults(results: ExternalTestGateResult[], target: ExternalTestRecordTarget): number {
  let recorded = 0;
  for (const result of results) {
    if (result.status === 'skipped' || result.status === 'unknown' || !result.id) {
      continue;
    }
    const prNumber = result.origin === 'pull-request' && result.pullRequestId ? result.pullRequestId : target.jobPrNumber;
    if (!prNumber || prNumber <= 0) {
      continue;
    }
    const entry = buildExternalTestStateEntry(result, { orgBranch: target.orgBranch, prNumber, jobUrl: target.jobUrl });
    if (target.skipUnchanged && getExternalTestStateEntries(prNumber).some((stored) => sameCell(stored, entry) && sameResult(stored, entry))) {
      continue;
    }
    upsertEntry(entry);
    recorded++;
  }
  return recorded;
}

/** Stored results whose run was started and whose end is not known yet. */
export function listStartedExternalTestEntries(prNumber: number): ExternalTestStateEntry[] {
  return getExternalTestStateEntries(prNumber).filter((entry) => isStartedEntry(entry));
}

/**
 * Replace a started result with what a later check of the tool found, when the run ended: passed
 * or failed, and not finished before the result was stored (an older run of the same tests).
 * Returns true when the stored result changed.
 */
export function applyRefreshedExternalTestResult(entry: ExternalTestStateEntry, result: ExternalTestGateResult): boolean {
  if (!isStartedEntry(entry) || !['passed', 'failed'].includes(result.status)) {
    return false;
  }
  const refreshed = buildExternalTestStateEntry(result, { orgBranch: entry.orgBranch, prNumber: entry.prNumber, jobUrl: entry.jobUrl });
  if (refreshed.running > 0) {
    return false;
  }
  const finishedTimes = refreshed.tests.map((test) => (test.finishedAt ? Date.parse(test.finishedAt) : NaN)).filter((time) => !Number.isNaN(time));
  const startedAt = Date.parse(entry.date);
  if (finishedTimes.length > 0 && !Number.isNaN(startedAt) && Math.max(...finishedTimes) < startedAt) {
    return false;
  }
  const now = new Date().toISOString();
  upsertEntry({
    ...refreshed,
    // The run started by the job: keep its links when the check found the tests one by one
    runs: refreshed.runs.length > 0 ? refreshed.runs : entry.runs,
    date: finishedTimes.length > 0 ? new Date(Math.max(...finishedTimes)).toISOString() : now,
    refreshedAt: now,
  });
  return true;
}

/**
 * Write the results recorded since the last write to their Pull Request comments. The comment is
 * read again first: the results of the other orgs, written by other jobs, are kept.
 */
export async function persistExternalTestState(): Promise<void> {
  const state = getState();
  if (state.dirtyPrs.size === 0) {
    return;
  }
  const gitProvider = await GitProvider.getInstance();
  const budget = (gitProvider?.getMaxPullRequestCommentLength() || 50000) - FRAME_RESERVE;
  for (const prNumber of [...state.dirtyPrs]) {
    const existingBody = await GitProvider.tryGetCommentBodyByMarkerForPr(EXTERNAL_TESTS_STATE_MARKER, prNumber, 'External tests');
    const merged = mergeEntries(state.entriesByPr.get(prNumber) || [], existingBody ? parseExternalTestCommentBody(existingBody, prNumber) : []);
    state.entriesByPr.set(prNumber, merged);
    const body = buildExternalTestCommentBody(merged, { previousBody: existingBody, budget });
    const refused = await GitProvider.tryUpsertCommentByMarkerForPr(EXTERNAL_TESTS_STATE_MARKER, prNumber, body, 'External tests');
    if (refused) {
      uxLog('warning', null, c.yellow(`${LOG_PREFIX} ${t('externalTestResultsNotRecorded', { pr: prNumber, message: refused })}`));
    } else {
      uxLog('log', null, c.grey(`${LOG_PREFIX} ${t('externalTestResultsRecorded', { count: merged.length, pr: prNumber })}`));
    }
  }
  state.dirtyPrs.clear();
}

/** The results stored in the body of an External tests comment. */
export function parseExternalTestCommentBody(body: string, prNumber?: number): ExternalTestStateEntry[] {
  return decodeAllHiddenJsonMarkers(ENTRY_MARKER_NAME, body)
    .filter(isEntryLike)
    .map((entry) => ({ ...entry, prNumber: prNumber ?? entry.prNumber }));
}

/** The latest stored result of each external test and phase in an org, across Pull Requests. */
export function latestExternalTestEntriesInOrg(entries: ExternalTestStateEntry[], orgBranch: string): ExternalTestStateEntry[] {
  const latest = new Map<string, ExternalTestStateEntry>();
  for (const entry of entries.filter((candidate) => candidate.orgBranch === orgBranch)) {
    const key = `${entry.id}|${entry.when}`;
    const known = latest.get(key);
    if (!known || Date.parse(entry.date) > Date.parse(known.date)) {
      latest.set(key, entry);
    }
  }
  return sortEntries([...latest.values()]);
}

/** "12 passed, 1 failed", "started", "error: ...": the result of a stored external test, in English. */
export function describeExternalTestStateEntry(entry: ExternalTestStateEntry): string {
  if (entry.status === 'triggered') {
    return 'started';
  }
  if (entry.status === 'error') {
    return `error${entry.message ? `: ${entry.message}` : ''}`;
  }
  const parts: string[] = [];
  if (entry.passed > 0) parts.push(`${entry.passed} passed`);
  if (entry.failed > 0) parts.push(`${entry.failed} failed`);
  if (entry.missing > 0) parts.push(`${entry.missing} never ran`);
  if (entry.running > 0) parts.push(`${entry.running} still running`);
  if (entry.withoutTests && entry.withoutTests > 0) parts.push(`no test for ${entry.withoutTests} ticket${entry.withoutTests > 1 ? 's' : ''}`);
  return parts.length > 0 ? parts.join(', ') : entry.message || 'no test';
}

/** Icon of a stored result. */
export function externalTestStateIcon(status: ExternalTestStateEntry['status']): string {
  switch (status) {
    case 'passed':
      return '✅';
    case 'triggered':
      return '🚀';
    case 'running':
      return '⏳';
    case 'failed':
      return '❌';
    default:
      return '⚠️';
  }
}

/**
 * The comment: the matrix of the latest results, then what each one ran, then the hidden data.
 * When it is too long for the git provider, the passed tests of the oldest results are left out
 * first (from the visible lists, then from the hidden data); the tests that did not pass and the
 * counts always stay.
 */
export function buildExternalTestCommentBody(entries: ExternalTestStateEntry[], options: { previousBody?: string | null; budget?: number } = {}): string {
  const budget = options.budget ?? Number.MAX_SAFE_INTEGER;
  const sorted = sortEntries(entries);
  const header = `${EXTERNAL_TESTS_STATE_MARKER}\n${buildNavBlock(options.previousBody)}## 🧪 External tests\n\nLatest result of each external test of this Pull Request, in each org.\n\n`;
  const matrix = buildMatrix(sorted);
  // Oldest first: the ones shortened first
  const byAge = [...sorted].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const stored = new Map(sorted.map((entry) => [entry, entry]));
  const details = new Map(sorted.map((entry) => [entry, buildDetails(entry, false)]));
  let notice = '';
  const assemble = () =>
    header +
    matrix +
    sorted.map((entry) => details.get(entry)).filter(Boolean).join('\n\n') +
    notice +
    '\n\n' +
    sorted.map((entry) => encodeHiddenJsonMarker(ENTRY_MARKER_NAME, stored.get(entry))).join('\n');
  // 1. The visible lists keep their tests that did not pass
  for (const entry of byAge) {
    if (assemble().length <= budget) break;
    details.set(entry, buildDetails(entry, true));
    notice = SHORTENED_NOTICE;
  }
  // 2. The hidden data keeps their tests that did not pass
  for (const entry of byAge) {
    if (assemble().length <= budget) break;
    stored.set(entry, withoutPassedTests(stored.get(entry)!));
  }
  // 3. The visible lists go, then the hidden tests: the matrix and the counts stay
  for (const entry of byAge) {
    if (assemble().length <= budget) break;
    details.set(entry, '');
  }
  for (const entry of byAge) {
    if (assemble().length <= budget) break;
    const current = stored.get(entry)!;
    stored.set(entry, { ...current, tests: [], testsLeftOut: (current.testsLeftOut || 0) + current.tests.length });
  }
  return assemble();
}

/** One stored result from the result of an external test. */
export function buildExternalTestStateEntry(result: ExternalTestGateResult, target: { orgBranch: string; prNumber: number; jobUrl?: string }): ExternalTestStateEntry {
  const allTests = flattenExternalTestResults(result.tests).map(toStateTest);
  // The tests that did not pass come first, so a cap never hides them
  const ordered = [...allTests.filter((test) => test.status !== 'passed'), ...allTests.filter((test) => test.status === 'passed')];
  const tests = ordered.slice(0, MAX_STORED_TESTS);
  const count = (status: ExternalTestStatus) => allTests.filter((test) => test.status === status).length;
  return withoutUndefinedValues({
    id: result.id,
    label: result.label,
    provider: result.provider,
    providerLabel: result.providerLabel,
    when: result.when,
    orgBranch: target.orgBranch,
    environment: result.environment,
    status: result.status === 'skipped' || result.status === 'unknown' ? 'error' : result.status,
    passed: count('passed'),
    failed: count('failed'),
    missing: count('missing'),
    withoutTests: result.ticketsWithoutTests?.length || undefined,
    running: count('running'),
    date: new Date().toISOString(),
    jobUrl: target.jobUrl || undefined,
    message: truncate(result.message),
    runs: (result.runs || []).slice(0, MAX_STORED_RUNS).map((run) => ({ id: run.id, url: run.url, label: run.label })),
    tests,
    testsLeftOut: allTests.length > tests.length ? allTests.length - tests.length : undefined,
    prNumber: target.prNumber,
  });
}

const SHORTENED_NOTICE = '\n\n✂️ _Shortened to fit the size limit of the git provider: the passed tests of the oldest results are left out, the tests that did not pass are all listed._';

const WHEN_LABELS: Record<ExternalTestWhen, string> = { 'pre-deploy': 'Before deployment', 'post-deploy': 'After deployment' };

function getState(): ExternalTestStateBucket {
  if (!globalThis._externalTestState) {
    globalThis._externalTestState = { entriesByPr: new Map(), dirtyPrs: new Set() };
  }
  return globalThis._externalTestState;
}

function upsertEntry(entry: ExternalTestStateEntry): void {
  const state = getState();
  const entries = state.entriesByPr.get(entry.prNumber) || [];
  const index = entries.findIndex((candidate) => sameCell(candidate, entry));
  if (index >= 0) {
    entries[index] = entry;
  } else {
    entries.push(entry);
  }
  state.entriesByPr.set(entry.prNumber, entries);
  state.dirtyPrs.add(entry.prNumber);
}

// The results of this process win for their cell; the other cells of the comment are kept
function mergeEntries(inMemory: ExternalTestStateEntry[], existing: ExternalTestStateEntry[]): ExternalTestStateEntry[] {
  const merged = [...inMemory];
  for (const entry of existing) {
    if (!merged.some((candidate) => sameCell(candidate, entry))) {
      merged.push(entry);
    }
  }
  return merged;
}

function sameCell(a: ExternalTestStateEntry, b: ExternalTestStateEntry): boolean {
  return a.id === b.id && a.when === b.when && a.orgBranch === b.orgBranch;
}

// The same outcome, whatever the date it was stored and the job that stored it
function sameResult(a: ExternalTestStateEntry, b: ExternalTestStateEntry): boolean {
  const outcome = (entry: ExternalTestStateEntry) =>
    JSON.stringify([entry.status, entry.passed, entry.failed, entry.missing, entry.running, entry.withoutTests || 0, entry.environment, entry.message || '', entry.runs, entry.tests, entry.testsLeftOut || 0]);
  return outcome(a) === outcome(b);
}

function isStartedEntry(entry: ExternalTestStateEntry): boolean {
  return entry.status === 'triggered' || entry.status === 'running';
}

function buildNavBlock(previousBody?: string | null): string {
  if (!isPrCommentNavEnabled()) {
    return '';
  }
  let navLine = renderPrCommentNav(getPrCommentNavLinks(), 'externalTests');
  if (navLine === '' && previousBody) {
    navLine = extractPrCommentNavLine(previousBody) || '';
  }
  return wrapPrCommentNav(navLine) + '\n\n';
}

function buildMatrix(entries: ExternalTestStateEntry[]): string {
  if (entries.length === 0) {
    return '_No result recorded yet._\n\n';
  }
  const orgs = sortOrgBranches([...new Set(entries.map((entry) => entry.orgBranch))]);
  const rows = new Map<string, ExternalTestStateEntry[]>();
  for (const entry of entries) {
    const key = `${entry.id}|${entry.when}`;
    rows.set(key, [...(rows.get(key) || []), entry]);
  }
  const lines = [`| External test | When | Tool | ${orgs.map(escapePrCommentCell).join(' | ')} |`, `|---|---|---|${orgs.map(() => '---').join('|')}|`];
  for (const rowEntries of rows.values()) {
    const first = rowEntries[0];
    const cells = orgs.map((org) => {
      const entry = rowEntries.find((candidate) => candidate.orgBranch === org);
      if (!entry) {
        return '';
      }
      const link = entry.runs.find((run) => run.url)?.url || entry.jobUrl;
      const date = formatShortDate(entry.date);
      return `${externalTestStateIcon(entry.status)} ${escapePrCommentCell(describeExternalTestStateEntry(entry))}<br/>${link ? `[${date}](${link})` : date}`;
    });
    lines.push(`| ${escapePrCommentCell(first.label)} | ${WHEN_LABELS[first.when]} | ${escapePrCommentCell(first.providerLabel)} | ${cells.join(' | ')} |`);
  }
  return `${lines.join('\n')}\n\n`;
}

// What one result ran, folded: open when a test did not pass
function buildDetails(entry: ExternalTestStateEntry, failedOnly: boolean): string {
  const shown = failedOnly ? entry.tests.filter((test) => test.status !== 'passed') : entry.tests;
  const leftOut = entry.tests.length - shown.length + (entry.testsLeftOut || 0);
  const runs = entry.runs.filter((run) => run.url).map((run) => `[${escapePrCommentInline(run.label || run.id)}](${run.url})`);
  if (shown.length === 0 && leftOut === 0 && runs.length === 0) {
    return '';
  }
  const lines: string[] = [];
  if (runs.length > 0) {
    lines.push(`Runs: ${runs.join(', ')}`, '');
  }
  if (shown.length > 0) {
    lines.push('| | Test | Suite or ticket | Duration | Finished |', '|---|---|---|---|---|');
    for (const test of shown) {
      const name = test.url ? `[${escapePrCommentCell(test.name)}](${test.url})` : escapePrCommentCell(test.name);
      const message = test.message ? `<br/>_${escapePrCommentCell(test.message)}_` : '';
      lines.push(
        `| ${externalTestCaseIcon(test.status)} | ${name}${message} | ${escapePrCommentCell(test.suite || test.ticket || '')} | ${formatExternalTestDuration(test.durationSeconds)} | ${test.finishedAt ? formatShortDate(test.finishedAt, { withTime: true }) : ''} |`
      );
    }
  }
  if (leftOut > 0) {
    lines.push('', `_${leftOut} passed test(s) not listed._`);
  }
  const open = entry.failed > 0 || entry.missing > 0 || entry.status === 'error';
  const summary = `${externalTestStateIcon(entry.status)} ${escapePrCommentInline(entry.label)}: ${WHEN_LABELS[entry.when].toLowerCase()} to ${escapePrCommentInline(entry.orgBranch)}, ${escapePrCommentInline(describeExternalTestStateEntry(entry))}`;
  return `<details${open ? ' open' : ''}>\n<summary>${summary}</summary>\n\n${lines.join('\n')}\n\n</details>`;
}

function withoutPassedTests(entry: ExternalTestStateEntry): ExternalTestStateEntry {
  const tests = entry.tests.filter((test) => test.status !== 'passed');
  return { ...entry, tests, testsLeftOut: (entry.testsLeftOut || 0) + entry.tests.length - tests.length };
}

function toStateTest(test: ExternalTestResult): ExternalTestStateTest {
  const stored: ExternalTestStateTest = { name: test.name, status: test.status };
  if (test.ticket) stored.ticket = test.ticket;
  if (test.suite) stored.suite = test.suite;
  if (test.run?.url) stored.url = test.run.url;
  const finishedAt = toIsoDate(test.finishedAt);
  if (finishedAt) stored.finishedAt = finishedAt;
  if (typeof test.durationSeconds === 'number') stored.durationSeconds = test.durationSeconds;
  const message = truncate(test.message);
  if (message) stored.message = message;
  return stored;
}

// Test tools write dates their own way ("2026-12-01 17:41:38.638Z" for TestZeus): kept as ISO dates
function toIsoDate(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString();
}

function sortEntries(entries: ExternalTestStateEntry[]): ExternalTestStateEntry[] {
  return [...entries].sort(
    (a, b) =>
      a.label.localeCompare(b.label) ||
      a.id.localeCompare(b.id) ||
      (a.when === b.when ? 0 : a.when === 'pre-deploy' ? -1 : 1) ||
      getOrgBranchWeight(a.orgBranch) - getOrgBranchWeight(b.orgBranch) ||
      a.orgBranch.localeCompare(b.orgBranch)
  );
}

function sortOrgBranches(orgs: string[]): string[] {
  return [...orgs].sort((a, b) => getOrgBranchWeight(a) - getOrgBranchWeight(b) || a.localeCompare(b));
}

function isEntryLike(value: unknown): value is ExternalTestStateEntry {
  const entry = value as ExternalTestStateEntry;
  return (
    !!entry &&
    typeof entry === 'object' &&
    typeof entry.id === 'string' &&
    typeof entry.orgBranch === 'string' &&
    typeof entry.status === 'string' &&
    (entry.when === 'pre-deploy' || entry.when === 'post-deploy') &&
    Array.isArray(entry.tests) &&
    Array.isArray(entry.runs)
  );
}

// A stored result reads back the same as it was written: JSON drops the keys left undefined
function withoutUndefinedValues<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

function truncate(text: string | undefined): string | undefined {
  if (!text) {
    return undefined;
  }
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > MAX_MESSAGE_CHARS ? `${flat.slice(0, MAX_MESSAGE_CHARS - 3)}...` : flat;
}
