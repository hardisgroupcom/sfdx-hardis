import { expect } from 'chai';
import { TestContext } from '@salesforce/core/testSetup';
import { ActionResult, ActionsProvider, PrePostCommand } from '../../../src/common/actionsProvider/actionsProvider.js';
import { validateActionParameters } from '../../../src/common/utils/actionUtils.js';
import {
  WAIT_FOR_MAX_POLL_FAILURES,
  WaitForProgress,
  checkWaitForOnce,
  waitForActionConditions,
  WaitForCondition,
  countQueryRows,
  isPermanentQueryError,
  isWaitForConditionMet,
  listWaitForDefinitionErrors,
  resolveWaitForOptions,
} from '../../../src/common/utils/waitForUtils.js';

const PSG_SOQL = "SELECT Id FROM PermissionSetGroup WHERE Status != 'Updated'";
const JOBS_SOQL = "SELECT Id FROM AsyncApexJob WHERE Status IN ('Queued','Preparing','Processing','Holding')";

// An action whose run returns a fixed result, as any action type would
class FixedResultAction extends ActionsProvider {
  public runs = 0;
  constructor(private readonly result: ActionResult) {
    super();
  }

  public getLabel(): string {
    return 'FixedResultAction';
  }

  public async checkParameters(): Promise<ActionResult | null> {
    return null;
  }

  public async run(): Promise<ActionResult> {
    this.runs++;
    return this.result;
  }
}

// The org answers each query of a SOQL with the next row count or error, then repeats the last one
function fakeConnection(answersBySoql: Record<string, Array<number | Error>>): any {
  const conn = {
    instanceUrl: 'https://example.my.salesforce.com',
    queries: [] as { soql: string; at: number; tooling: boolean }[],
    answer(soql: string, tooling: boolean) {
      const answers = answersBySoql[soql] || [0];
      const index = conn.queries.filter((query) => query.soql === soql).length;
      conn.queries.push({ soql, at: Date.now(), tooling });
      const answer = answers[Math.min(index, answers.length - 1)];
      if (answer instanceof Error) {
        throw answer;
      }
      return { done: true, totalSize: answer, records: new Array(answer).fill({}) };
    },
    query: async (soql: string) => conn.answer(soql, false),
    getApiVersion: () => '65.0',
    request: async (request: { url: string }) => {
      const soql = decodeURIComponent(request.url.split('?q=')[1]);
      const result = conn.answer(soql, true);
      return { records: result.records, done: true };
    },
  };
  return conn;
}

function action(waitFor: Partial<WaitForCondition>[] | undefined, extra: Partial<PrePostCommand> = {}): PrePostCommand {
  return { id: 'a', label: 'A', type: 'command', command: 'echo', context: 'all', waitFor: waitFor as WaitForCondition[], ...extra };
}

function apiError(errorCode: string, message = errorCode): Error {
  return Object.assign(new Error(message), { errorCode });
}

describe('waitForUtils', () => {
  describe('listWaitForDefinitionErrors', () => {
    it('accepts an action without waitFor, and conditions with a query and an until value', () => {
      expect(listWaitForDefinitionErrors(action(undefined))).to.deep.equal([]);
      expect(
        listWaitForDefinitionErrors(action([{ soql: PSG_SOQL, until: 'no-rows' }, { soql: JOBS_SOQL, until: 'has-rows', pollIntervalSeconds: 5, waitTimeoutMinutes: 1, useToolingApi: true }]))
      ).to.deep.equal([]);
    });

    it('requires a list', () => {
      expect(listWaitForDefinitionErrors(action({ soql: PSG_SOQL, until: 'no-rows' } as any))).to.have.lengthOf(1);
    });

    it('names the condition of each error', () => {
      const errors = listWaitForDefinitionErrors(action([{ soql: PSG_SOQL, until: 'no-rows' }, { until: 'empty' as any }]));
      expect(errors).to.have.lengthOf(2);
      expect(errors.every((error) => error.includes('2'))).to.equal(true);
    });

    it('rejects an interval under 5 seconds or not whole, a timeout under 1 minute or not whole, a useToolingApi not boolean', () => {
      for (const pollIntervalSeconds of [4, 0, 7.5, 'often']) {
        expect(listWaitForDefinitionErrors(action([{ soql: PSG_SOQL, until: 'no-rows', pollIntervalSeconds: pollIntervalSeconds as any }])), String(pollIntervalSeconds)).to.have.lengthOf(1);
      }
      for (const waitTimeoutMinutes of [0, -1, 0.5, 'soon']) {
        expect(listWaitForDefinitionErrors(action([{ soql: PSG_SOQL, until: 'no-rows', waitTimeoutMinutes: waitTimeoutMinutes as any }])), String(waitTimeoutMinutes)).to.have.lengthOf(1);
      }
      expect(listWaitForDefinitionErrors(action([{ soql: PSG_SOQL, until: 'no-rows', useToolingApi: 'yes' as any }]))).to.have.lengthOf(1);
    });

    it('is checked when any action is saved, and before any action runs', async () => {
      const invalid = action([{ soql: ' ', until: 'no-rows' }]);
      expect(await validateActionParameters(invalid, 'post-deploy')).to.have.lengthOf(1);
      const provider = new FixedResultAction({ statusCode: 'success' });
      const issue = await provider.checkValidityIssues(invalid);
      expect(issue?.statusCode).to.equal('failed');
    });
  });

  describe('resolveWaitForOptions, countQueryRows, isWaitForConditionMet, isPermanentQueryError', () => {
    it('polls every 15 seconds for 30 minutes with the data API by default', () => {
      expect(resolveWaitForOptions({ soql: ` ${PSG_SOQL} `, until: 'no-rows' })).to.deep.equal({
        soql: PSG_SOQL,
        until: 'no-rows',
        useToolingApi: false,
        pollIntervalSeconds: 15,
        waitTimeoutMinutes: 30,
      });
    });

    it('uses totalSize, so SELECT COUNT() queries count, else the records', () => {
      expect(countQueryRows({ totalSize: 3, records: [] })).to.equal(3);
      expect(countQueryRows({ records: [{}, {}] })).to.equal(2);
      expect(countQueryRows(null)).to.equal(0);
    });

    it('meets no-rows at 0 and has-rows from 1', () => {
      expect(isWaitForConditionMet('no-rows', 0)).to.equal(true);
      expect(isWaitForConditionMet('no-rows', 1)).to.equal(false);
      expect(isWaitForConditionMet('has-rows', 0)).to.equal(false);
      expect(isWaitForConditionMet('has-rows', 1)).to.equal(true);
    });

    it('stops on errors waiting cannot fix, and keeps polling on the others', () => {
      for (const code of ['INVALID_TYPE', 'INVALID_FIELD', 'MALFORMED_QUERY', 'INSUFFICIENT_ACCESS']) {
        expect(isPermanentQueryError(apiError(code)), code).to.equal(true);
      }
      expect(isPermanentQueryError(apiError('REQUEST_LIMIT_EXCEEDED'))).to.equal(false);
      expect(isPermanentQueryError(new Error('socket hang up'))).to.equal(false);
    });
  });

  describe('ActionsProvider.runWithWaitFor', () => {
    const $$ = new TestContext();
    let previousConn: any;
    let clock: any;
    let logs: string[];

    // A fake clock: the sleeps between two queries move the time forward, so a 30 minute wait runs in a few milliseconds
    async function runAction(provider: ActionsProvider, cmd: PrePostCommand, conn: any): Promise<ActionResult> {
      globalThis.jsForceConn = conn;
      let done = false;
      const promise = provider.runWithWaitFor(cmd).finally(() => {
        done = true;
      });
      while (!done) {
        await clock.tickAsync(1000);
      }
      return await promise;
    }

    function sleeps(conn: any, soql: string): number[] {
      const times = conn.queries.filter((query: any) => query.soql === soql).map((query: any) => query.at);
      return times.slice(1).map((time: number, index: number) => time - times[index]);
    }

    beforeEach(() => {
      previousConn = globalThis.jsForceConn;
      clock = $$.SANDBOX.useFakeTimers();
      logs = [];
      $$.SANDBOX.stub(console, 'log').callsFake((text: string) => {
        if (String(text).includes('[DeploymentActions]') || String(text).includes('[OrgInit]')) {
          logs.push(String(text));
        }
      });
    });

    afterEach(() => {
      globalThis.jsForceConn = previousConn;
      $$.restore();
    });

    it('skips the pause when the next poll is already due', async () => {
      const conn = fakeConnection({ [PSG_SOQL]: [1, 0] });
      const cmd = action([{ soql: PSG_SOQL, until: 'no-rows', pollIntervalSeconds: 5 }]);
      const pauses: number[] = [];
      // Simulate one poll interval elapsing between scheduling and checking the delay.
      let now = 0;
      $$.SANDBOX.stub(Date, 'now').callsFake(() => (now += 5000));
      const result = await waitForActionConditions(cmd, { statusCode: 'success', output: '' }, conn, async ms => {
        pauses.push(ms);
      });
      expect(result.statusCode).to.equal('success');
      expect(conn.queries).to.have.lengthOf(2);
      expect(pauses).to.deep.equal([]);
    });

    it('resets consecutive failures after a successful query even while still waiting', async () => {
      const progress: WaitForProgress = { startedAt: Date.now(), pollFailures: 2 };
      const conn = fakeConnection({ [PSG_SOQL]: [1] });
      expect(await checkWaitForOnce({ soql: PSG_SOQL, until: 'no-rows' }, conn, progress)).to.equal(null);
      expect(progress.pollFailures).to.equal(0);
    });

    it('logs an unchanged count exactly five minutes after the previous progress update', async () => {
      const condition: WaitForCondition = { soql: PSG_SOQL, until: 'no-rows' };
      const conn = fakeConnection({ [PSG_SOQL]: [1] });
      clock.tick(1000);
      const progress: WaitForProgress = { startedAt: Date.now() };
      await checkWaitForOnce(condition, conn, progress);
      expect(progress.lastLogAt).to.equal(Date.now());
      logs.length = 0;
      clock.tick(285000);
      await checkWaitForOnce(condition, conn, progress);
      expect(logs).to.be.empty;
      clock.tick(15000);
      await checkWaitForOnce(condition, conn, progress);
      expect(logs).to.have.lengthOf(1);
      expect(progress.lastLogAt).to.equal(Date.now());
    });

    it('warns with the transient query message alone on a retry', async () => {
      const conn = fakeConnection({ [PSG_SOQL]: [new Error('temporary interruption')] });
      const progress: WaitForProgress = { startedAt: Date.now() };
      expect(await checkWaitForOnce({ soql: PSG_SOQL, until: 'no-rows' }, conn, progress)).to.equal(null);
      const warnings = logs.filter(line => line.includes('temporary interruption'));
      expect(warnings).to.have.lengthOf(1);
      expect(warnings[0]).not.to.include('Error: temporary interruption');
    });

    it('returns the action result as is when the action has no waitFor', async () => {
      const conn = fakeConnection({});
      const result = await runAction(new FixedResultAction({ statusCode: 'success', output: 'done' }), action(undefined), conn);
      expect(result).to.deep.equal({ statusCode: 'success', output: 'done' });
      expect(conn.queries).to.have.lengthOf(0);
    });

    it('succeeds at the first check without sleeping when the condition is already met', async () => {
      const conn = fakeConnection({ [PSG_SOQL]: [0] });
      const result = await runAction(new FixedResultAction({ statusCode: 'success', output: 'deployed' }), action([{ soql: PSG_SOQL, until: 'no-rows' }]), conn);
      expect(result.statusCode).to.equal('success');
      expect(result.output).to.contain('deployed');
      expect(conn.queries).to.have.lengthOf(1);
    });

    it('polls at the interval until the condition is met, and logs only when the count moves', async () => {
      const conn = fakeConnection({ [PSG_SOQL]: [2, 2, 1, 0] });
      const result = await runAction(new FixedResultAction({ statusCode: 'success' }), action([{ soql: PSG_SOQL, until: 'no-rows' }]), conn);
      expect(result.statusCode).to.equal('success');
      expect(sleeps(conn, PSG_SOQL)).to.deep.equal([15000, 15000, 15000]);
      expect(result.output).to.contain('45');
      // start, 2 rows, 1 row, success
      expect(logs).to.have.lengthOf(4);
    });

    it('waits for the conditions in order, each one after the previous is met', async () => {
      const conn = fakeConnection({ [PSG_SOQL]: [1, 0], [JOBS_SOQL]: [0, 2] });
      const result = await runAction(
        new FixedResultAction({ statusCode: 'success' }),
        action([
          { soql: PSG_SOQL, until: 'no-rows', pollIntervalSeconds: 5 },
          { soql: JOBS_SOQL, until: 'has-rows', useToolingApi: true, pollIntervalSeconds: 10 },
        ]),
        conn
      );
      expect(result.statusCode).to.equal('success');
      expect(conn.queries.map((query: any) => [query.soql, query.tooling])).to.deep.equal([
        [PSG_SOQL, false],
        [PSG_SOQL, false],
        [JOBS_SOQL, true],
        [JOBS_SOQL, true],
      ]);
      expect(sleeps(conn, JOBS_SOQL)).to.deep.equal([10000]);
    });

    it('fails the action at the timeout with the last row count, without sleeping past the deadline, and skips the next conditions', async () => {
      const conn = fakeConnection({ [PSG_SOQL]: [4] });
      const result = await runAction(
        new FixedResultAction({ statusCode: 'success', output: 'deployed' }),
        action([
          { soql: PSG_SOQL, until: 'no-rows', waitTimeoutMinutes: 1 },
          { soql: JOBS_SOQL, until: 'no-rows' },
        ]),
        conn
      );
      expect(result.statusCode).to.equal('failed');
      // The reason on the first line, the action output after it
      expect(result.output?.split('\n')[0]).to.contain(PSG_SOQL);
      expect(result.output?.split('\n')[1]).to.equal('deployed');
      expect(result.output).to.contain('4');
      expect(result.output).to.contain(PSG_SOQL);
      // checks at 0, 15, 30, 45 and 60 s: the next one would be after the deadline
      expect(conn.queries).to.have.lengthOf(5);
      expect(sleeps(conn, PSG_SOQL).reduce((total, ms) => total + ms, 0)).to.equal(60000);
    });

    it('fails at once on a query error waiting cannot fix, on one line', async () => {
      const conn = fakeConnection({
        [PSG_SOQL]: [apiError('INVALID_TYPE', "\nSELECT Id FROM NotAnObject\n               ^\nERROR at Row:1:Column:16\nsObject type 'NotAnObject' is not supported.")],
      });
      const result = await runAction(new FixedResultAction({ statusCode: 'success' }), action([{ soql: PSG_SOQL, until: 'no-rows' }]), conn);
      expect(result.statusCode).to.equal('failed');
      expect(result.output).to.not.contain('\n');
      expect(result.output).to.contain("ERROR at Row:1:Column:16 sObject type 'NotAnObject' is not supported.");
      expect(conn.queries).to.have.lengthOf(1);
    });

    it('tolerates transient query errors in a row below the limit, and fails at the limit', async () => {
      const tolerated = fakeConnection({ [PSG_SOQL]: [new Error('socket hang up'), new Error('socket hang up'), 0] });
      expect((await runAction(new FixedResultAction({ statusCode: 'success' }), action([{ soql: PSG_SOQL, until: 'no-rows' }]), tolerated)).statusCode).to.equal('success');
      const failing = fakeConnection({ [PSG_SOQL]: [new Error('socket hang up')] });
      expect((await runAction(new FixedResultAction({ statusCode: 'success' }), action([{ soql: PSG_SOQL, until: 'no-rows' }]), failing)).statusCode).to.equal('failed');
      expect(failing.queries).to.have.lengthOf(WAIT_FOR_MAX_POLL_FAILURES);
    });

    it('does not wait after an action that failed, was skipped, waits for a human or only read the org', async () => {
      const results: ActionResult[] = [
        { statusCode: 'failed', output: 'boom' },
        { statusCode: 'skipped', skippedReason: 'already run' },
        { statusCode: 'manual' },
        { statusCode: 'success', dryRun: true },
      ];
      for (const actionResult of results) {
        const conn = fakeConnection({ [PSG_SOQL]: [3] });
        // eslint-disable-next-line no-await-in-loop
        const result = await runAction(new FixedResultAction(actionResult), action([{ soql: PSG_SOQL, until: 'no-rows' }]), conn);
        expect(result, actionResult.statusCode).to.deep.equal(actionResult);
        expect(conn.queries, actionResult.statusCode).to.have.lengthOf(0);
      }
    });
  });
});
