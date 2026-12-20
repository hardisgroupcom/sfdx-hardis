import { withClock } from './deploymentClock.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { t } from '../../../src/common/utils/i18n.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { QuickDeployIneligible, runSmartCheck } from '../../../src/common/utils/asyncSmartDeploy.js';

describe('Quick Deploy preparation', () => {
  const id = '0Af000000000001AAA';

  it('respects a throttled validation read without replaying submission', async () => {
    await withClock(async clock => {
      await start(Object.assign(new Error(), { statusCode: 503, response: { headers: { 'retry-after': '3' } } }), valid);
      assert.deepEqual(clock.delays, [3001]);
      assert.equal(reads, 2);
      assert.equal(submissions, 1);
    });
  });
  const deployment = '0Af000000000002AAA';
  const valid = { id, checkOnly: true, done: true, success: true, status: 'Succeeded', completedDate: new Date().toISOString() };
  const refusal = (reason: string) => t('asyncQuickRefused', { validation: id, reason: t(reason) });
  let root: string;
  let reads: number;
  let submissions: number;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'quick-read-'));
    reads = submissions = 0;
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function start(...responses: unknown[]) {
    const metadata = {
      checkDeployStatus: async (requested: string, details: boolean) => {
        assert.equal(requested, id);
        assert.equal(details, true);
        const response = responses[Math.min(reads++, responses.length - 1)];
        if (response === null) throw null;
        if (typeof response === 'function') return response();
        if (response instanceof Error) throw response;
        return response;
      },
      deployRecentValidation: async () => { submissions++; return deployment; },
    };
    const org: any = { getOrgId: () => '00D000000000001', getUsername: () => 'target', getConnection: () => ({ metadata }) };
    return runSmartCheck(org, { async: true }, async plan => {
      plan.quickValidation = id;
      plan.context = { real: true, label: 'package', started: Date.now(), delta: false, testlevel: 'RunLocalTests', testClasses: '' };
    }, async () => assert.fail(), new AsyncJob<any>(org.getOrgId(), 'smart', value => value === deployment, root),
    async () => assert.fail(), undefined, 0, undefined, async () => 'revision');
  }

  it('refuses null read failures with recovery guidance', async () => {
    await assert.rejects(start(null), error => error instanceof Error && error.message === refusal('asyncQuickUnverified'));
    assert.equal(submissions, 0);
  });

  for (const remaining of [250, 1000]) {
    it('schedules validation backoff with ' + remaining + ' ms left', async () => {
      await withClock(async clock => {
        const dnsFailure = new Error('EAI_AGAIN');
        const attempt = start(() => {
          clock.now = 120000 - remaining;
          throw dnsFailure;
        }, valid);
        if (remaining === 250) await assert.rejects(attempt, { message: refusal('asyncQuickUnverified') });
        else await attempt;
        assert.deepEqual(clock.delays, remaining === 250 ? [] : [250]);
        assert.equal(submissions, remaining === 250 ? 0 : 1);
      });
    });
  }

  it('retries rejected reads and submits exactly once', async () => {
    await start(new Error('EAI_AGAIN'), Object.assign(new Error(), { statusCode: 503 }), valid);
    assert.equal(reads, 3);
    assert.equal(submissions, 1);
  });

  it('retries only validation reads for a nested DNS failure', async () => {
    const cause = Object.assign(new Error('DNS failure'), { code: 'EAI_AGAIN' });
    await assert.rejects(start(Object.assign(new TypeError('fetch failed'), { cause })),
      { message: refusal('asyncQuickUnverified') });
    assert.equal(reads, 3);
    assert.equal(submissions, 0);
  });

  it('stops after one ambiguous timeout without allowing fallback', async () => {
    await assert.rejects(start(Object.assign(new Error(), { code: 'ETIMEDOUT' })), error => !(error instanceof QuickDeployIneligible));
    assert.equal(reads, 1);
    assert.equal(submissions, 0);
  });

  for (const entry of [
    new Error('INVALID_CROSS_REFERENCE_KEY'),
    new Error('INVALID_SESSION_ID'),
    ['a mismatched validation ID', { ...valid, id: deployment }],
    ['a non-check-only deployment', { ...valid, checkOnly: false }],
    ['an incomplete validation', { ...valid, done: false }],
  ] as const) {
    const [label, response] = entry instanceof Error ? [entry.message, entry] : entry;
    it('refuses without retry or fallback for ' + label, async () => {
      await assert.rejects(start(response), error => error instanceof Error && !(error instanceof QuickDeployIneligible) &&
        error.message === refusal('asyncQuickUnverified'));
      assert.equal(reads, 1);
      assert.equal(submissions, 0);
    });
  }

  for (const [change, reason] of [
    [{ completedDate: '2026-02-30T12:00:00Z' }, 'asyncQuickInvalid'],
    [{ completedDate: new Date(Date.now() + 86400000).toISOString() }, 'asyncQuickFuture'],
    [{ completedDate: '2000-01-01T00:00:00Z' }, 'asyncQuickExpired'],
    [{ status: 'Failed', success: false }, 'asyncQuickFailed'],
    [{ status: 'Canceled', success: false }, 'asyncQuickCanceled'],
  ] as const) {
    it('explains ineligibility and how to rerun for ' + reason, async () => {
      await assert.rejects(start({ ...valid, ...change }), error => error instanceof QuickDeployIneligible &&
        error.message === refusal(reason));
      assert.equal(reads, 1);
      assert.equal(submissions, 0);
    });
  }
});
