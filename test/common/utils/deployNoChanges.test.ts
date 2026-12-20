import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Parser } from '@oclif/core';
import Start from '../../../src/commands/hardis/project/deploy/start.js';
import Validate from '../../../src/commands/hardis/project/deploy/validate.js';
import { runAsyncDeploy, runDeployJson } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';

describe('empty deployment submissions', () => {
  const originalExit = process.exitCode;
  const empty = { status: 'Nothing to deploy', files: [] };
  let root: string;
  let calls: string[];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'empty-deploy-'));
    calls = [];
  });
  afterEach(() => {
    process.exitCode = originalExit;
    rmSync(root, { recursive: true, force: true });
  });

  async function invoke(command: 'start' | 'validate', argv: string[], response: any) {
    const flags = { ...(command === 'start' ? Start : Validate).flags };
    delete flags['target-org'];
    const parsed = await Parser.parse(argv, { flags, strict: true });
    const org = { getUsername: () => 'fixture@example.invalid' };
    return runAsyncDeploy({ argv: ['--json'] } as any, command, { ...parsed.flags, 'target-org': org },
      new AsyncJob<any>('org', command, () => false, root),
      (args, warnings) => runDeployJson(args, warnings, async (_, actual) => {
        calls.push(actual.join(' '));
        return { status: response.status, stdout: JSON.stringify(response), stderr: '' };
      }), {
        emitDeploymentStartEvent: async () => {},
        buildCheckDeployCommitSummary: async () => {},
        executePrePostCommands: async (phase, options) => { calls.push(phase + ':' + options.success); },
        emitSalesforceRunEvent: async (_, event) => { calls.push(event.status); },
        comment: async () => { calls.push('comment'); },
        handlePostDeploymentNotifications: async () => { calls.push('notify'); },
        setPullRequestData: () => assert.fail(),
        checkDeploymentOrgCoverage: async () => assert.fail(),
      });
  }

  it('retains the native tracked no-op with --ignore-conflicts and frees the slot', async () => {
    const response = { status: 0, result: empty, warnings: ['fixture'] };
    const result = await invoke('start', ['--ignore-conflicts'], response);
    assert.equal(process.exitCode, 0);
    assert.deepEqual(JSON.parse(result.outputstring.stdout), response);
    assert.deepEqual(calls, ['commandsPreDeploy:true',
      'project deploy start --async --target-org fixture@example.invalid --ignore-conflicts --json',
      'success', 'commandsPostDeploy:true', 'comment', 'notify']);
    assert.deepEqual(readdirSync(root), []);
    assert.deepEqual(await invoke('start', ['--async'], response),
      { deployStatus: empty.status, done: true, success: true, checkOnly: false });
    assert.deepEqual(readdirSync(root), []);
  });

  for (const command of ['start', 'validate'] as const) {
    it(command + ' reports a confirmed async rejection without reserving the org', async () => {
      await assert.rejects(invoke(command, ['--async', '--metadata', 'ApexClass'],
        { status: 1, name: 'NothingToDeploy', message: 'No components' }), /No components/);
      assert.equal(process.exitCode, 1);
      assert.deepEqual(readdirSync(root), []);
    });
    it(command + ' preserves the explicit empty selection error and releases the slot', async () => {
      const response = { status: 1, name: 'NothingToDeploy', message: 'No components' };
      const result = await invoke(command, ['--metadata', 'ApexClass'], response);
      assert.equal(process.exitCode, 1);
      assert.equal(result.outputstring, response.message);
      assert.deepEqual(calls.slice(2), ['failed', 'commandsPostDeploy:false', 'comment']);
      assert.deepEqual(readdirSync(root), []);
    });
    it(command + ' rejects unsupported --ignore-no-results before preparing', async () => {
      await assert.rejects(invoke(command, ['--ignore-no-results'], {}), /ignore-no-results/);
      assert.deepEqual(calls, []);
    });
  }

  it('keeps conflicting evidence of submission reserved', async () => {
    await assert.rejects(invoke('start', [], { status: 0, id: 'unexpected', result: empty }));
    assert.equal(readdirSync(root).length, 1);
  });

  for (const [command, argv, result] of [
    ['start', [], {}], ['start', [], { status: empty.status }], ['start', [], { ...empty, id: null }],
    ['start', [], { ...empty, files: ['fixture'] }], ['start', ['--manifest', 'package.xml'], empty],
    ['validate', [], empty],
  ] as const) {
    it(command + ' retains uncertain receipt ' + JSON.stringify(result) + ' ' + argv.join(' '), async () => {
      const submit = () => invoke(command, [...argv], { status: 0, result });
      await assert.rejects(submit());
      await assert.rejects(submit());
      assert.equal(calls.length, 2);
      assert.equal(readdirSync(root).length, 1);
    });
  }
});
