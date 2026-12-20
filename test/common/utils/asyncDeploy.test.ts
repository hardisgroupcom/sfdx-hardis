import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Parser } from '@oclif/core';
import Start from '../../../src/commands/hardis/project/deploy/start.js';

import Validate from '../../../src/commands/hardis/project/deploy/validate.js';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';

describe('asynchronous project deploy start', () => {
  it('accepts validation and resume separately and keeps --wait synchronous', async () => {
    const flags = { ...Start.flags };
    delete flags['target-org'];
    const parse = (args: string[]) => Parser.parse(args, { flags, strict: true });
    assert.equal((await parse(['--async', '--dry-run'])).flags.async, true);
    assert.equal((await parse([])).flags.wait, 33);
    assert.equal((await parse([])).flags.resume, undefined);
    const validate = { ...Validate.flags };
    delete validate['target-org'];
    assert.equal((await Parser.parse(['--resume'], { flags: validate })).flags.resume, true);
    await assert.rejects(parse(['--async', '--wait', '1']));
    assert.equal((await parse(['--resume'])).flags.resume, true);
    await assert.rejects(parse(['--resume', '--async']));
    await assert.rejects(parse(['--job-id', '0Af000000000001AAA']));
  });
});

describe('async deployment completion', () => {
  const id = '0Af000000000001AAA';
  const previousExitCode = process.exitCode;
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'async-deploy-')); });
  afterEach(() => {
    process.exitCode = previousExitCode;
    rmSync(root, { recursive: true, force: true });
  });

  for (const scenario of [
    { command: 'start', checkOnly: false, status: 'Succeeded' },
    { command: 'start', checkOnly: true, status: 'Failed' },
    { command: 'validate', checkOnly: true, status: 'Succeeded' },
    { command: 'validate', checkOnly: true, status: 'Canceled' },
    { command: 'start', checkOnly: false, status: 'SucceededPartial' },
  ] as const) {
    const { command, checkOnly, status } = scenario;
    it(command + ' finishes ' + status + ' once with the original mode', async () => {
      const calls: string[] = [];
      const success = status === 'Succeeded';
      let done = false;
      const org = {
        getOrgId: () => '00D000000000001AAA',
        tracksSource: async () => false,
        getUsername: () => 'fixture@example.invalid',
        getConnection: () => ({
          getApiVersion: () => '68.0',
          metadata: {
            checkDeployStatus: async (job: string) => {
              assert.equal(job, id);
              calls.push('check');
              return { id, checkOnly, status: done ? status : 'InProgress', done, success: done && success,
                numberTestsTotal: 1, details: { runTestResult: { numTestsRun: done ? 1 : 0, codeCoverage: done ? [{
                  name: 'FixtureClass', numLocations: 1, numLocationsNotCovered: 0, locationsCovered: [{ line: 7 }],
                }] : [] } } };
            },
          },
        }),
      };
      const run = async (args: string[]) => {
        calls.push(args[0]);
        if (args[0] !== 'report') {
          assert.deepEqual(args, [command, '--async', '--target-org', org.getUsername(),
            ...(command === 'start' && checkOnly ? ['--dry-run'] : []), '--metadata-dir', 'dir with spaces', '--single-package']);
        } else assert.equal(args[2], id);
        return { id };
      };
      const actions = {
        emitDeploymentStartEvent: async () => { calls.push('begin'); },
        executePrePostCommands: async (phase, options) => { calls.push(phase + ':' + options.success + ':' + options.checkOnly); },
        buildCheckDeployCommitSummary: async () => { calls.push('summary'); },
        setPullRequestData: data => { calls.push(data.status); },
        emitSalesforceRunEvent: async (_, event) => { calls.push(event.event + ':' + event.status); },
        checkDeploymentOrgCoverage: async value => { calls.push('coverage:' + value); },
        comment: async () => { calls.push('comment'); },
        handlePostDeploymentNotifications: async () => { calls.push('notify'); },
      };
      const invoke = (flags: object) => runAsyncDeploy({} as any, command, { 'target-org': org, ...flags },
        new AsyncJob<any>('org', command, value => value === id, root), run, actions);
      const queued = await invoke({ async: true, 'dry-run': command === 'start' && checkOnly,
        'metadata-dir': 'dir with spaces', 'single-package': true, 'coverage-formatters': 'json', 'results-dir': root,
        agent: true, wait: 33 });
      assert.equal(queued.deployId, id);
      assert.equal(queued.done, false);
      assert.deepEqual(calls, ['begin', 'commandsPreDeploy:true:' + checkOnly, command]);
      assert.equal((await invoke({ resume: true })).done, false);
      assert.deepEqual(calls.splice(3), ['check']);
      done = true;
      const outcome = await invoke({ resume: true });
      assert.deepEqual(outcome, { deployId: id, deployStatus: status, done: true, success });
      assert.equal(process.exitCode, success ? 0 : 1);
      if (checkOnly) {
        const coverage = JSON.parse(readFileSync(join(root, 'coverage', 'coverage.json'), 'utf8'));
        assert.deepEqual(coverage[join('no-map', 'FixtureClass')].s, { 7: 1 });
      }
      await assert.rejects(invoke({ resume: true }));
      assert.deepEqual(calls.slice(3), ['check', ...(checkOnly ? ['summary'] : []), success ? 'valid' : 'invalid',
        'sfdx-hardis:' + (checkOnly ? 'validation' : 'deployment') + '-done:' + (success ? 'success' : 'failed'),
        ...(checkOnly ? [] : ['report']), ...(success ? ['coverage:100'] : []),
        'commandsPostDeploy:' + success + ':' + checkOnly, 'comment',
        ...(success && !checkOnly ? ['notify'] : [])]);
    });
  }
});
