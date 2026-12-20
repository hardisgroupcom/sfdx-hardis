import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Flags } from '@salesforce/sf-plugins-core';
import Start from '../../../src/commands/hardis/project/deploy/start.js';
import Validate from '../../../src/commands/hardis/project/deploy/validate.js';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';

const id = '0Af000000000001AAA';
const failures = [
  { componentType: 'CustomField', fullName: 'Account.Probe__c', problem: 'Missing field', lineNumber: 7,
    success: false, problemType: 'Error' },
  { fileName: 'objects/Account.object', problem: 'Invalid formula' },
];

if (process.argv[2] === 'foreground-failure' || process.argv[2] === 'foreground-success') {
  const success = process.argv[2] === 'foreground-success';
  const command = process.argv[3] === 'start' ? 'start' : 'validate';
  const Base = command === 'start' ? Start : Validate;
  const report = { id, done: true, checkOnly: true, success, status: success ? 'Succeeded' : 'Failed',
    details: success ? {} : { componentFailures: command === 'start' ? failures[0] : failures } };
  const calls: string[] = [];
  const org = {
    getUsername: () => 'fixture@example.invalid',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string, details: boolean) => {
      assert.equal(requested, id);
      calls.push(details ? 'details' : 'check');
      return details ? report : { ...report, details: undefined };
    } } }),
  };
  class OfflineDeploy extends Base {
    public static flags = { ...Base.flags, 'target-org': Flags.string({ required: true }) };

    public async run() {
      const { flags } = await this.parse(OfflineDeploy);
      const result = await runAsyncDeploy(this, command, { ...flags, 'target-org': org },
        new AsyncJob<any>('fixture', command, value => value === id, process.cwd()),
        async args => {
          calls.push(args[0]);
          assert.ok(args.includes('--async'));
          return { id };
        }, {
          emitDeploymentStartEvent: async () => {},
          executePrePostCommands: async () => {},
          buildCheckDeployCommitSummary: async () => {},
          setPullRequestData: () => {},
          emitSalesforceRunEvent: async () => {},
          checkDeploymentOrgCoverage: async () => {},
          handlePostDeploymentNotifications: async () => assert.fail('unexpected notification'),
          comment: async () => {},
        }, async args => {
          calls.push(args[0]);
          assert.ok(args.includes('--json'));
          assert.equal(args[args.indexOf('--job-id') + 1], id);
          const stdout = JSON.stringify({ status: 0, result: report });
          return { status: 0, stdout, stderr: '' };
        });
      assert.deepEqual(calls, [command, 'check', 'details', 'report']);
      return result;
    }
  }
  await OfflineDeploy.run(process.argv.slice(4), import.meta.url);
} else {
  describe('foreground deployment JSON', () => {
    for (const command of ['start', 'validate']) {
      for (const outcome of ['success', 'failure']) it('returns the exact ' + command + ' ' + outcome + ' through the native CLI', () => {
        const root = mkdtempSync(join(tmpdir(), 'foreground-deploy-'));
        try {
          writeFileSync(join(root, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [] }));
          const child = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx/esm'),
            fileURLToPath(import.meta.url), 'foreground-' + outcome, command, '--target-org', 'fixture', '--agent',
            '--json', '--metadata', 'CustomField:Account.Probe__c', ...(command === 'start' ? ['--dry-run'] : [])],
          { cwd: root, encoding: 'utf8', timeout: 90000,
            env: { ...process.env, HOME: root, SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', DISABLE_AI: 'true' } });
          assert.equal(child.status, outcome === 'success' ? 0 : 1, child.stderr + child.stdout);
          const { status, result } = JSON.parse(child.stdout);
          if (outcome === 'success') {
            assert.equal(status, 0, child.stdout);
            const response = { status: 0, result: { id, done: true, checkOnly: true, success: true, status: 'Succeeded', details: {} } };
            assert.deepEqual(result, { outputstring: { ...response, stdout: JSON.stringify(response) } });
            return;
          }
          assert.equal(status, 1, child.stdout);
          assert.equal(typeof result.outputstring, 'string');
          assert.equal(result.deployId, id);
          assert.equal(result.deployStatus, 'Failed');
          assert.equal(result.done, true);
          assert.equal(result.success, false);
          assert.deepEqual(result.details.componentFailures, command === 'start' ? failures.slice(0, 1) : failures);
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      });
    }
  });
}
