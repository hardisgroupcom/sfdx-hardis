import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { recentValidation, runSmartCheck } from '../../../src/common/utils/asyncSmartDeploy.js';
import { foregroundQuickDeploy } from '../../../src/common/utils/deployUtils.js';

describe('Foreground Quick Deploy eligibility', () => {
  const validation = '0Af000000000001AAA';
  const id = '0Af000000000002AAA';
  const valid = { id: validation, done: true, checkOnly: true, status: 'Succeeded', success: true,
    completedDate: new Date().toISOString(),
    details: { componentSuccesses: [], componentFailures: [] }, numberComponentErrors: 0, numberTestErrors: 0 };
  const deployed = { ...valid, id, checkOnly: false, details: {} };
  let root: string;
  let submissions: number;
  let reads: [string, boolean][];

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'quick-validation-'));
    submissions = 0;
    reads = [];
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function setup(response: unknown, submission: unknown, report: unknown) {
    const metadata = {
      checkDeployStatus: async (requested: string, includeDetails: boolean) => {
        reads.push([requested, includeDetails]);
        const value = requested === validation ? response : typeof report === 'function' ? report() : report;
        if (value instanceof Error) throw value;
        return value;
      },
      deployRecentValidation: async (request: { id: string }) => {
        assert.equal(request.id, validation);
        submissions++;
        if (submission instanceof Error) throw submission;
        return submission;
      },
    };
    const org: any = { getUsername: () => 'target', getOrgId: () => '00D000000000001', getConnection: () => ({ metadata }) };
    const context = {
      real: true, label: 'package', started: Date.now(), delta: false, testlevel: 'NoTestRun', testClasses: '',
    };
    const job = new AsyncJob<any>(org.getOrgId(), 'smart', value => value === id, root);
    return { org, context, job };
  }

  describe('direct diagnostics', () => {
    const original = console.error;
    const previous = process.env.SFDX_DEPLOY_DEV_DEBUG;
    let lines: unknown[][];
    beforeEach(() => {
      delete process.env.SFDX_DEPLOY_DEV_DEBUG;
      lines = [];
      console.error = (...args) => { lines.push(args); };
    });
    afterEach(() => {
      console.error = original;
      if (previous === undefined) delete process.env.SFDX_DEPLOY_DEV_DEBUG;
      else process.env.SFDX_DEPLOY_DEV_DEBUG = previous;
    });

    for (const [env, verbose, diagnostics] of [
      [undefined, false, false],
      ['false', false, false],
      ['true', false, true],
      [undefined, true, true],
      ['false', true, true],
    ] as const) {
      it(`preserves JSON and submits once with dev-debug=${env} and verbose=${verbose}`, async () => {
        if (env !== undefined) process.env.SFDX_DEPLOY_DEV_DEBUG = env;
        const report = { ...deployed, details: { message: 'private payload' } };
        const { org, context, job } = setup(valid, id, report);
        const write = process.stdout.write;
        let stdout = '';
        try {
          process.stdout.write = (chunk) => { stdout += String(chunk); return true; };
          const result = await foregroundQuickDeploy(org, validation, context, job, verbose);
          assert.deepEqual(JSON.parse(JSON.stringify(result)), { status: 0, result: report, errorMessage: 'Succeeded' });
        } finally {
          process.stdout.write = write;
        }
        assert.equal(stdout, '');
        assert.equal(submissions, 1);
        assert.deepEqual(lines, !diagnostics ? [] : [
          ['[Quick Deploy] Checking validation via Metadata API'],
          ['[Quick Deploy] Deployment succeeded'],
        ]);
      });
    }

    it('distinguishes an ineligible validation without submitting', async () => {
      process.env.SFDX_DEPLOY_DEV_DEBUG = 'true';
      assert.equal((await invoke({ ...valid, status: 'Failed', success: false })).status, 1);
      assert.equal(submissions, 0);
      assert.deepEqual(lines, [
        ['[Quick Deploy] Checking validation via Metadata API'],
        ['[Quick Deploy] Validation ineligible before submission'],
      ]);
    });

    it('does not print submission errors or retry', async () => {
      process.env.SFDX_DEPLOY_DEV_DEBUG = 'true';
      await assert.rejects(invoke(valid, new Error('private token')));
      assert.equal(submissions, 1);
      assert.deepEqual(lines, [
        ['[Quick Deploy] Checking validation via Metadata API'],
        ['[Quick Deploy] Could not confirm deployment success'],
      ]);
    });
  });

  function invokeAsync(response: unknown, submission: unknown = id) {
    const { org, context, job } = setup(response, submission, deployed);
    return runSmartCheck(org, { async: true }, async plan => {
      plan.quickValidation = validation;
      plan.context = context;
    }, async () => assert.fail(), job, async () => {
      submissions++;
      return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
    }, undefined, 0, undefined, async () => 'revision');
  }

  function invoke(response: unknown, submission: unknown = id, report: unknown = deployed) {
    const { org, context, job } = setup(response, submission, report);
    return foregroundQuickDeploy(org, validation, context, job);
  }

  it('rejects an impossible month without throwing during calendar validation', () => {
    assert.doesNotThrow(() => assert.equal(recentValidation('2026-13-01T00:00:00Z', Date.now()), false));
  });

  it('rejects a coercible non-string validation before any status read', async () => {
    const { org, context, job } = setup(valid, id, deployed);
    await assert.rejects(foregroundQuickDeploy(org, [validation] as unknown as string, context, job));
    assert.deepEqual(reads, []);
    assert.equal(submissions, 0);
  });

  it('refuses a Quick Deploy plan missing its validation even when metadata arguments exist', async () => {
    const { org, context, job } = setup(valid, id, deployed);
    await assert.rejects(runSmartCheck(org, { async: true }, async plan => {
      plan.args = ['start'];
      plan.context = { ...context, quick: true };
    }, async () => assert.fail(), job, async () => {
      submissions++;
      return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
    }, undefined, 0, undefined, async () => 'revision'));
    assert.equal(submissions, 0);
    assert.deepEqual(reads, []);
  });

  const day = 86400000;
  it('uses an exact ten-day window across time zones without subtracting a safety day', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    assert.equal(recentValidation('2026-12-08T13:00:00.001+01:00', now), true);
    assert.equal(recentValidation('2026-12-08T07:00:00-0500', now), false);
    assert.equal(recentValidation('2026-12-08T11:59:59.999Z', now), false);
    assert.equal(recentValidation('2026-12-18T12:00:00Z', now), true);
    assert.equal(recentValidation('2026-12-18T12:00:00.001Z', now), false);
    assert.equal(recentValidation('2026-02-30T12:00:00Z', Date.parse('2026-03-03T12:00:00Z')), false);
  });
  for (const [completedDate, label] of [
    [undefined], [null], ['invalid'], ['2026-12-18T12:00:00'],
    [new Date(Date.now() + day).toISOString(), 'one day in the future'],
    [new Date(Date.now() - 11 * day).toISOString(), 'eleven days ago'],
  ] as const) {
    it('refuses unsafe completion time before dispatch and releases both reservations: ' + (label ?? completedDate), async () => {
      const check = { ...valid, createdDate: valid.completedDate, completedDate };
      await assert.rejects(invokeAsync(check));
      assert.equal((await invoke(check)).status, 1);
      assert.equal(submissions, 0);
      assert.deepEqual((await invoke(valid)).result, deployed);
      assert.equal(submissions, 1);
    });
  }

  it('checks the selected validation before explicit async submission and never retries an uncertain job', async () => {
    for (const check of [{ ...valid, id }, { ...valid, done: false }, { ...valid, checkOnly: false },
      { ...valid, status: 'Failed', success: false }, { ...valid, status: 'Canceled', success: false }]) {
      await assert.rejects(invokeAsync(check));
    }
    assert.equal(submissions, 0);
    await assert.rejects(invokeAsync(valid, new Error('expired validation')));
    await assert.rejects(invokeAsync(valid));
    assert.equal(submissions, 1);
  });

  for (const status of ['Failed', 'Canceled']) {
    it('allows a full deploy before dispatch for a ' + status + ' validation and releases the slot', async () => {
      await assert.doesNotReject(async () => {
        const result = await invoke({ ...valid, status, success: false });
        assert.equal(result.status, 1);
      });
      assert.equal(submissions, 0);
      assert.deepEqual(reads, [[validation, true]]);
      assert.deepEqual((await invoke(valid)).result, deployed);
      assert.equal(submissions, 1);
      assert.deepEqual(reads, [[validation, true], [validation, true], [id, false], [id, true]]);
    });
  }

  it('stops on ambiguous, unrelated or duplicate validation responses', async () => {
    const failed = { ...valid, status: 'Failed', success: false };
    for (const response of [null, [failed, failed], { result: failed }, { ...failed, checkOnly: false },
      { ...failed, id }, { ...failed, done: false }, { ...failed, success: 'false' }, { ...failed, success: true },
      { ...failed, status: 'InProgress' }, new Error('expired validation'), new Error('ETIMEDOUT')]) {
      await assert.rejects(invoke(response));
      assert.equal(submissions, 0);
    }
  });

  for (const submission of [new Error('expired validation'), new Error('ETIMEDOUT'), { id }, [id, id]]) {
    it('keeps an uncertain submission reserved after ' + String(submission), async () => {
      await assert.rejects(invoke(valid, submission));
      await assert.rejects(invoke(valid));
      assert.equal(submissions, 1);
      assert.deepEqual(reads, [[validation, true]]);
    });
  }

  it('blocks duplicates and waits for the accepted job before returning success', async () => {
    let polling!: () => void;
    let complete!: (value: typeof deployed) => void;
    const started = new Promise<void>(resolve => { polling = resolve; });
    const pending = new Promise<typeof deployed>(resolve => { complete = resolve; });
    let finished = false;
    const first = invoke(valid, id, () => {
      polling();
      return pending;
    }).finally(() => { finished = true; });
    await Promise.race([started, first]);
    try {
      await assert.rejects(invoke(valid));
      assert.equal(finished, false);
      assert.equal(submissions, 1);
      assert.deepEqual(reads, [[validation, true], [id, false]]);
    } finally {
      complete(deployed);
    }
    assert.deepEqual((await first).result, deployed);
    assert.equal(submissions, 1);
    assert.deepEqual(reads, [[validation, true], [id, false], [id, true]]);
  });

  it('never falls back or reports success after an accepted job fails', async () => {
    await assert.rejects(invoke(valid, id, { ...deployed, status: 'Failed', success: false }));
    assert.equal(submissions, 1);
    assert.deepEqual(reads, [[validation, true], [id, false], [id, true]]);
  });

  it('keeps an accepted job reserved when polling fails', async () => {
    await assert.rejects(invoke(valid, id, new Error('read failed')));
    await assert.rejects(invoke(valid));
    assert.equal(submissions, 1);
    assert.deepEqual(reads, [[validation, true], [id, false]]);
  });
});
