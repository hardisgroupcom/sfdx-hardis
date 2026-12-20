import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SfError } from '@salesforce/core';
import { AsyncJob, definitiveCompletionFailure } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, type SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';

// Salesforce reports a canceled check as done and unsuccessful. Smart completion then
// fails like any other deployment, which hid the cancellation and the job ID.
describe('Smart recovery of a canceled job', () => {
  const id = '0Af000000000001AAA';
  const context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: false, started: 1 };
  let root: string;
  let status: string;
  let completed: any[];
  let failure: (() => Error) | undefined;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'smart-canceled-'));
    status = 'Canceled';
    completed = [];
    failure = () => definitiveCompletionFailure(new SfError('Deployment failure. Check messages above'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const job = () => new AsyncJob<{ context?: SmartContext }>('resource', 'smart', value => /^0Af\d{12}AAA$/.test(value), root);
  const org: any = {
    getOrgId: () => '00D000000000001', getUsername: () => 'target',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string) => {
      assert.equal(requested, id);
      return { id, checkOnly: true, done: true, success: status === 'Succeeded', status, details: {} };
    } } }),
  };
  const resume = () => runSmartCheck(org, { resume: true, 'job-id': id }, async () => assert.fail(), async report => {
    completed.push(report);
    if (failure) throw failure();
  }, job(), async () => assert.fail());
  const start = () => job().start({ context: { ...context, config: undefined as unknown as string } }, async () => {}, async () => id);

  // Saved plans bind their configuration. Matching fingerprints let completion run.
  const saved = async () => {
    const config = createHash('sha256').update(JSON.stringify(null)).digest('hex');
    await job().start({ context: { ...context, config } }, async () => {}, async () => id);
  };

  it('fails with an explicit cancellation and job ID after releasing the reservation', async () => {
    await saved();
    await assert.rejects(resume(), (error: any) => {
      assert(error instanceof SfError);
      assert.equal(error.name, 'DeploymentCanceled');
      assert.equal(error.message, id + ' Canceled');
      assert.equal(error.exitCode, 1);
      assert.deepEqual(error.data, { deployId: id, deployStatus: 'Canceled' });
      assert.equal((error.cause as Error).message, 'Deployment failure. Check messages above');
      return true;
    });
    assert.equal(completed.length, 1);
    assert.equal(completed[0].success, false);
    assert.equal(completed[0].status, 'Canceled');
    assert.deepEqual(readdirSync(root), []);
  });

  it('keeps reconciliation guidance and the reservation when completion is not definitive', async () => {
    await saved();
    failure = () => new Error('hook');
    await assert.rejects(resume(), (error: any) => {
      assert.notEqual(error.name, 'DeploymentCanceled');
      assert.match(error.message, /hook/);
      return true;
    });
    assert.equal(completed.length, 1);
    assert.equal(readdirSync(root).length, 1);
  });

  it('still reports the canceled status without success when completion returns', async () => {
    await saved();
    failure = undefined;
    const result = await resume();
    assert.equal(result.deployId, id);
    assert.equal(result.deployStatus, 'Canceled');
    assert.equal(result.success, false);
    assert.equal(completed.length, 1);
    assert.deepEqual(readdirSync(root), []);
  });

  it('leaves other definitive failures unchanged', async () => {
    await saved();
    status = 'Failed';
    await assert.rejects(resume(), (error: any) => error.name !== 'DeploymentCanceled' &&
      error.message === 'Deployment failure. Check messages above');
    assert.deepEqual(readdirSync(root), []);
  });

  it('keeps the released status message for an unproven saved plan', async () => {
    await start();
    await assert.rejects(resume(), (error: any) => error.name !== 'DeploymentCanceled' && error.message.startsWith(id + ' Canceled - '));
    assert.equal(completed.length, 0);
    assert.deepEqual(readdirSync(root), []);
  });
});
