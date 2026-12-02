import { expect } from 'chai';
import {
  applyRefreshedExternalTestResult,
  buildExternalTestCommentBody,
  buildExternalTestStateEntry,
  describeExternalTestStateEntry,
  EXTERNAL_TESTS_STATE_MARKER,
  getExternalTestStateEntries,
  latestExternalTestEntriesInOrg,
  listStartedExternalTestEntries,
  parseExternalTestCommentBody,
  recordExternalTestResults,
  type ExternalTestStateEntry,
} from '../../../src/common/externalTestProvider/utils/externalTestStateUtils.js';
import { flattenExternalTestResults, formatExternalTestDuration } from '../../../src/common/externalTestProvider/utils/externalTestFormat.js';
import { decodeAllHiddenJsonMarkers, decodeHiddenJsonMarker, encodeHiddenJsonMarker } from '../../../src/common/gitProvider/utils/prCommentHiddenData.js';
import { getPrCommentKind } from '../../../src/common/gitProvider/utils/prCommentNav.js';
import type { ExternalTestGateResult } from '../../../src/common/externalTestProvider/utils/externalTestTypes.js';

function gateResult(overrides: Partial<ExternalTestGateResult> = {}): ExternalTestGateResult {
  return {
    id: 'e2e',
    label: 'End to end',
    provider: 'testzeus',
    providerLabel: 'TestZeus',
    when: 'pre-deploy',
    mode: 'check',
    environment: 'helios_integration',
    branch: 'integration',
    status: 'passed',
    blocking: false,
    allowFailure: false,
    tests: [],
    runs: [],
    ticketsWithoutTests: [],
    origin: 'project',
    ...overrides,
  };
}

function suiteResult(passed: number, failed: number): ExternalTestGateResult['tests'] {
  const children = [
    ...Array.from({ length: failed }, (_, index) => ({ name: `Failing ${index}`, status: 'failed' as const, finishedAt: '2026-12-01 10:00:00Z', message: 'Button not found' })),
    ...Array.from({ length: passed }, (_, index) => ({ name: `Passing test number ${index}`, status: 'passed' as const, durationSeconds: 42, run: { id: `r${index}`, url: `https://tz.example/test-runs/r${index}` } })),
  ];
  return [{ name: 'smoke', suite: 'smoke', status: failed > 0 ? 'failed' : 'passed', run: { id: 'sr1', url: 'https://tz.example/test-suite-runs/sr1' }, children }];
}

describe('externalTestStateUtils', () => {
  beforeEach(() => {
    globalThis._externalTestState = undefined;
  });

  it('keeps every test a suite ran, the ones that did not pass first, and reads them back from the comment', () => {
    const entry = buildExternalTestStateEntry(gateResult({ status: 'failed', tests: suiteResult(3, 1), runs: [{ id: 'sr1', url: 'https://tz.example/test-suite-runs/sr1', label: 'smoke' }] }), {
      orgBranch: 'integration',
      prNumber: 12,
      jobUrl: 'https://ci.example/job/1',
    });
    expect(entry.passed).to.equal(3);
    expect(entry.failed).to.equal(1);
    expect(entry.tests.map((test) => test.name)).to.deep.equal(['Failing 0', 'Passing test number 0', 'Passing test number 1', 'Passing test number 2']);
    expect(entry.tests[0]).to.include({ suite: 'smoke', message: 'Button not found', finishedAt: '2026-12-01T10:00:00.000Z' });

    const body = buildExternalTestCommentBody([entry]);
    expect(body.startsWith(EXTERNAL_TESTS_STATE_MARKER)).to.be.true;
    expect(getPrCommentKind(body)).to.equal('externalTests');
    expect(body).to.contain('| End to end | Before deployment | TestZeus | ❌ 3 passed, 1 failed');
    expect(body).to.contain('<details open>');
    expect(body).to.contain('[Passing test number 1](https://tz.example/test-runs/r1)');
    expect(parseExternalTestCommentBody(body, 12)).to.deep.equal([entry]);
  });

  it('records a Pull Request external test on its own Pull Request, the others on the one of the job, never a skip', () => {
    const recorded = recordExternalTestResults(
      [
        gateResult({ id: 'project-test' }),
        gateResult({ id: 'story-test', origin: 'pull-request', pullRequestId: 7 }),
        gateResult({ id: 'not-here', status: 'skipped' }),
      ],
      { orgBranch: 'uat', jobPrNumber: 30 }
    );
    expect(recorded).to.equal(2);
    expect(getExternalTestStateEntries(30).map((entry) => `${entry.id}@${entry.orgBranch}`)).to.deep.equal(['project-test@uat']);
    expect(getExternalTestStateEntries(7).map((entry) => entry.id)).to.deep.equal(['story-test']);
  });

  it('does not record again a result the comment already holds when asked to skip unchanged ones', () => {
    const target = { orgBranch: 'uat', jobPrNumber: 30 };
    expect(recordExternalTestResults([gateResult({ tests: suiteResult(2, 0) })], target)).to.equal(1);
    globalThis._externalTestState!.dirtyPrs.clear();
    expect(recordExternalTestResults([gateResult({ tests: suiteResult(2, 0) })], { ...target, skipUnchanged: true })).to.equal(0);
    expect(globalThis._externalTestState!.dirtyPrs.size).to.equal(0);
    expect(recordExternalTestResults([gateResult({ status: 'failed', tests: suiteResult(1, 1) })], { ...target, skipUnchanged: true })).to.equal(1);
  });

  it('replaces a started run by its final result, never by an older run nor by an error', () => {
    recordExternalTestResults([gateResult({ when: 'post-deploy', mode: 'trigger', status: 'triggered', runs: [{ id: 'sr9', url: 'https://tz.example/test-suite-runs/sr9' }] })], {
      orgBranch: 'integration',
      jobPrNumber: 5,
    });
    const [started] = listStartedExternalTestEntries(5);
    expect(started.status).to.equal('triggered');

    expect(applyRefreshedExternalTestResult(started, gateResult({ when: 'post-deploy', status: 'error', message: 'unreachable' }))).to.be.false;
    const older = gateResult({ when: 'post-deploy', tests: [{ name: 'Login', status: 'passed', finishedAt: '2020-01-01T00:00:00Z' }] });
    expect(applyRefreshedExternalTestResult(started, older)).to.be.false;

    const newer = gateResult({ when: 'post-deploy', status: 'failed', tests: suiteResult(2, 1) });
    expect(applyRefreshedExternalTestResult({ ...started, date: '2026-12-01T09:00:00Z' }, newer)).to.be.true;
    const [refreshed] = getExternalTestStateEntries(5);
    expect(refreshed.status).to.equal('failed');
    expect(refreshed.refreshedAt).to.be.a('string');
    expect(listStartedExternalTestEntries(5)).to.have.length(0);
  });

  it('fits the size limit by leaving out passed tests of the oldest results first, keeping the failed ones', () => {
    const old = { ...buildExternalTestStateEntry(gateResult({ id: 'old', status: 'failed', tests: suiteResult(150, 2) }), { orgBranch: 'integration', prNumber: 1 }), date: '2026-11-01T00:00:00Z' };
    const recent = { ...buildExternalTestStateEntry(gateResult({ id: 'recent', tests: suiteResult(5, 0) }), { orgBranch: 'uat', prNumber: 1 }), date: '2026-12-01T00:00:00Z' };
    const full = buildExternalTestCommentBody([old, recent]);
    const budget = 6000;
    expect(full.length).to.be.greaterThan(budget);
    const body = buildExternalTestCommentBody([old, recent], { budget });
    expect(body.length).to.be.at.most(budget);
    expect(body).to.contain('Shortened to fit');
    const parsed = parseExternalTestCommentBody(body, 1);
    const parsedOld = parsed.find((entry) => entry.id === 'old')!;
    expect(parsedOld.tests.map((test) => test.status)).to.deep.equal(['failed', 'failed']);
    expect(parsedOld.passed).to.equal(150);
    expect(parsedOld.testsLeftOut).to.equal(150);
    expect(parsed.find((entry) => entry.id === 'recent')!.tests).to.have.length(5);
  });

  it('reports the tickets without a test apart from the tests that never ran', () => {
    const entry = buildExternalTestStateEntry(gateResult({ tests: [{ name: 'Create Opportunity', status: 'passed', ticket: 'SFBUTECH-262' }], ticketsWithoutTests: ['MKTCRMHG-1004', 'MKTCRMHG-1005'] }), { orgBranch: 'uat', prNumber: 516 });
    expect(entry).to.include({ passed: 1, missing: 0, withoutTests: 2 });
    expect(describeExternalTestStateEntry(entry)).to.equal('1 passed, no test for 2 tickets');
  });

  it('keeps a label with a column separator inside its table cell', () => {
    const body = buildExternalTestCommentBody([buildExternalTestStateEntry(gateResult({ label: 'Smoke | sales' }), { orgBranch: 'uat', prNumber: 3 })]);
    expect(body).to.contain('| Smoke \\| sales | Before deployment |');
  });

  it('gives the latest result of each external test and phase in one org, across Pull Requests', () => {
    const at = (id: string, orgBranch: string, date: string, prNumber: number): ExternalTestStateEntry => ({
      ...buildExternalTestStateEntry(gateResult({ id }), { orgBranch, prNumber }),
      date,
    });
    const latest = latestExternalTestEntriesInOrg(
      [at('e2e', 'uat', '2026-11-01T00:00:00Z', 1), at('e2e', 'uat', '2026-11-20T00:00:00Z', 2), at('e2e', 'integration', '2026-11-25T00:00:00Z', 3), at('smoke', 'uat', '2026-11-02T00:00:00Z', 1)],
      'uat'
    );
    expect(latest.map((entry) => `${entry.id}#${entry.prNumber}`)).to.deep.equal(['e2e#2', 'smoke#1']);
  });
});

describe('external test format helpers', () => {
  it('replaces a suite by the tests it ran, each one naming its suite', () => {
    expect(flattenExternalTestResults(suiteResult(1, 0)).map((test) => `${test.suite}/${test.name}`)).to.deep.equal(['smoke/Passing test number 0']);
    expect(flattenExternalTestResults([{ name: 'Login', status: 'passed' }])).to.deep.equal([{ name: 'Login', status: 'passed' }]);
  });

  it('writes a duration the short way', () => {
    expect(formatExternalTestDuration(undefined)).to.equal('');
    expect(formatExternalTestDuration(12)).to.equal('12s');
    expect(formatExternalTestDuration(185)).to.equal('3m 05s');
    expect(formatExternalTestDuration(3720)).to.equal('1h 02m');
  });
});

describe('prCommentHiddenData', () => {
  it('writes a JSON value out of sight and reads it back', () => {
    const marker = encodeHiddenJsonMarker('meta', { note: 'done -- by hand | ok' });
    expect(marker).to.match(/^<!-- meta:[A-Za-z0-9+/=]+ -->$/);
    expect(decodeHiddenJsonMarker('meta', `cell ${marker} text`)).to.deep.equal({ note: 'done -- by hand | ok' });
    expect(encodeHiddenJsonMarker('outputs', { big: 'x'.repeat(100) }, 20)).to.equal('');
    expect(decodeAllHiddenJsonMarkers('a', `${encodeHiddenJsonMarker('a', 1)} ${encodeHiddenJsonMarker('b', 2)} ${encodeHiddenJsonMarker('a', 3)}`)).to.deep.equal([1, 3]);
  });
});
