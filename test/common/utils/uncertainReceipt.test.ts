import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commandSignal } from '../../../src/common/utils/asyncCommand.js';
import { runDeployJson } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { submitPackageInstall } from '../../../src/common/utils/asyncPackageInstall.js';
import { runSmartCheck, type SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';
import { currentSmartStep, smartSteps } from '../../../src/common/utils/asyncSmartSteps.js';
import { runSilentCommand } from '../../../src/common/utils/silentCommandUtils.js';
import { UncertainReceipt } from '../../../src/common/utils/uncertainReceipt.js';

describe('private candidate receipts', () => {
  const id = '0Af000000000001AAA';
  const other = '0Af000000000002AAA';
  const request = '0Hf000000000001AAA';
  const version = '04t000000000001AAA';
  const deployUrl = 'https://example.invalid/lightning/setup/DeployStatus/page?address=%2Fchangemgmt%2FmonitorDeploymentsDetails.apexp%3FasyncId%3D' +
    id + '%26retURL%3D%252Fchangemgmt%252FmonitorDeployment.apexp';
  const native = JSON.stringify({ status: 0, result: { id, status: 'Queued', done: false, files: [], deployUrl, zipSize: 400 }, warnings: [] }, null, 2);
  const receipt = (warnings: unknown[]) => JSON.stringify({ status: 0, result: { id, status: 'Queued' }, warnings });
  const ok = receipt(['warning']);
  const noop = async () => {};
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'candidate-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const dir = () => {
    const pending = join(root, readdirSync(root)[0]);
    return join(pending, JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8')).token);
  };
  const deploy = (stdout: string, status = 1, stderr = '') =>
    runDeployJson(['start', '--async'], [], async () => ({ status, stdout, stderr })).then(value => value.id);
  const reservation = () => new AsyncJob<{ context?: SmartContext }>('fixture', 'start', value => value === id, root);

  for (const status of [1, 130]) {
    it('keeps exit ' + status + ' private even after interruption and refuses replay', async () => {
      const controller = new AbortController();
      await assert.rejects(commandSignal.run(controller.signal, () => reservation().start({}, noop, async () => {
        controller.abort();
        return deploy((status === 130 ? native : ok) + '\n', status);
      })), error => !String(error).includes(id));
      assert.deepEqual(readdirSync(dir()).sort(), ['candidate', 'options.json', 'unknown']);
      const file = join(dir(), 'candidate');
      assert.equal(readFileSync(file, 'utf8'), id);
      if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
      let calls = 0;
      await assert.rejects(reservation().start({}, noop, async () => { calls++; return id; }));
      await assert.rejects(reservation().resume(undefined, async () => { calls++; throw new Error(); }, noop));
      assert.equal(calls, 0);
      assert.deepEqual(readdirSync(dir()).sort(), ['candidate', 'options.json', 'unknown']);
    });
  }

  it('ignores successful and invalid child exits', () => {
    for (const status of [0, -1, 1.5]) {
      assert.doesNotThrow(() => UncertainReceipt.check({ stdout: ok, status, stderr: '' }));
    }
  });

  it('rejects inconsistent deployment results', () => {
    for (const fields of [{ done: true }, { files: ['file'] }, { status: 'Succeeded' }, { zipSize: -1 }]) {
      const stdout = JSON.stringify({ status: 0, result: { id, ...fields } });
      assert.doesNotThrow(() => UncertainReceipt.check({ stdout, status: 1, stderr: '' }));
    }
  });

  it('rejects mismatched package versions and invalid request statuses', () => {
    for (const fields of [{ SubscriberPackageVersionKey: '04t000000000002AAA' }, { Status: 'INVALID' }]) {
      const stdout = JSON.stringify({ status: 0, result: { Id: request, ...fields } });
      assert.doesNotThrow(() => UncertainReceipt.check({ stdout, status: 1, stderr: '' }, version));
    }
  });

  it('rejects mixed, duplicate, malformed, noisy, wrong-type and error receipts', async () => {
    const job = reservation();
    for (const raw of [native.replace(deployUrl, deployUrl.replace(id, other)), ok + ok, 'noise' + ok, ok + 'noise', '\uFEFF' + ok, ok.slice(0, -1), '',
      ok.replace(id, request), ok.replace(id, other), ok.replace(id, id + 'x'), ok.replace(id, 'invalid'),
      ok.replace('{"status"', '{"id":"' + other + '","status"'), ok.replace('{"id"', '{"jobId":"' + other + '","id"'),
      ok.replace('{"id"', '{"id":"' + id + '","id"'),
      ok.replace('{"id"', '{"id":"' + other + '","id"'), receipt([other]), receipt([{}]), ok.replace('status":0', 'status":1')]) {
      const probe = new AsyncJob(raw, 'start', value => value === id, root);
      await assert.rejects(probe.start({}, noop, () => deploy(raw)));
    }
    await assert.rejects(job.start({}, noop, () => deploy(ok, 1, other)));
    const paths = readdirSync(root, { recursive: true });
    assert.equal(paths.some(path => String(path).endsWith('candidate')), false);
    assert.equal(paths.some(path => String(path).endsWith('job')), false);
  });

  it('does not treat a timeout prefix as a completed receipt', async () => {
    const result = { stdout: ok, stderr: '', status: 1, incomplete: true };
    await assert.rejects(reservation().start({}, noop, async () => (await runDeployJson(['validate'], [], async () => result)).id));
    assert.deepEqual(readdirSync(dir()).sort(), ['options.json', 'unknown']);
  });

  it('keeps a full receipt from a signalled child incomplete and refuses replay', async function () {
    if (process.platform === 'win32') this.skip();
    const result = await runSilentCommand(process.execPath, ['-', ok], {
      input: "process.stdout.write(process.argv[2], () => process.kill(process.pid, 'SIGKILL'));",
    });
    assert.equal(result.stdout, ok);
    assert.equal(result.stderr, '');
    assert.equal(result.status, 1);
    let calls = 0;
    const attempt = () => reservation().start({}, noop, async () =>
      (await runDeployJson(['start', '--async'], [], async () => { calls++; return result; })).id);
    await assert.rejects(attempt());
    await assert.rejects(attempt());
    assert.equal(calls, 1);
    assert.deepEqual(readdirSync(dir()).sort(), ['options.json', 'unknown']);
    assert.equal(result.incomplete, true);
  });

  it('leaves a bound job intact when a second submission is attempted', async () => {
    await reservation().start({}, noop, () => deploy(ok, 0));
    let calls = 0;
    await assert.rejects(reservation().start({}, noop, async () => { calls++; return deploy(ok); }));
    assert.equal(calls, 0);
    assert.equal(readFileSync(join(dir(), 'job'), 'utf8'), id);
    assert.equal(existsSync(join(dir(), 'candidate')), false);
  });

  it('never replaces an existing hint or treats it as a job', async () => {
    await assert.rejects(reservation().start({}, noop, async () => {
      writeFileSync(join(dir(), 'candidate'), other);
      return deploy(ok);
    }));
    assert.deepEqual(readdirSync(dir()).sort(), ['candidate', 'options.json', 'unknown']);
    assert.equal(readFileSync(join(dir(), 'candidate'), 'utf8'), other);
    assert.equal(existsSync(join(dir(), 'job')), false);
  });

  it('keeps a package request private', async () => {
    const job = new AsyncJob('fixture', 'package:install', value => value === request, root);
    const stdout = JSON.stringify({ status: 0, result: { Id: request, SubscriberPackageVersionKey: version } });
    await assert.rejects(job.start({}, noop, async () =>
      (await submitPackageInstall('target', version, async () => ({ stdout, status: 1, stderr: '' }))).Id));
    assert.deepEqual(readdirSync(dir()).sort(), ['candidate', 'options.json', 'unknown']);
    assert.equal(readFileSync(join(dir(), 'candidate'), 'utf8'), request);
    assert.equal(existsSync(join(dir(), 'job')), false);
  });

  it('does not release a contradictory Smart no-op', async () => {
    const org: any = { getOrgId: () => 'fixture', getUsername: () => 'target' };
    const stdout = JSON.stringify({ status: 1, name: 'NothingToDeploy', message: 'empty', jobId: other });
    let calls = 0;
    const attempt = () => runSmartCheck(org, { async: true, check: true }, async plan => {
      plan.args = ['start'];
      plan.context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: true, started: 1 };
    }, noop, reservation(), async () => { calls++; return { stdout, status: 1, stderr: '' }; });
    await assert.rejects(attempt());
    await assert.rejects(attempt());
    assert.equal(calls, 1);
    assert.deepEqual(readdirSync(dir()).sort(), ['options.json', 'unknown']);
  });

  it('keeps a repeated split-step ID out of the second hint and refuses replay', async () => {
    const files = ['first', 'second'].map(name => join(root, name));
    for (const file of files) writeFileSync(file, 'fixture');
    const steps = smartSteps(files);
    const first = currentSmartStep(steps, other);
    try {
      await first.advance({}, async () => noop, () => deploy(ok, 0));
      const second = currentSmartStep(steps, other);
      assert.equal(second.id, id);
      let calls = 0;
      const attempt = () => second.advance({}, async () => noop, () => { calls++; return deploy(ok); });
      await assert.rejects(attempt());
      assert.equal(readFileSync(join(second.dir, '2'), 'utf8'), '');
      assert.equal(existsSync(join(second.dir, '2.candidate')), false);
      assert.throws(() => currentSmartStep(steps, other));
      await assert.rejects(attempt());
      assert.equal(calls, 1);
    } finally {
      rmSync(first.dir, { recursive: true, force: true });
    }
  });

  it('keeps Smart first submit and split step uncertain', async () => {
    const org: any = { getOrgId: () => 'fixture', getUsername: () => 'target' };
    await assert.rejects(runSmartCheck(org, { async: true, check: true }, async plan => {
      plan.args = ['start'];
      plan.context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: true, started: 1 };
    }, noop, reservation(), async () => ({ stdout: ok, status: 130, stderr: '' })));
    assert.deepEqual(readdirSync(dir()).sort(), ['candidate', 'options.json', 'unknown']);
    assert.equal(readFileSync(join(dir(), 'candidate'), 'utf8'), id);
    const manifest = join(root, 'manifest');
    writeFileSync(manifest, 'fixture');
    const steps = smartSteps([manifest]);
    const step = currentSmartStep(steps, other);
    try {
      await assert.rejects(step.advance({}, async () => noop, () => deploy(ok)));
      assert.deepEqual(readdirSync(step.dir).sort(), ['1', '1.candidate', 'paths']);
      assert.equal(readFileSync(join(step.dir, '1'), 'utf8'), '');
      assert.equal(readFileSync(join(step.dir, '1.candidate'), 'utf8'), id);
      assert.throws(() => currentSmartStep(steps, other));
      let calls = 0;
      await assert.rejects(step.advance({}, async () => noop, async () => { calls++; return id; }));
      assert.equal(calls, 0);
    } finally {
      rmSync(step.dir, { recursive: true, force: true });
    }
  });
});
