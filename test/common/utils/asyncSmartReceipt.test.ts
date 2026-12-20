import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsyncJob, NoSubmission } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, type SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';

describe('Smart NothingToDeploy receipts', () => {
  const id = '0Af000000000001AAA';
  const empty = { status: 1, name: 'NothingToDeploy', message: 'private diagnostic' };
  const org = { getOrgId: () => 'fixture', getUsername: () => 'target', getConnection: (): never => assert.fail() };
  let root: string;
  let calls: number;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'smart-receipt-'));
    calls = 0;
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function attempt(stdout: string, stderr = '', status = 1) {
    const job = new AsyncJob<{ context?: SmartContext }>('fixture', 'smart', value => value === id, root);
    return runSmartCheck(org, { check: true, async: true }, async plan => {
      plan.args = ['start'];
      plan.context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: true, started: 1 };
    }, async () => assert.fail(), job, async (_command, _args, options) => {
      calls++;
      assert.equal(options?.env?.FORCE_COLOR, '0');
      return { stdout, stderr, status };
    });
  }

  for (const [label, stdout, stderr] of [
    ['jobId', JSON.stringify({ ...empty, jobId: id })],
    ['ID field without a valid value', JSON.stringify({ ...empty, id: null })],
    ['result', JSON.stringify({ ...empty, result: {} })],
    ['mismatched status', JSON.stringify({ ...empty, status: 2 })],
    ['unrelated error', JSON.stringify({ ...empty, name: 'Unexpected' })],
    ['missing message', JSON.stringify({ ...empty, message: undefined })],
    ['nested request ID', JSON.stringify({ ...empty, data: { requestId: 'invalid' } })],
    ['deployment link', JSON.stringify({ ...empty, deployUrl: '/status/' + id })],
    ['overwritten ID', JSON.stringify(empty).replace('{', '{"message":"' + id + '",')],
    ['escaped jobId key', JSON.stringify({ ...empty, jobId: 'invalid' }).replace('jobId', 'job\\u0049d')],
    ['stderr ID', JSON.stringify(empty), id],
    ['conflicting exit code', JSON.stringify({ ...empty, exitCode: 2 })],
  ]) {
    it('retains an unknown reservation without replay or disclosure for ' + label, async () => {
      for (let i = 0; i < 2; i++) {
        await assert.rejects(attempt(stdout, stderr), (error: Error) => {
          assert.doesNotMatch(error.message, /private diagnostic|0Af000000000001AAA/);
          return true;
        });
      }
      assert.equal(calls, 1);
      const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
      assert.ok(files.some(file => file.endsWith('unknown')));
      for (const file of files.filter(name => /unknown$|\.json$/.test(name))) {
        assert.doesNotMatch(readFileSync(join(root, file), 'utf8'), /private diagnostic|0Af000000000001AAA/);
      }
    });
  }

  it('keeps the reservation when a zero exit contradicts NothingToDeploy', async () => {
    const stdout = JSON.stringify({ ...empty, status: 0 });
    await assert.rejects(attempt(stdout, '', 0));
    assert.ok(readdirSync(root, { recursive: true, encoding: 'utf8' }).some(file => file.endsWith('unknown')));
    await assert.rejects(attempt(stdout, '', 0));
    assert.equal(calls, 1);
  });

  it('retains a recovery candidate when a failed child reports a queued job', async () => {
    const stdout = JSON.stringify({ status: 0, result: { id, status: 'Queued', done: false } });
    await assert.rejects(attempt(stdout));
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
    assert.ok(files.some(file => file.endsWith('unknown')));
    const candidate = files.find(file => file.endsWith('candidate'));
    assert.ok(candidate);
    assert.equal(readFileSync(join(root, candidate), 'utf8'), id);
    await assert.rejects(attempt(stdout));
    assert.equal(calls, 1);
  });

  it('releases an ID-free CLI diagnostic for another attempt', async () => {
    const stdout = JSON.stringify({ ...empty, exitCode: 1, warnings: [] }, null, 2);
    await assert.rejects(attempt(stdout), NoSubmission);
    await assert.rejects(attempt(JSON.stringify(empty)), NoSubmission);
    assert.equal(calls, 2);
  });
});
