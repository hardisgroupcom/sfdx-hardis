import { commandSignal } from '../../../src/common/utils/asyncCommand.js';
import { quickValidationError, runSmartCheck } from '../../../src/common/utils/asyncSmartDeploy.js';
import { runDeployJson } from '../../../src/common/utils/asyncDeploy.js';
import { UncertainReceipt } from '../../../src/common/utils/uncertainReceipt.js';
import assert from 'node:assert/strict';
import { deployReadPause, readDeployStatus } from '../../../src/common/utils/asyncDeployPoll.js';
import { withClock } from './deploymentClock.js';

describe('deployment read boundaries', () => {
  it('gives invalid identity precedence over an explicit refusal', () => {
    for (const code of ['INVALID_SESSION_ID', 'INVALID_CROSS_REFERENCE_KEY']) {
      assert.equal(deployReadPause({ statusCode: 503, errorCode: code }, 10), undefined);
    }
    assert.equal(deployReadPause({ statusCode: 503 }, 10), 10);
    assert.equal(deployReadPause({ statusCode: 500, code: 'EAI_AGAIN' }, 10), undefined);
  });

  it('rejects success drift even if the status text has not changed', async () => {
    const snapshot = { id: 'job', checkOnly: true, done: true, status: 'Failed' };
    const org = { getConnection: () => ({ metadata: {
      checkDeployStatus: async (_id: string, detailed: boolean) => ({ ...snapshot, success: detailed }),
    } }) } as any;
    await assert.rejects(readDeployStatus(org, 'job', performance.now() + 5000, 10));
  });

  it('neither starts nor accepts a read at the exact deadline', async () => {
    await withClock(async clock => {
      let reads = 0;
      const org = { getConnection: () => ({ metadata: { checkDeployStatus: async () => {
        reads++;
        clock.now = 50;
        return { id: 'job', checkOnly: true, done: true, status: 'Succeeded', success: true };
      } } }) } as any;
      assert.equal(await readDeployStatus(org, 'job', 50, 0), undefined);
      assert.equal(await readDeployStatus(org, 'job', 50, 0), undefined);
      assert.equal(reads, 1);
    });
  });
});

describe('uncertain submission classification', () => {
  it('preserves the receipt exception only for a submission', async () => {
    const result = { status: 0, result: { id: '0Af' + '0'.repeat(15), status: 'Queued' } };
    const execute = async () => ({ status: 1, stderr: '', stdout: JSON.stringify(result) });
    for (const command of ['start', 'validate']) {
      await assert.rejects(runDeployJson([command], [], execute), UncertainReceipt);
    }
    await assert.rejects(runDeployJson(['report'], [], execute),
      error => error instanceof Error && !(error instanceof UncertainReceipt));
  });
});

describe('Smart validation retries', () => {
  it('requires both cancellation and failure before classifying cancellation', () => {
    assert.equal(quickValidationError({ done: true, success: true, status: 'Canceled' }), 'asyncQuickUnverified');
    assert.equal(quickValidationError({ done: true, success: false, status: 'Canceled' }), 'asyncQuickCanceled');
  });

  for (const boundary of [false, true]) {
    it(boundary ? 'refuses a retry at the deadline' : 'backs off only between three refused reads', async () => {
      await withClock(async clock => {
        let reads = 0;
        const org = {
          getUsername: () => 'fixture',
          getOrgId: () => 'org',
          getConnection: () => ({ metadata: { checkDeployStatus: async () => {
            reads++;
            if (boundary) clock.now = 120000 - 250;
            throw Object.assign(new Error(), { statusCode: 503 });
          } } }),
        } as any;
        const job = { start: async (_options: unknown, prepare: () => Promise<void>) => {
          await prepare();
          assert.fail('must refuse before submission');
        } } as any;
        await assert.rejects(runSmartCheck(org, {}, async plan => {
          plan.quickValidation = '0Af' + '0'.repeat(15);
          plan.context = { real: true, testlevel: 'RunLocalTests' } as any;
        }, async () => {}, job));
        assert.equal(reads, boundary ? 1 : 3);
        assert.deepEqual(clock.delays, boundary ? [] : [250, 500]);
      });
    });
  }
});

describe('foreground read cancellation and backoff', () => {
  for (const before of [true, false]) {
    it('honours cancellation ' + (before ? 'before dispatch' : 'during the read'), async () => {
      const controller = new AbortController();
      const reason = new Error('cancelled');
      let reads = 0;
      const org = { getConnection: () => ({ metadata: { checkDeployStatus: async () => {
        reads++;
        controller.abort(reason);
        return { id: 'job', checkOnly: true, done: true, status: 'Succeeded', success: true };
      } } }) } as any;
      if (before) controller.abort(reason);
      await assert.rejects(commandSignal.run(controller.signal,
        () => readDeployStatus(org, 'job', performance.now() + 5000, 0)), error => error === reason);
      assert.equal(reads, before ? 0 : 1);
    });
  }

  it('allows exactly two minutes of backoff when the deadline permits it', async () => {
    await withClock(async clock => {
      let reads = 0;
      const org = { getConnection: () => ({ metadata: { checkDeployStatus: async () => {
        if (++reads === 1) throw Object.assign(new Error(), { statusCode: 429 });
        return { id: 'job', checkOnly: true, done: false, status: 'InProgress', success: false };
      } } }) } as any;
      await readDeployStatus(org, 'job', 150000, 120000);
      assert.deepEqual(clock.delays, [120000]);
      assert.equal(reads, 2);
    });
  });
});
