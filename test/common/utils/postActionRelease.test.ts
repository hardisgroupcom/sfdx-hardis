import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync, readFileSync, readdirSync, renameSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SfError } from '@salesforce/core';
import { BrowserAction } from '../../../src/common/actionsProvider/browserAction.js';
import { CommandAction } from '../../../src/common/actionsProvider/commandAction.js';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { resetExecutedDeploymentActions } from '../../../src/common/utils/deploymentActionsRegistry.js';
import { executePrePostCommands, resetActionOutputsRegistry } from '../../../src/common/utils/prePostCommandUtils.js';

async function waitForWriter(marker: string) {
  const deadline = Date.now() + 10000;
  while (!existsSync(marker)) {
    assert.ok(Date.now() < deadline, 'Detached writer did not signal ' + marker);
    await delay(25);
  }
}

describe('Post-deployment action reservation', () => {

  it('preserves a non-Error post-deploy rejection', async () => {
    const guard = GitProvider.assertGitRepositoryNotRefused;
    GitProvider.assertGitRepositoryNotRefused = async () => { throw 'refused'; };
    try {
      await assert.rejects(executePrePostCommands('commandsPostDeploy', { success: true, checkOnly: false }),
        reason => reason === 'refused');
    } finally {
      GitProvider.assertGitRepositoryNotRefused = guard;
    }
  });
  for (const scenario of ['repository', 'lookup', 'definition', 'dry run', 'interrupted', 'detached', 'delayed write', 'timeout', 'comment', 'draft', 'draft comment']) {
    const retained = ['interrupted', 'detached', 'delayed write', 'timeout', 'comment', 'draft comment'].includes(scenario);
    const draft = scenario.startsWith('draft');
    it((retained ? 'retains' : 'releases') + ' without replay after ' + scenario, async () => {
      const cwd = process.cwd();
      const env = process.env;
      const data = globalThis.pullRequestData;
      const git = {
        assertGitRepositoryNotRefused: GitProvider.assertGitRepositoryNotRefused,
        getInstance: GitProvider.getInstance,
        getPullRequestInfo: GitProvider.getPullRequestInfo,
        managePostPullRequestComment: GitProvider.managePostPullRequestComment,
      };
      const run = CommandAction.prototype.run;
      const apply = BrowserAction.prototype['applyWithBrowserforce'];
      const conn = globalThis.jsForceConn;
      const root = mkdtempSync(join(tmpdir(), 'post-action-'));
      try {
        process.chdir(root);
        if (draft) {
          mkdirSync('scripts/actions', { recursive: true });
          writeFileSync('scripts/actions/.sfdx-hardis.draft.yml', '{}');
        }
        process.env = { ...env, CI_COMMIT_REF_NAME: 'post-test', SFDX_HARDIS_DISABLE_DEPLOYMENT_ACTIONS: 'false' };
        globalThis.pullRequestData = {};
        const refusal = new Error('repository refused');
        let submissions = 0;
        let completions = 0;
        let comments = 0;
        let runs = 0;
        GitProvider.assertGitRepositoryNotRefused = async () => {
          if (scenario === 'repository') throw refusal;
        };
        GitProvider.getInstance = async () => {
          if (scenario === 'lookup') throw new Error('lookup rejected');
          return null;
        };
        GitProvider.getPullRequestInfo = async () => null;
        const commentError = new Error('comment interrupted');
        GitProvider.managePostPullRequestComment = async () => {
          comments++;
          if (scenario.endsWith('comment')) throw commentError;
        };
        globalThis.jsForceConn = { getUsername: () => 'target' } as typeof conn;
        BrowserAction.prototype['applyWithBrowserforce'] = async options => {
          runs++;
          assert.equal(options.dryRun, true);
          return { success: false, outputLines: ['check failed'] };
        };
        const delayed = scenario === 'delayed write';
        if (delayed) {
          writeFileSync('action.ts', `
            import { spawn } from 'node:child_process';
            import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
            if (process.argv[2] === 'child') {
              const deadline = Date.now() + 30000;
              process.on('exit', () => writeFileSync('exited', ''));
              const timer = setInterval(() => {
                if (existsSync('cancel') || Date.now() >= deadline) return clearInterval(timer);
                if (!existsSync('allow')) return;
                clearInterval(timer);
                appendFileSync('effects', 'committed');
              }, 20);
              writeFileSync('ready', '');
            } else {
              appendFileSync('attempts', 'started');
              const child = spawn(process.execPath, ['action.ts', 'child'], { detached: true, stdio: 'ignore' });
              child.unref();
              child.once('spawn', () => writeFileSync('pid', String(child.pid)));
              process.exitCode = 7;
            }
          `);
        } else CommandAction.prototype.run = async () => {
          runs++;
          if (scenario === 'interrupted') throw new Error('connection lost');
          if (scenario === 'detached') return { statusCode: 'success' };
          return { statusCode: 'failed', output: 'batch still running' };
        };
        const action = { preOrPost: 'commandsPostDeploy', context: 'all', runOnlyOnceByOrg: false };
        const invalid = { ...action, id: 'invalid', label: 'Missing command', type: 'command' };
        const extraCommands = ['definition', 'comment'].includes(scenario) ? [invalid] : [
          { ...action, id: 'first', label: 'First', type: scenario === 'dry run' ? 'browser' : 'command',
            command: delayed ? '"' + process.execPath + '" action.ts' : 'fixture', parameters: { setting: 'densitySettings', config: {} } },
          ...(scenario === 'detached' ? [invalid] : []),
        ];
        const job = new AsyncJob('target', scenario === 'dry run' ? 'validate' : 'start', id => /^job-[12]$/.test(id), root);
        const start = () => job.start({}, async () => {}, async () => 'job-' + ++submissions);
        const resume = () => job.resume('job-1', async id => ({ id, status: 'Succeeded', done: true, success: true }), async () => {
          completions++;
          await executePrePostCommands('commandsPostDeploy', { success: true, checkOnly: scenario === 'dry run', extraCommands });
        });
        await start();
        let pending = '';
        let token = '';
        if (delayed) {
          const reservations = readdirSync(root).map(name => join(root, name)).filter(dir => existsSync(join(dir, 'state.json')));
          assert.equal(reservations.length, 1);
          pending = reservations[0];
          token = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8')).token;
          assert.match(token, /^[a-f0-9-]{36}$/);
        }
        await assert.rejects(resume(), (error: Error) => {
          if (delayed) {
            assert.ok(error.message.includes('start job-1'));
            assert.ok(error.message.includes('moving ' + pending + ' aside'));
            assert.ok(error.message.includes('token ' + token));
            assert.doesNotMatch(error.message, /--resume/);
            assert.equal(existsSync('effects'), false);
          }
          if (scenario === 'repository') return error === refusal;
          if (scenario === 'comment') return error.cause === commentError;
          const original = retained ? error.cause : error;
          const message = draft ? (retained ? commentError.message : 'Draft commands file') :
            scenario === 'lookup' ? 'lookup rejected' : 'have failed';
          return original instanceof SfError && original.message.includes(message);
        });
        await assert.rejects(resume());
        if (retained) await assert.rejects(start());
        else assert.equal((await start()).id, 'job-2');
        assert.equal(submissions, retained ? 1 : 2);
        assert.equal(completions, 1);
        assert.equal(comments, ['repository', 'lookup'].includes(scenario) ? 0 : 1);
        if (delayed) {
          assert.equal(readFileSync('attempts', 'utf8'), 'started');
          const pid = Number(readFileSync('pid', 'utf8'));
          assert.ok(Number.isSafeInteger(pid) && pid > 0);
          await waitForWriter('ready');
          assert.equal(existsSync('exited'), false);
          process.kill(pid, 0);
          assert.equal(existsSync('effects'), false);
          writeFileSync('allow', '');
          // An orphan's PID can remain visible until the host reaps it.
          await waitForWriter('exited');
          assert.equal(readFileSync('effects', 'utf8'), 'committed');
          await assert.rejects(resume(), /Do not resubmit/);
          await assert.rejects(start(), /Do not resubmit/);
          assert.equal(readFileSync(join(pending, token, 'job'), 'utf8'), 'job-1');
          assert.equal(JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8')).token, token);
          renameSync(pending, pending + '.reconciled');
          await assert.rejects(resume(), /No matching job/);
          assert.equal((await start()).id, 'job-2');
          await assert.rejects(resume(), /No matching job/);
          let completed = 0;
          await job.resume('job-2', async id => ({ id, status: 'Succeeded', done: true, success: true }), async () => { completed++; });
          assert.equal(completed, 1);
          assert.equal(submissions, 2);
          assert.equal(completions, 1);
          assert.equal(readFileSync('attempts', 'utf8'), 'started');
          assert.equal(readFileSync('effects', 'utf8'), 'committed');
          return;
        }
        assert.equal(runs, draft || ['repository', 'lookup', 'definition', 'comment'].includes(scenario) ? 0 : 1);
      } finally {
        CommandAction.prototype.run = run;
        BrowserAction.prototype['applyWithBrowserforce'] = apply;
        globalThis.jsForceConn = conn;
        Object.assign(GitProvider, git);
        resetActionOutputsRegistry();
        resetExecutedDeploymentActions();
        globalThis.pullRequestData = data;
        process.env = env;
        process.chdir(cwd);
        try {
          if (existsSync(join(root, 'pid')) && !existsSync(join(root, 'exited'))) {
            writeFileSync(join(root, 'cancel'), '');
            await waitForWriter(join(root, 'exited'));
          }
        } finally {
          rmSync(root, { recursive: true, force: true, maxRetries: 5 });
        }
      }
    });
  }
});
