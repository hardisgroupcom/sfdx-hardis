import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs, { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { hostname } from 'node:os';
import { join } from 'node:path';
import sinon from 'sinon';
import { setupTmpDir } from './actionTestHelper.js';
import { prepareQuickActions } from '../../../src/common/utils/deployUtils.js';
import { ReplacementFileBackup, restoreLeftoverReplacementFiles } from '../../../src/common/replacementRules/engine/fileBackup.js';
import { deployJob, QuickRejected, quickSubmission, quickValidationId, reserveOrg, trySmartQuickDeploy } from '../../../src/common/utils/deployJob.js';
import { cancelRunningDeploymentSimulation, RUNNING_DEPLOYMENT_SIMULATION_FILE } from '../../../src/common/utils/deployCancelUtils.js';

const first = '0Af000000000001AAA';
const second = '0Af000000000002AAA';
const org = (id: string, done = false) => ({
  getOrgId: () => id,
  getConnection: () => ({ metadata: { checkDeployStatus: async (job: string) => ({ id: job, done, status: done ? 'Succeeded' : 'Pending' }) } }) as any,
});
const report = (id: string, changes = {}) => ({
  status: 0, stderr: '', stdout: JSON.stringify({ status: 0, result: { id, checkOnly: true, done: true, success: true, status: 'Succeeded', ...changes } }),
});
async function fixture(id = first) {
  const reservation = await reserveOrg(org(id), 'owners');
  return {
    reservation, check: true, username: id + '@example.invalid', wait: 1, progress: () => {},
    submit: async () => ({ status: 0, result: { id, done: false } }),
  };
}

async function interruptedSimulation() {
  const job = await fixture();
  await assert.rejects(deployJob({ ...job, simulation: true }, async () => { throw new Error('offline'); }), /offline/);
  return job;
}

async function deploy(id: string) {
  const job = await fixture(id);
  using reservation = job.reservation;
  return await deployJob({
    ...job, reservation, simulation: true,
    prepare: async () => {
      assert.equal(readFileSync('source', 'utf8'), 'original');
      writeFileSync('source', id);
    },
    submit: async () => {
      assert.equal(readFileSync('source', 'utf8'), id);
      return job.submit();
    },
    restore: async () => { writeFileSync('source', 'original'); },
  }, async (_, args) => {
    assert.equal(readFileSync('source', 'utf8'), 'original');
    assert.deepEqual(args.slice(2, 7), ['report', '--target-org', job.username, '--job-id', id]);
    if (id === first) {
      process.send!('pending');
      await once(process, 'message');
    }
    return report(id);
  });
}

if (process.argv[2] === 'deploy-worker') {
  process.chdir(process.argv[3]);
  await deploy(first);
  process.disconnect!();
} else {
  describe('foreground Salesforce deployments', () => {
    const cwd = process.cwd();
    const { getDir } = setupTmpDir(`deploy-job-${process.pid}`);
    beforeEach(() => writeFileSync('source', 'original'));

    it('polls with sf.exe when it is the only Salesforce CLI on the Windows PATH', async () => {
      const bin = join(getDir(), 'bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'sf.exe'), '');
      writeFileSync('sf.cmd', '');
      const sandbox = sinon.createSandbox();
      try {
        sandbox.stub(process, 'platform').value('win32');
        sandbox.stub(process, 'env').value({ ...process.env, PATH: bin, PATHEXT: '.cmd;.exe' });
        const run = sandbox.stub().resolves(report(first));
        await deployJob({ ...await fixture(), reportArgs: ['--results-dir', '100% coverage'] }, run);
        sinon.assert.calledOnce(run);
        assert.equal(run.firstCall.args[0], join(bin, 'sf.exe'));
      } finally {
        sandbox.restore();
      }
    });

    it('rejects an unsupported sf.cmd results path before submission', async () => {
      const sandbox = sinon.createSandbox();
      try {
        sandbox.stub(process, 'platform').value('win32');
        sandbox.stub(process, 'env').value({ ...process.env, PATH: getDir(), PATHEXT: '.cmd' });
        const job = await fixture();
        const submit = sandbox.spy(job, 'submit');
        await assert.rejects(deployJob({ ...job, reportArgs: ['--results-dir', '100% coverage'] },
          sandbox.stub().resolves(report(first))), /Refused argument/);
        sinon.assert.notCalled(submit);
      } finally {
        sandbox.restore();
      }
    });

    it('releases restored sources to another org during polling but rejects an alias of the first org', async function () {
      this.timeout(30000);
      const worker = fork(new URL(import.meta.url), ['deploy-worker', getDir()], { cwd, execArgv: ['--import=tsx/esm'] });
      const exit = once(worker, 'exit');
      try {
        assert.equal((await Promise.race([once(worker, 'message'), exit]))[0], 'pending');
        await assert.rejects(reserveOrg(org(first.slice(0, 15)), 'owners'), /reserved/);
        assert.equal((await deploy(second)).result.id, second);
        assert.equal(worker.connected, true);
        worker.send('finish');
        assert.equal((await exit)[0], 0);
      } finally {
        if (worker.exitCode === null) worker.kill();
        await exit;
      }
    });

    it('cancels only matching simulations for the current job', async () => {
      const job = await interruptedSimulation();
      const path = RUNNING_DEPLOYMENT_SIMULATION_FILE;
      writeFileSync(path + '.' + second, JSON.stringify({ jobId: second, dryRun: true, targetUsername: 'second' }));
      writeFileSync(path + '.other.' + first, readFileSync(path + '.' + first));
      const calls: string[] = [];
      const outcome = await cancelRunningDeploymentSimulation(null, { execSfdxJsonFn: async command => {
        if (command.includes('deploy cancel')) calls.push(command);
        const id = command.includes(first) ? first : second;
        return { status: 0, result: { id, checkOnly: id === first, done: false } };
      } });
      assert.equal(outcome.status, 'failed');
      assert.equal(outcome.jobId, second);
      assert.ok(existsSync(path + '.' + second));
      assert.ok(!existsSync(path + '.' + first));
      assert.equal(calls.length, 1);
      assert.ok(calls[0].includes(first) && calls[0].includes(job.username));
    });

    it('retains a verified simulation when cancellation fails', async () => {
      await interruptedSimulation();
      const result = await cancelRunningDeploymentSimulation(null, { execSfdxJsonFn: async command =>
        command.includes('deploy cancel') ? { status: 1 } : { status: 0, result: { id: first, checkOnly: true, status: 'InProgress' } },
      });
      assert.equal(result.status, 'failed');
      assert.ok(existsSync(RUNNING_DEPLOYMENT_SIMULATION_FILE + '.' + first));
    });

    it('rejects missing and malformed validation IDs before submission', () => {
      for (const id of [undefined, 'invalid']) assert.throws(() => quickValidationId('user', id));
      assert.throws(() => quickValidationId('missing@example.invalid', undefined, true));
    });

    it('packages real Quick Actions after the calculated main manifest', async () => {
      mkdirSync('force-app/quickActions', { recursive: true });
      const file = 'force-app/quickActions/Item__c.Action.quickAction-meta.xml';
      writeFileSync(file, 'original');
      const plan = [{ isMainPackage: true }, { isMainPackage: false }];
      for (const step of plan) {
        const backup = new ReplacementFileBackup();
        try {
          await prepareQuickActions(backup, plan, step);
          assert.equal(readFileSync(file, 'utf8').includes('NoQuickAction'), step.isMainPackage);
        } finally {
          backup.restore();
        }
      }
      assert.equal(readFileSync(file, 'utf8'), 'original');
    });

    it('recovers only the files left unresolved after a partial restore', async () => {
      const backup = new ReplacementFileBackup();
      writeFileSync('other', 'saved');
      await backup.backupFile('source');
      await backup.backupFile('other');
      rmSync('other');
      mkdirSync('other');
      assert.equal(backup.restore(), 1);
      writeFileSync('source', 'later edit');
      rmSync('other', { recursive: true });
      assert.equal(restoreLeftoverReplacementFiles(), 1);
      assert.equal(readFileSync('other', 'utf8'), 'saved');
      assert.equal(readFileSync('source', 'utf8'), 'later edit');
    });

    it('releases the packaging lock if writing its owner fails before submission', async () => {
      const job = await fixture();
      const submit = sinon.spy(job.submit);
      const failure = new Error('owner write failed');
      const write = sinon.stub(fs, 'writeFileSync').callThrough();
      write.withArgs(join(process.cwd(), '.cache', 'sfdx-hardis', 'packaging', 'owner.json')).throws(failure);
      try {
        syncBuiltinESMExports();
        await assert.rejects(deployJob({ ...job, submit }, async () => report(first)), error => error === failure);
      } finally {
        write.restore();
        syncBuiltinESMExports();
      }
      assert.equal(submit.called, false);
      assert.equal(existsSync('.cache/sfdx-hardis/packaging'), false);
    });

    it('retains a dead owner lock with recovery guidance', async () => {
      const lock = '.cache/sfdx-hardis/packaging';
      mkdirSync(lock, { recursive: true });
      writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: 2147483647 }));
      await assert.rejects(deployJob(await fixture()), /Verify the owner/);
      assert.ok(existsSync(lock));
    });

    it('releases local CLI rejections and refuses to replay an unconfirmed Quick Deploy', async () => {
      const job = await fixture();
      const rejection = { code: 1, stdout: JSON.stringify({ status: 1, name: 'NothingToDeploy' }) };
      await assert.rejects(deployJob({ ...job, submit: async () => { throw rejection; } }));
      job.reservation[Symbol.dispose]();
      for (const errorCode of ['sf:INVALID_CROSS_REFERENCE_KEY', 'ECONNRESET']) {
        const retry = await fixture();
        const submit = () => quickSubmission({ deployRecentValidation: async () => { throw Object.assign(new Error(), { errorCode }); } }, first);
        await assert.rejects(deployJob({ ...retry, submit }), error => (error instanceof QuickRejected) === errorCode.startsWith('sf:'));
        retry.reservation[Symbol.dispose]();
      }
      await assert.rejects(fixture(), /reserved/);
    });

    it('retries only a matching terminal failure and waits for the new ID', async () => {
      const ids = [first, second];
      const result = await deployJob({
        ...await fixture(), retry: { retryStringConstraint: 'Failed' },
        submit: async () => ({ status: 0, result: { id: ids.shift() } }),
      }, async (_, args) => args.includes(first) ? report(first, { status: 'Failed', success: false }) : report(second));
      assert.equal(result.result.id, second);
      assert.equal(ids.length, 0);
    });

    it('permits retry after preparation failure and blocks an uncertain submission', async () => {
      const job = await fixture();
      await assert.rejects(deployJob({ ...job, prepare: async () => { throw new Error('prepare'); } }), /prepare/);
      job.reservation[Symbol.dispose]();
      const retry = await fixture();
      await assert.rejects(deployJob({ ...retry, submit: async () => { throw new Error('disconnect'); } }), /disconnect/);
      retry.reservation[Symbol.dispose]();
      await assert.rejects(fixture(), /reserved/);
    });

    it('keeps a detached job reserved until an exact terminal status is observed', async () => {
      const job = await fixture();
      const result = await deployJob({ ...job, detached: true }, async () => assert.fail('unexpected report'));
      assert.equal(result.result.done, false);
      job.reservation[Symbol.dispose]();
      await assert.rejects(fixture(), /reserved/);
      (await reserveOrg(org(first, true), 'owners'))[Symbol.dispose]();
    });

    it('does not poll or release a dirty checkout when restoration fails', async () => {
      const job = await fixture();
      await assert.rejects(deployJob({ ...job, restore: async () => { throw new Error('dirty'); } },
        async () => assert.fail('unexpected report')), /dirty/);
      assert.throws(() => writeFileSync('.cache/sfdx-hardis/packaging', 'unsafe', { flag: 'wx' }));
    });

    for (const changes of [{ id: second }, { checkOnly: false }, { status: 'Canceled' }, { status: 'SucceededPartial' }, { success: false }]) {
      it('rejects ' + JSON.stringify(changes) + ' without replay', async () => {
        const job = await fixture();
        let submissions = 0;
        await assert.rejects(deployJob({ ...job, retry: { retryMaxAttempts: 1 }, submit: async () => { submissions++; return job.submit(); } }, async () => report(first, changes)));
        assert.equal(submissions, 1);
      });
    }

    it('allows one normal submission only after the exact Quick Deploy has failed', async () => {
      const job = { ...await fixture(), check: false };
      const calls: string[] = [];
      const quick = await trySmartQuickDeploy({
        ...job, submit: () => quickSubmission({ deployRecentValidation: async () => { calls.push('quick'); return second; } }, '0Af000000000003AAA'),
      }, async () => report(second, { checkOnly: false, status: 'Failed', success: false }));
      if (quick === null) await deployJob({
        ...job, submit: async () => { calls.push('start'); return job.submit(); },
      }, async () => report(first, { checkOnly: false }));
      assert.deepEqual(calls, ['quick', 'start']);
    });

    it('does not fall back on cancellation, mismatched reports, timeout or uncertain submission', async () => {
      const job = { ...await fixture(), check: false };
      for (const changes of [{ status: 'Canceled' }, { id: second }, { checkOnly: true }]) {
        await assert.rejects(trySmartQuickDeploy(job, async () =>
          report(first, { checkOnly: false, status: 'Failed', success: false, ...changes })));
      }
      await assert.rejects(trySmartQuickDeploy(job, async () => { throw Object.assign(new Error('timeout'), { code: 69 }); }), /timeout/);
      await assert.rejects(trySmartQuickDeploy({ ...job, submit: async () => { throw new Error('offline'); } }), /offline/);
    });

    it('uses the new Quick Deploy ID for reporting and holds the org through post-actions', async () => {
      const job = await fixture();
      const result = await deployJob({ ...job, check: false, submit: () => quickSubmission({
        deployRecentValidation: async ({ id }) => { assert.equal(id, first); return second; },
      }, first) }, async (_, args) => {
        assert.ok(args.includes(second) && !args.includes(first));
        return report(second, { checkOnly: false });
      });
      assert.equal(result.result.success, true);
      await assert.rejects(fixture(), /reserved/);
      job.reservation[Symbol.dispose]();
      (await fixture()).reservation[Symbol.dispose]();
    });
  });
}
