import assert from 'node:assert/strict';
import type { Connection } from '@salesforce/core';
import { checkWaitForOnce, waitForActionConditions, type WaitForProgress } from '../../../src/common/utils/waitForUtils.js';

const condition = { soql: 'SELECT Id FROM Account', until: 'has-rows' as const, pollIntervalSeconds: 5 };
const connection = (query: () => Promise<unknown>) => ({ query }) as unknown as Connection;
const answer = (totalSize: number) => ({ done: true, totalSize, records: [] });

describe('readiness polling contracts', () => {
  const realNow = Date.now;
  const realLog = console.log;
  let now: number;
  let logs: string[];
  beforeEach(() => {
    now = 600000;
    logs = [];
    Date.now = () => now;
    console.log = (...args) => { logs.push(args.join(' ')); };
  });
  afterEach(() => {
    Date.now = realNow;
    console.log = realLog;
  });

  it('queries exactly when the saved poll becomes due', async () => {
    const progress = { startedAt: now - 5000, nextPollAt: now };
    let calls = 0;
    const result = await checkWaitForOnce(condition, connection(async () => answer(++calls)), progress);
    assert.equal(calls, 1);
    assert.equal(result?.met, true);
  });

  it('clears consecutive failures on a successful pending query and emits the five-minute heartbeat', async () => {
    const progress: WaitForProgress = { startedAt: now - 300000, lastLogAt: now - 300000, lastCount: 0, pollFailures: 2 };
    const result = await checkWaitForOnce(condition, connection(async () => answer(0)), progress);
    assert.equal(result, null);
    assert.equal(progress.pollFailures, 0);
    assert.equal(progress.lastLogAt, now);
    assert.equal(progress.nextPollAt, now + 5000);
  });

  it('reports the transient failure in the readiness retry warning', async () => {
    const conn = connection(async () => { throw new Error('temporary outage'); });
    assert.equal(await checkWaitForOnce(condition, conn, { startedAt: now }), null);
    assert.ok(logs.some(line => line.includes('[OrgInit]') && line.includes('temporary outage')));
  });

  it('preserves the single-line query diagnostic without stringifying the error object', async () => {
    const conn = connection(async () => { throw { errorCode: 'INVALID_FIELD', message: 'missing\n  column' }; });
    const result = await checkWaitForOnce(condition, conn, { startedAt: now });
    assert.equal(result?.met, false);
    assert.match(result!.message, /missing column/);
  });

  for (const tick of [0, 5000]) {
    it(tick ? 'skips the pause when the interval has already elapsed' : 'pauses once before the second query', async () => {
      const pauses: number[] = [];
      let queries = 0;
      const conn = connection(async () => answer(queries++));
      // Bound even a loop that stops yielding to timers. Check the observed calls independently.
      const exhausted = new Error('virtual clock exhausted');
      let reads = 0;
      Date.now = () => {
        if (++reads > 100) throw exhausted;
        now += tick;
        return now;
      };
      const result = await waitForActionConditions(
        { waitFor: [condition] } as any,
        { statusCode: 'success' } as any,
        conn,
        async ms => { pauses.push(ms); now += ms; }
      ).catch(error => {
        if (error !== exhausted) throw error;
        return undefined;
      });
      assert.deepEqual(pauses, tick ? [] : [5000]);
      assert.equal(queries, 2);
      assert.equal(result?.statusCode, 'success');
    });
  }
});
