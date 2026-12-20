import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { t } from '../../../src/common/utils/i18n.js';

const id = '0Af000000000001AAA';
const other = '0Af000000000002AAA';
const monitoring = process.argv[2] === 'foreground-monitor';

function deploy(root: string, flags = {}) {
  // Persist every transport call and hook, including those made just before process exit.
  const record = (event: string) => appendFileSync(join(root, 'events'), event + '\n');
  const metadata = {
    cancelDeploy: async () => record('cancel'),
    checkDeployStatus: async (requested: string) => {
      record('check ' + requested);
      if (monitoring) {
        // Let the pending response reach the wait loop before signalling the parent.
        setImmediate(() => process.send?.('pending'));
        return { id: requested, checkOnly: false, done: false, success: false, status: 'InProgress' };
      }
      return { id: requested, checkOnly: false, done: true, success: true, status: 'Succeeded' };
    },
  };
  const org = {
    getOrgId: () => '00D000000000001AAA',
    getUsername: () => 'fixture@example.invalid',
    tracksSource: async () => false,
    getConnection: () => ({ metadata }),
  };
  return runAsyncDeploy({ argv: [] } as any, 'start', { 'target-org': org, ...flags },
    new AsyncJob<any>(org.getOrgId().slice(0, 15), 'start', value => value === id || value === other, root),
    async args => {
      record(args.join(' '));
      return { id };
    }, {
      emitDeploymentStartEvent: async () => record('begin'),
      executePrePostCommands: async phase => record(phase),
      buildCheckDeployCommitSummary: async () => record('summary'),
      setPullRequestData: data => record(data.status),
      emitSalesforceRunEvent: async (_, event) => record(event.status),
      checkDeploymentOrgCoverage: async () => record('coverage'),
      comment: async () => record('comment'),
      handlePostDeploymentNotifications: async () => record('notify'),
    }, async args => {
      record(args.join(' '));
      return { status: 0, stdout: '', stderr: '' };
    });
}

if (monitoring) {
  await deploy(process.argv[3]);
} else {
  describe('foreground deployment interruption', () => {
    it('preserves the accepted job across SIGINT and completes it once in another process', async function () {
      this.timeout(60000);
      const root = mkdtempSync(join(tmpdir(), 'foreground-deploy-'));
      const previous = process.exitCode;
      const priorData = globalThis.pullRequestData;
      const child = fork(new URL(import.meta.url), ['foreground-monitor', root], {
        execArgv: ['--import=tsx/esm'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      });
      const exited = once(child, 'exit');
      try {
        const pending = once(child, 'message', { signal: AbortSignal.timeout(30000) });
        assert.equal((await Promise.race([pending, exited]))[0], 'pending');
        assert.ok(child.kill('SIGINT'));
        assert.deepEqual(await exited, [null, 'SIGINT']);

        globalThis.pullRequestData = {};
        await assert.rejects(deploy(root), { message: t('asyncJobPending') + ' start ' + id });
        await assert.rejects(deploy(root, { resume: true, 'job-id': other }), { message: t('asyncJobMissing') });
        const resume = () => deploy(root, { resume: true, 'job-id': id });
        const result = await resume();
        assert.equal(result.deployId, id);
        assert.equal(result.success, true);
        await assert.rejects(resume(), { message: t('asyncJobMissing') });
        assert.deepEqual(readFileSync(join(root, 'events'), 'utf8').trim().split('\n'), [
          'begin', 'commandsPreDeploy', 'start --async --target-org fixture@example.invalid', 'check ' + id,
          'check ' + id, 'valid', 'success', 'commandsPostDeploy', 'comment', 'notify',
        ]);
      } finally {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        await exited;
        process.exitCode = previous;
        globalThis.pullRequestData = priorData;
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
}
