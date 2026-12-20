import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';

describe('explicit deployment resume diagnostics', () => {
  for (const command of ['start', 'validate'] as const) {
    it(command + ' exposes only the matching terminal failures without another report', async () => {
      const root = mkdtempSync(join(tmpdir(), 'resume-diagnostics-'));
      const previous = process.exitCode;
      const id = '0Af000000000001AAA';
      const failure = { componentType: 'CustomField', fullName: 'Account.Probe__c', problem: 'Missing field', lineNumber: 7 };
      const failures = [failure, { fileName: 'objects/Account.object', problem: 'Invalid formula' }];
      const report = { id, checkOnly: true, done: false, success: false, status: 'InProgress',
        details: { componentFailures: command === 'start' ? failure : failures, componentSuccesses: [{}] } };
      const logs: string[] = [];
      const calls: string[] = [];
      const org = {
        getUsername: () => 'fixture@example.invalid',
        getConnection: () => ({ metadata: { checkDeployStatus: async (jobId, details) => {
          assert.deepEqual([jobId, details], [id, true]);
          calls.push('check');
          return report;
        } } }),
      };
      const job = () => new AsyncJob<any>('org', command, value => value === id, root);
      const resume = () => runAsyncDeploy({ ux: { log: line => logs.push(line) } } as any, command,
        { 'target-org': org, resume: true, 'job-id': id, json: command === 'start' }, job(),
        async () => assert.fail('unexpected child command'), {
          buildCheckDeployCommitSummary: async () => {},
          setPullRequestData: () => {},
          emitSalesforceRunEvent: async (_, event) => { calls.push(event.status); },
          executePrePostCommands: async () => { calls.push('post'); },
          comment: async () => { calls.push('comment'); },
        } as any, async () => assert.fail('unexpected formatter'));
      try {
        await job().start({ checkOnly: true }, async () => {}, async () => id);
        assert.equal((await resume()).details, undefined);
        Object.assign(report, { done: true, status: 'Failed', id: '0Af000000000002AAA' });
        await assert.rejects(resume());
        assert.doesNotMatch(logs.join('\n'), /Missing field/);
        report.id = id;
        const result = await resume();
        assert.equal(process.exitCode, 1);
        assert.deepEqual(result, { deployId: id, deployStatus: 'Failed', done: true, success: false,
          details: { componentFailures: command === 'start' ? [failure] : failures } });
        assert.match(logs.join('\n'), /CustomField Account.Probe__c.*Missing field/);
        if (command === 'validate') assert.match(logs.join('\n'), /objects\/Account.object.*Invalid formula/);
        await assert.rejects(resume());
        assert.deepEqual(calls, ['check', 'check', 'check', 'failed', 'post', 'comment']);
      } finally {
        process.exitCode = previous;
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
