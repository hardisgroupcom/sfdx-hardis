import { withClock } from './deploymentClock.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { readDeployStatus } from '../../../src/common/utils/asyncDeployPoll.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck } from '../../../src/common/utils/asyncSmartDeploy.js';

describe('foreground deployment status recovery', () => {
  const id = '0Af000000000001AAA';

  for (const code of ['ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'EPIPE', 'UND_ERR_SOCKET',
    'UND_ERR_BODY_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'sf:SERVER_UNAVAILABLE']) {
    it('does not duplicate an ambiguous read after ' + code, async () => {
      const failure = Object.assign(new Error('fetch failed'), { cause: { code } });
      errors = [failure];
      await assert.rejects(readDeployStatus(org, id, performance.now() + 5000, 1), error => error === failure);
      assert.deepEqual(calls, ['summary']);
    });
  }

  for (const statusCode of [408, 502, 504]) {
    it('stops on ambiguous HTTP ' + statusCode, async () => {
      const failure = Object.assign(new Error(), { statusCode });
      errors = [failure];
      await assert.rejects(readDeployStatus(org, id, performance.now() + 5000, 1), failure);
      assert.deepEqual(calls, ['summary']);
    });
  }

  for (const [seconds, deadline, wait] of [['3', 5000, 3001], ['3', 2000, 0], ['0', 100, 20],
    ['invalid', 100, 20], ['3000000', 4e9, 0]] as const) {
    it('honours Retry-After ' + seconds + ' within ' + deadline, async () => {
      await withClock(async clock => {
        errors = [Object.assign(new Error(), { statusCode: 429, headers: { 'Retry-After': seconds } })];
        const result = await readDeployStatus(org, id, deadline, 20);
        assert.deepEqual(clock.delays, wait ? [wait] : []);
        assert.deepEqual(calls, wait ? ['summary', 'summary', 'details'] : ['summary']);
        assert.equal(result, wait ? final : undefined);
      });
    });
  }

  it('retries nested connection establishment failures', async () => {
    errors = [Object.assign(new Error(), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } })];
    assert.equal(await readDeployStatus(org, id, performance.now() + 1000, 1), final);
    assert.deepEqual(calls, ['summary', 'summary', 'details']);
  });
  const dnsFailure = Object.assign(new Error('DNS failure'), { code: 'EAI_AGAIN' });
  let root: string;
  let previous: typeof process.exitCode;
  let calls: string[];
  let errors: Error[];
  let pending: number;
  let summary: Record<string, unknown>;
  let final: Record<string, unknown>;
  const details = { componentFailures: [{ problem: 'Missing field' }] };
  const org: any = {
    getOrgId: () => '00D000000000001',
    getUsername: () => 'target',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested, includeDetails) => {
      assert.equal(requested, id);
      calls.push(includeDetails ? 'details' : 'summary');
      if (errors.length) throw errors.shift();
      if (pending-- > 0) return { id, checkOnly: true, done: false, success: false, status: 'InProgress' };
      return includeDetails ? final : summary;
    } } }),
  };
  const job = () => new AsyncJob<any>('org', 'poll', value => value === id, root);
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'deploy-poll-'));
    previous = process.exitCode;
    calls = [];
    errors = [dnsFailure];
    pending = 0;
    summary = { id, checkOnly: true, done: true, success: false, status: 'Failed' };
    final = { ...summary, details };
  });
  afterEach(() => {
    process.exitCode = previous;
    rmSync(root, { recursive: true, force: true });
  });

  const smart = (flags: Record<string, boolean> = { check: true }) => runSmartCheck(org, flags, async plan => {
    plan.args = ['start'];
    plan.context = { testClasses: '', testlevel: 'RunLocalTests', label: 'check', delta: false, started: 1 };
  }, async report => {
    assert.deepEqual(report.details, details);
    calls.push('complete');
  }, job(), async () => {
    calls.push('submit');
    return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
  }, undefined, 1);

  it('propagates a null rejection unchanged', async () => {
    const target: any = { getConnection: () => ({ metadata: { checkDeployStatus: async () => { throw null; } } }) };
    await assert.rejects(readDeployStatus(target, id, performance.now() + 5000, 10), reason => reason === null);
  });

  for (const remaining of [0, 10, 20]) {
    it('schedules polling backoff with ' + remaining + ' ms left', async () => {
      await withClock(async clock => {
        let reads = 0;
        const target: any = { getConnection: () => ({ metadata: { checkDeployStatus: async () => {
          if (++reads > 1) return { ...summary, done: false, status: 'InProgress' };
          clock.now = 100 - remaining;
          throw dnsFailure;
        } } }) };
        const response = await readDeployStatus(target, id, 100, 10);
        assert.deepEqual(clock.delays, remaining > 10 ? [10] : []);
        assert.equal(reads, remaining > 10 ? 2 : 1);
        assert.equal(response?.status, remaining > 10 ? 'InProgress' : undefined);
      });
    });
  }

  it('does not restart the wait when the next retry falls outside the deadline', async () => {
    assert.equal(await readDeployStatus(org, id, performance.now() + 30, 5000, true), undefined);
    assert.deepEqual(calls, ['summary']);
  });

  it('keeps Smart terminal details and runs completion once', async () => {
    pending = 2;
    assert.equal((await smart()).deployStatus, 'Failed');
    assert.deepEqual(calls, ['submit', 'summary', 'summary', 'summary', 'summary', 'details', 'complete']);
  });

  it('bounds polling retries for a nested DNS failure', async () => {
    const cause = Object.assign(new Error('DNS failure'), { code: 'EAI_AGAIN' });
    const failure = Object.assign(new TypeError('fetch failed'), { cause });
    errors = [failure, failure, failure];
    await assert.rejects(readDeployStatus(org, id, performance.now() + 5000, 1), error => error === failure);
    assert.deepEqual(calls, ['summary', 'summary', 'summary']);
  });

  it('bounds transient failures and resumes with a single detailed read', async () => {
    errors = [dnsFailure, dnsFailure, dnsFailure];
    await assert.rejects(smart(), dnsFailure);
    assert.equal((await smart({ resume: true })).deployStatus, 'Failed');
    assert.deepEqual(calls, ['submit', 'summary', 'summary', 'summary', 'details', 'complete']);
  });

  it('checks identity before requesting details', async () => {
    errors = [];
    summary.id = 'other';
    await assert.rejects(smart());
    assert.deepEqual(calls, ['submit', 'summary']);
  });

  it('retries only the detailed read after a transient failure', async () => {
    const target: any = { getConnection: () => ({ metadata: { checkDeployStatus: async (requested, full) => {
      assert.equal(requested, id);
      calls.push(full ? 'details' : 'summary');
      if (!full) return summary;
      if (errors.length) throw errors.shift();
      return final;
    } } }) };
    assert.equal(await readDeployStatus(target, id, performance.now() + 1000, 1, true), final);
    assert.deepEqual(calls, ['summary', 'details', 'details']);
  });

  for (const mismatch of [{ id: 'other' }, { checkOnly: false }, { done: false }, { status: 'Succeeded', success: true }]) {
    it('rejects inconsistent terminal details ' + JSON.stringify(mismatch), async () => {
      errors = [];
      Object.assign(final, mismatch);
      await assert.rejects(smart());
      assert.deepEqual(calls, ['submit', 'summary', 'details']);
    });
  }

  it('never completes from a summary when the detail read times out', async () => {
    const slow: any = { getConnection: () => ({ metadata: { checkDeployStatus: async (_, full) => {
      calls.push(full ? 'details' : 'summary');
      return full ? new Promise(() => {}) : summary;
    } } }) };
    assert.equal(await readDeployStatus(slow, id, performance.now() + 50, 1, true), undefined);
    assert.deepEqual(calls, ['summary', 'details']);
  });

  it('never retries a permanent error or an explicit resume', async () => {
    const denied = Object.assign(new Error('denied'), { code: 'INSUFFICIENT_ACCESS' });
    errors.unshift(denied);
    await assert.rejects(smart(), denied);
    await assert.rejects(smart({ resume: true }), dnsFailure);
    assert.deepEqual(calls, ['submit', 'summary', 'details']);
  });

  it('stops ordinary validation when jsforce surfaces an invalid session', async () => {
    const expired = Object.assign(new Error('expired'), { errorCode: 'INVALID_SESSION_ID' });
    errors = Array(5).fill(expired);
    await assert.rejects(runAsyncDeploy({} as any, 'validate', { 'target-org': org }, job(), async () => {
      calls.push('submit');
      return { id };
    }, {
      buildCheckDeployCommitSummary: async () => {}, emitDeploymentStartEvent: async () => {},
      executePrePostCommands: async () => {},
    } as any, undefined, undefined, 1), expired);
    assert.deepEqual(calls, ['submit', 'summary']);
  });
});
