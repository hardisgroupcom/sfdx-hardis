import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { t } from '../../../src/common/utils/i18n.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { commandSignal } from '../../../src/common/utils/asyncCommand.js';
import { runSmartCheck, SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';

// A Smart snapshot saved before configuration fingerprints cannot prove which commands it was
// prepared with. Resume keeps reading the exact saved job, but only reports and releases it.
describe('Smart legacy validation resume', () => {
  const id = '0Af000000000001AAA';
  const other = '0Af000000000002AAA';
  const orgId = '00D000000000001';
  const legacy = { testlevel: 'RunSpecifiedTests', testClasses: 'A', label: 'check', delta: true, started: 1 };
  const config = JSON.stringify([[], [{ id: 'marker', command: 'echo before' }]]);
  const released = (status: string) => id + ' ' + status + ' - ' + t('asyncJobSkipped') + ' ' + t('asyncJobReleased');
  let root: string;
  let job: AsyncJob<{ context?: SmartContext }>;
  let events: string[];
  let report: any;
  let hold: (() => Promise<void>) | undefined;
  const org: any = {
    getOrgId: () => orgId,
    getUsername: () => 'target',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string, details: boolean) => {
      assert.equal(requested, id);
      events.push('report');
      if (hold) await hold();
      return details ? report : { ...report, details: undefined };
    } } }),
  };
  const fail = async () => { events.push('unexpected'); throw new Error('unexpected'); };
  const complete = async (result: any) => { events.push(result.success ? 'complete' : 'failure'); };
  const resume = (requested: string | undefined = id, smartConfig: string | undefined = config,
    revision = async () => 'r'.repeat(40)) =>
    runSmartCheck(org, { resume: true, 'job-id': requested, smartConfig }, fail, complete, job, fail,
      undefined, 5000, undefined, revision);
  const save = (context: SmartContext = legacy) => job.start({ context: { ...context } }, async () => {}, async () => id);
  const slot = () => readdirSync(root).filter(name => !name.includes('.released.'));
  const claimed = () => {
    const [pending] = slot();
    const generation = readdirSync(join(root, pending)).find(name => /^[a-f0-9-]{36}$/.test(name))!;
    return existsSync(join(root, pending, generation, 'completing'));
  };
  const succeed = () => Object.assign(report, { status: 'Succeeded', done: true, success: true });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'smart-legacy-'));
    events = [];
    hold = undefined;
    job = new AsyncJob(orgId, 'smart', value => value === id || value === other, root);
    report = { id, status: 'InProgress', done: false, success: false, checkOnly: true, details: {} };
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reports a pending legacy validation by its exact ID and keeps the reservation', async () => {
    await save();
    const pending = await resume();
    assert.deepEqual([pending.deployId, pending.deployStatus, pending.done, pending.success], [id, 'InProgress', false, null]);
    assert.equal(slot().length, 1);
    assert.ok(!claimed());
    assert.deepEqual(events, ['report']);
  });

  it('releases a finished legacy validation with its outcome, without completing or replaying', async () => {
    await save();
    assert.equal((await resume()).done, false);
    succeed();
    await assert.rejects(resume(), { message: released('Succeeded') });
    assert.deepEqual(slot(), []);
    // Neither the same nor another configuration can complete it afterwards.
    await assert.rejects(resume(), { message: t('asyncJobMissing') });
    await assert.rejects(resume(id, undefined), { message: t('asyncJobMissing') });
    assert.deepEqual(events, ['report', 'report']);
  });

  it('releases a bare resume of a finished legacy validation the same way', async () => {
    await save();
    succeed();
    await assert.rejects(resume(undefined), { message: released('Succeeded') });
    await assert.rejects(resume(undefined), { message: t('asyncJobMissing') });
    assert.deepEqual(events, ['report']);
  });

  it('reports a failed legacy validation without running failure completion', async () => {
    await save();
    Object.assign(report, { status: 'Failed', done: true, success: false });
    await assert.rejects(resume(), { message: released('Failed') });
    assert.deepEqual(slot(), []);
    assert.deepEqual(events, ['report']);
  });

  it('refuses another job ID without reading status or releasing', async () => {
    await save();
    succeed();
    await assert.rejects(resume(other), { message: t('asyncJobMissing') });
    assert.deepEqual(events, []);
    assert.equal(slot().length, 1);
    await assert.rejects(resume(), { message: released('Succeeded') });
    assert.deepEqual(events, ['report']);
  });

  it('keeps the reservation unclaimed when interrupted during the status read', async () => {
    await save();
    succeed();
    let reached!: () => void;
    const reading = new Promise<void>(resolve => { reached = resolve; });
    let unblock!: () => void;
    const blocked = new Promise<void>(resolve => { unblock = resolve; });
    hold = () => { reached(); return blocked; };
    const controller = new AbortController();
    const interrupted = commandSignal.run(controller.signal, () => resume());
    // Abort once the status read is in flight.
    await Promise.race([reading, interrupted]);
    controller.abort(new Error('interrupted'));
    await assert.rejects(interrupted, { message: 'interrupted' });
    unblock();
    hold = undefined;
    assert.equal(slot().length, 1);
    assert.ok(!claimed());
    // The next resume still reports the same job once.
    await assert.rejects(resume(), { message: released('Succeeded') });
    await assert.rejects(resume(), { message: t('asyncJobMissing') });
    assert.deepEqual(events, ['report', 'report']);
  });

  it('still completes a revision-bound legacy deployment, which its binding proves', async () => {
    const context: SmartContext = { ...legacy, label: 'deploy', real: true, revision: 'r'.repeat(40) };
    context.binding = createHash('sha256').update(JSON.stringify([orgId, 'target', config, { ...context, binding: undefined }])).digest('hex');
    await save(context);
    Object.assign(report, { checkOnly: false });
    succeed();
    assert.equal((await resume()).success, true);
    await assert.rejects(resume());
    assert.deepEqual(events, ['report', 'complete']);
  });

  it('completes a fingerprinted validation saved with the same configuration', async () => {
    await save({ ...legacy, config: createHash('sha256').update(JSON.stringify(config)).digest('hex') });
    succeed();
    assert.equal((await resume()).success, true);
    await assert.rejects(resume(), { message: t('asyncJobMissing') });
    assert.deepEqual(events, ['report', 'complete']);
  });
});
