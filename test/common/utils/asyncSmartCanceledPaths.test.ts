import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SfError } from '@salesforce/core';
import { AsyncJob, definitiveCompletionFailure } from '../../../src/common/utils/asyncJob.js';
import { currentSmartStep, smartSteps } from '../../../src/common/utils/asyncSmartSteps.js';
import { runSmartCheck, type SmartContext, type SmartPlan } from '../../../src/common/utils/asyncSmartDeploy.js';

// The recovery tests cover a canceled job resumed by its first ID. A foreground wait
// and a later step of a split plan reach the same reporting through other paths.
describe('Smart cancellation reporting outside first-job recovery', () => {
  const [id, second] = ['0Af000000000001AAA', '0Af000000000002AAA'];
  const context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: false, started: 1 };
  let root: string;
  let jobs: string;
  let plans: string[];
  let polled: string[];
  let completed: any[];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'smart-canceled-paths-'));
    jobs = join(root, 'jobs');
    plans = [];
    polled = [];
    completed = [];
  });
  afterEach(() => {
    for (const path of [...plans, root]) rmSync(path, { recursive: true, force: true });
  });
  const job = () => new AsyncJob<{ context?: SmartContext }>('resource', 'smart', value => /^0Af\d{12}AAA$/.test(value), jobs);
  const org: any = {
    getOrgId: () => '00D000000000001', getUsername: () => 'target',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string) => {
      polled.push(requested);
      return { id: requested, checkOnly: true, done: true, success: false, status: 'Canceled', details: {} };
    } } }),
  };
  const complete = async (report: any) => {
    completed.push(report);
    throw definitiveCompletionFailure(new SfError('Deployment failure. Check messages above'));
  };
  const canceledAt = (deployId: string) => (error: any) => {
    assert(error instanceof SfError);
    assert.equal(error.name, 'DeploymentCanceled');
    assert.equal(error.message, deployId + ' Canceled');
    assert.equal(error.exitCode, 1);
    assert.deepEqual(error.data, { deployId, deployStatus: 'Canceled' });
    assert.equal((error.cause as Error).message, 'Deployment failure. Check messages above');
    return true;
  };

  it('names the canceled job when a foreground wait ends Canceled', async () => {
    const prepare = async (plan: SmartPlan) => {
      plan.args = ['start'];
      plan.context = { ...context };
    };
    const submit = async () => ({ status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' });
    await assert.rejects(runSmartCheck(org, { check: true }, prepare, complete, job(), submit, undefined, 1), canceledAt(id));
    // A foreground wait reads a summary, then the detailed completion snapshot.
    assert.deepEqual(polled, [id, id]);
    assert.equal(completed.length, 1);
    assert.equal(completed[0].id, id);
    assert.equal(completed[0].status, 'Canceled');
    assert.equal(completed[0].success, false);
    assert.deepEqual(readdirSync(jobs), []);
  });

  it('names the active step, not the first job, when a later split step is canceled', async () => {
    const files = ['a.xml', 'b.xml'].map(name => {
      const path = join(root, name);
      writeFileSync(path, name);
      return path;
    });
    const steps = smartSteps(files);
    const plan = join(tmpdir(), 'hardis-smart-plan-' + steps.token);
    plans.push(plan);
    const config = createHash('sha256').update(JSON.stringify(null)).digest('hex');
    await job().start({ context: { ...context, config, steps } as SmartContext }, async () => {}, async () => id);
    await currentSmartStep(steps, id).advance({}, async () => () => {}, async () => second);
    assert.equal(currentSmartStep(steps, id).id, second);
    const unused = async () => assert.fail('a resumed step must not prepare or submit');
    await assert.rejects(runSmartCheck(org, { resume: true, 'job-id': second }, unused, complete, job(), unused), canceledAt(second));
    assert.deepEqual(polled, [second]);
    assert.equal(completed.length, 1);
    assert.equal(completed[0].id, second);
    assert.equal(completed[0].status, 'Canceled');
    assert.deepEqual(readdirSync(jobs), []);
    assert.equal(existsSync(plan), false);
  });
});
