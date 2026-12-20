import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { t } from '../../../src/common/utils/i18n.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, SmartContext, SmartPlan } from '../../../src/common/utils/asyncSmartDeploy.js';

// A validation saved with one post-deployment configuration must never complete with another.
describe('Smart validation resume configuration', () => {
  const id = '0Af000000000001AAA';
  const saved = { testlevel: 'RunSpecifiedTests', testClasses: 'A', label: 'check', delta: true, started: 1 };
  const before = JSON.stringify([[], [{ id: 'marker', command: 'echo before' }]]);
  const after = JSON.stringify([[], [{ id: 'marker', command: 'echo after' }]]);
  let root: string;
  let job: AsyncJob<{ context?: SmartContext }>;
  let events: string[];
  let report: any;
  let cwd: string;
  const org: any = {
    getOrgId: () => '00D000000000001',
    getUsername: () => 'target',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string, details: boolean) => {
      assert.equal(requested, id);
      events.push('report');
      return details ? report : { ...report, details: undefined };
    } } }),
  };
  const prepare = (context: SmartContext = saved) => async (plan: SmartPlan) => {
    events.push('prepare');
    plan.args = ['start'];
    plan.context = { ...context };
  };
  const submit = async () => {
    events.push('submit');
    return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
  };
  const complete = async (result: any) => { events.push(result.success ? 'complete' : 'failure'); };
  const start = (smartConfig: string) =>
    runSmartCheck(org, { async: true, check: true, smartConfig }, prepare(), complete, job, submit);
  const resume = (smartConfig: string, requested: string | undefined = id) =>
    runSmartCheck(org, { resume: true, 'job-id': requested, smartConfig }, prepare(), complete, job, submit);
  const pending = () => readdirSync(root).filter(name => !name.includes('.released.'));
  const succeed = () => Object.assign(report, { status: 'Succeeded', done: true, success: true });

  beforeEach(() => {
    cwd = process.cwd();
    root = mkdtempSync(join(tmpdir(), 'smart-config-'));
    events = [];
    job = new AsyncJob(org.getOrgId(), 'smart', value => value === id, root);
    report = { id, status: 'InProgress', done: false, success: false, checkOnly: true, details: {} };
  });
  afterEach(() => {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  });

  it('completes an unchanged configuration once and never replays it', async () => {
    await start(before);
    succeed();
    assert.equal((await resume(before)).success, true);
    await assert.rejects(resume(before));
    assert.deepEqual(events, ['prepare', 'submit', 'report', 'complete']);
  });

  it('refuses a changed post-deployment configuration before claiming completion', async () => {
    await start(before);
    succeed();
    await assert.rejects(resume(after), { message: t('asyncJobMissing') });
    await assert.rejects(resume(after), { message: t('asyncJobMissing') });
    assert.deepEqual(events, ['prepare', 'submit']);
    // The reservation and its receipt survive, unclaimed.
    const [slot] = pending();
    assert.ok(slot);
    const generation = readdirSync(join(root, slot)).find(name => /^[a-f0-9-]{36}$/.test(name))!;
    assert.ok(existsSync(join(root, slot, generation, 'job')));
    assert.ok(!existsSync(join(root, slot, generation, 'completing')));
    // Restoring the saved configuration finishes the same job exactly once.
    assert.equal((await resume(before)).success, true);
    await assert.rejects(resume(before));
    assert.deepEqual(events, ['prepare', 'submit', 'report', 'complete']);
  });

  it('refuses a changed configuration on a pending validation without reading or resubmitting', async () => {
    await start(before);
    await assert.rejects(resume(after), { message: t('asyncJobMissing') });
    assert.equal((await resume(before)).done, false);
    assert.deepEqual(events, ['prepare', 'submit', 'report']);
  });

  it('binds a foreground validation interrupted while waiting', async () => {
    await assert.rejects(runSmartCheck(org, { check: true, wait: 0, smartConfig: before }, prepare(), complete, job, submit),
      /--resume --job-id/);
    succeed();
    await assert.rejects(resume(after), { message: t('asyncJobMissing') });
    assert.equal((await resume(before)).success, true);
    assert.deepEqual(events, ['prepare', 'submit', 'report', 'complete']);
  });

  it('still recovers a validation saved before fingerprints once, reporting without completing', async () => {
    await job.start({ context: { ...saved } }, async () => {}, async () => id);
    succeed();
    await assert.rejects(resume(after),
      { message: id + ' Succeeded - ' + t('asyncJobSkipped') + ' ' + t('asyncJobReleased') });
    await assert.rejects(resume(after), { message: t('asyncJobMissing') });
    assert.deepEqual(events, ['report']);
    assert.deepEqual(pending(), []);
  });

  it('never exposes the configuration in the saved snapshot', async () => {
    await start(before);
    const [slot] = pending();
    const generation = readdirSync(join(root, slot)).find(name => /^[a-f0-9-]{36}$/.test(name))!;
    const options = readFileSync(join(root, slot, generation, 'options.json'), 'utf8');
    assert.match(JSON.parse(options).context.config, /^[a-f0-9]{64}$/);
    assert.ok(!options.includes('echo before'));
  });

  it('keeps read-only recovery after the checkout changed, without completing', async () => {
    await start(before);
    succeed();
    process.chdir(root);
    // A separate invocation, as only an operator can consent to recovery after drift.
    job = new AsyncJob(org.getOrgId(), 'smart', value => value === id, root);
    await assert.rejects(resume(after),
      { message: id + ' Succeeded - ' + t('asyncJobSkipped') + ' ' + t('asyncJobReleased') });
    assert.deepEqual(events, ['prepare', 'submit', 'report']);
    assert.deepEqual(pending(), []);
  });

  it('still reports a saved validation step with a changed configuration without completing', async () => {
    await assert.rejects(runSmartCheck(org, { check: true, wait: 0, smartConfig: before }, prepare({ ...saved, stepOnly: true }),
      complete, job, submit), /--resume --job-id/);
    succeed();
    await assert.rejects(resume(after), { message: id + ' Succeeded - ' + t('asyncSmartStepReleased') });
    assert.deepEqual(events, ['prepare', 'submit', 'report']);
  });

  it('still reports a foreground real step with a changed configuration without completing', async () => {
    await assert.rejects(runSmartCheck(org, { wait: 0, smartConfig: before }, prepare({ ...saved, real: true }), complete, job, submit),
      /--resume --job-id/);
    Object.assign(report, { checkOnly: false });
    succeed();
    await assert.rejects(resume(after), { message: id + ' Succeeded - ' + t('asyncSmartStepReleased') });
    assert.deepEqual(events, ['prepare', 'submit', 'report']);
  });
});
