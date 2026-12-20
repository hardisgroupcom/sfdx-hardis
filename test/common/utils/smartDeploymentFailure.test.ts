import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SfError } from '@salesforce/core';
import { CodingAgentProvider } from '../../../src/common/aiProvider/codingAgentProvider.js';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';
import { finishSmartCheck, finishSmartQuickDeploy } from '../../../src/common/utils/deployUtils.js';
import { WAIT_FOR_MAX_POLL_FAILURES } from '../../../src/common/utils/waitForUtils.js';

describe('Smart deployment failures', () => {
  let restore: () => void;
  let root: string;
  let submissions: number;
  let comments: boolean[];

  beforeEach(() => {
    const cwd = process.cwd();
    const env = process.env;
    const priorData = globalThis.pullRequestData;
    const comment = GitProvider.managePostPullRequestComment;
    const autoFix = CodingAgentProvider.isAutoFixEnabled;
    root = mkdtempSync(join(tmpdir(), 'smart-failure-'));
    restore = () => {
      GitProvider.managePostPullRequestComment = comment;
      CodingAgentProvider.isAutoFixEnabled = autoFix;
      globalThis.pullRequestData = priorData;
      process.env = env;
      process.chdir(cwd);
      rmSync(root, { recursive: true, force: true });
    };
    process.chdir(root);
    globalThis.pullRequestData = {};
    process.env = { ...env, CI_COMMIT_REF_NAME: 'smart-test', SFDX_HARDIS_DISPLAY_DEPLOYMENT_LINK: 'false' };
    submissions = 0;
    comments = [];
    CodingAgentProvider.isAutoFixEnabled = async () => false;
    GitProvider.managePostPullRequestComment = async check => { comments.push(check); };
  });

  afterEach(() => restore());

  for (const scenario of ['failed Quick Deploy', 'unmet deployment condition', 'permanent query error',
    'exhausted query retries', 'query error at deadline', 'interrupted post-deployment comment']) {
    const quick = scenario === 'failed Quick Deploy';
    const interrupted = scenario === 'interrupted post-deployment comment';
    const exhaust = scenario === 'exhausted query retries';
    it((interrupted ? 'keeps' : 'releases') + ' the reservation without replay after ' + scenario, async () => {
      const ids = ['0Af000000000001AAA', '0Af000000000002AAA'];
      const completions: string[] = [];
      let queries = 0;
      const failure = new Error('comment interrupted');
      if (interrupted) GitProvider.managePostPullRequestComment = async check => { comments.push(check); throw failure; };
      if (exhaust) {
        // Advance a polling interval between clock reads so retries need no real sleeps.
        const now = Date.now;
        const cleanup = restore;
        let clock = now();
        Date.now = () => (clock += 5000);
        restore = () => { Date.now = now; cleanup(); };
      }
      mkdirSync('config');
      writeFileSync('config/.sfdx-hardis.yml', JSON.stringify({
        deploymentWaitFor: [{ soql: 'SELECT Id FROM Account', until: 'no-rows',
          pollIntervalSeconds: exhaust ? 5 : 61, waitTimeoutMinutes: exhaust ? 30 : 1 }],
      }));
      const conn = {
        query: async () => {
          queries++;
          if (scenario === 'permanent query error') throw Object.assign(new Error('missing field'), { errorCode: 'INVALID_FIELD' });
          if (exhaust || scenario === 'query error at deadline') throw new Error('connection interrupted');
          if (interrupted) return { done: true, totalSize: 0, records: [] };
          return { done: true, totalSize: 1, records: [{}] };
        },
        metadata: {
          deployRecentValidation: async () => ids[submissions++],
          checkDeployStatus: async (id: string) => id === '0Af000000000003AAA' ? {
            id, checkOnly: true, done: true, success: true, status: 'Succeeded', completedDate: new Date().toISOString(),
          } : ({
            id, checkOnly: false, done: true, success: !quick, status: quick ? 'Failed' : 'Succeeded', details: {},
          }),
        },
      };
      const org: any = { getOrgId: () => '00D000000000001', getUsername: () => 'target', getConnection: () => conn };
      const invoke = (flags: { async?: boolean; resume?: boolean; 'job-id'?: string }) =>
        runSmartCheck(org, flags, async plan => {
          if (quick) plan.quickValidation = '0Af000000000003AAA';
          else plan.args = ['start'];
          plan.context = { real: true, testlevel: 'NoTestRun', testClasses: '', delta: false, label: 'test', started: Date.now() };
        }, async (report, context) => {
          completions.push(report.id);
          if (quick) finishSmartQuickDeploy(report);
          else await finishSmartCheck(report, context, {}, org.getUsername(), conn);
        }, new AsyncJob(org.getOrgId(), 'smart', id => ids.includes(id), root), async () => {
          assert.equal(quick, false);
          return { status: 0, stderr: '', stdout: JSON.stringify({ status: 0, result: { id: ids[submissions++] } }) };
        }, undefined, 0, undefined, async () => 'revision');
      const resume = () => invoke({ resume: true, 'job-id': ids[0] });
      if (!quick) {
        await invoke({ async: true });
        assert.deepEqual(completions, []);
        assert.equal(queries, 0);
      }
      const reads = quick ? 0 : exhaust ? WAIT_FOR_MAX_POLL_FAILURES : 1;
      const expected = (id: string) => (error: Error) => error instanceof SfError &&
        (quick ? error.message === id + ' Failed' : error.message.includes('deploymentWaitFor'));
      await assert.rejects(quick ? invoke({}) : resume(), interrupted
        ? (error: Error) => error.cause === failure
        : expected(ids[0]));
      assert.equal(queries, reads);
      await assert.rejects(resume());
      assert.equal(queries, reads);
      assert.deepEqual(completions, [ids[0]]);
      assert.equal(submissions, 1);
      if (interrupted) {
        await assert.rejects(invoke({}));
        assert.equal(submissions, 1);
        assert.deepEqual(completions, [ids[0]]);
        assert.equal(queries, 1);
        assert.deepEqual(comments, [false]);
        return;
      }
      await assert.rejects(invoke({}), expected(ids[1]));
      assert.equal(submissions, 2);
      assert.deepEqual(completions, ids);
      assert.equal(queries, 2 * reads);
      assert.deepEqual(comments, []);
    });
  }

  function run(check: boolean) {
    const org: any = {
      getOrgId: () => '00D000000000001',
      getUsername: () => 'target',
      getConnection: () => ({ metadata: { checkDeployStatus: async (id: string) => ({
        id, checkOnly: check, done: true, success: false, status: 'Failed', details: {},
      }) } }),
    };
    const job = new AsyncJob<{ context?: SmartContext }>(org.getOrgId(), 'smart', id => id.startsWith('0Af'), root);
    return runSmartCheck(org, { check }, async plan => {
      plan.args = ['start'];
      plan.context = { real: !check, testlevel: 'NoTestRun', testClasses: '', delta: false, label: 'test', started: Date.now() };
    }, async (report, context) => {
      await finishSmartCheck(report, context, {}, org.getUsername(), org.getConnection());
    }, job, async () => ({
      status: 0, stderr: '', stdout: JSON.stringify({ status: 0, result: { id: '0Af00000000000' + (++submissions) + 'AAA' } }),
    }));
  }

  for (const check of [true, false]) {
    it('allows immediate reuse after a failed ' + (check ? 'validation' : 'deployment'), async () => {
      const failures: Error[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        await assert.rejects(run(check), error => { failures.push(error as Error); return true; });
      }
      assert.equal(submissions, 2);
      assert.deepEqual(comments, [check, check]);
      for (const error of failures) {
        assert.ok(error instanceof SfError);
        assert.equal(error.message, 'Deployment failure. Check messages above');
      }
    });
  }

  it('preserves the reservation when a failure hook throws', async () => {
    const failure = new Error('comment interrupted');
    GitProvider.managePostPullRequestComment = async check => { comments.push(check); throw failure; };
    await assert.rejects(run(true), (error: Error) => error.cause === failure);
    await assert.rejects(run(true));
    assert.equal(submissions, 1);
    assert.deepEqual(comments, [true]);
  });
});
