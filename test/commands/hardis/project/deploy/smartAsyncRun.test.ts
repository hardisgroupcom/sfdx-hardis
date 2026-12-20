import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Smart reads CI on import and updates process-wide Git, org and deployment state.
// Run the contracts once in a clean process even when other tests loaded Smart first.
if (process.env.SMART_RUN_FIXTURE !== '1') {
  it('runs the Smart async and resume contracts in an isolated CI checkout', function () {
    this.timeout(90000);
    // A check freezes its Pull Request scope for the lifetime of the CLI process.
    // Keep real deployments and the rejected action config out of subsequent checks.
    const deployment = 'real async deployment|resumed real deployment';
    const rejected = 'refuses async Smart when a Pull Request config reads action outputs';    for (const filter of [['--grep', deployment], ['--fgrep', rejected], ['--grep', deployment + '|' + rejected, '--invert']]) {
      const home = mkdtempSync(join(tmpdir(), 'smart-ci-'));
      try {
        const mocha = fileURLToPath(import.meta.resolve('mocha/bin/_mocha'));
        const child = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx/esm'), mocha, '--no-config', '--no-package', '--forbid-pending',
          '--fail-zero', ...filter, fileURLToPath(import.meta.url)], {
          timeout: 80000, encoding: 'utf8',
          env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, CI: 'true', SMART_RUN_FIXTURE: '1',
            SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true', NO_OPEN: 'true', SKIP_TECHNICAL_ORG: 'true' },
        });
        assert.ifError(child.error);
        assert.equal(child.status, 0, child.stdout + child.stderr);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    }
  });
} else {
  registerContracts();
}

function registerContracts() {
  describe('Smart run async and resume branch', function () {
    this.timeout(20000);
    const id = '0Af000000000001AAA';
    const orgId = '00D000000000001AAA';
    const username = 'target@example.invalid';
    let Smart: any, AsyncJob: any, GitProvider: any, t: any, getActionsPhaseScope: any, setActionsPhaseScope: any;
    let root: string, previousCwd: string;
    const saved: Record<string, any> = {};
    let calls: Record<string, any[]>;
    let startResult: any, resumeResult: any, resumeContext: any;

    const org: any = {
      getOrgId: () => orgId,
      getUsername: () => username,
      getConnection: () => ({ metadata: {}, userInfo: { organizationId: orgId } }),
    };

    const writeConfig = (yaml: string) => {
      mkdirSync(join(root, 'config'), { recursive: true });
      writeFileSync(join(root, 'config', '.sfdx-hardis.yml'), yaml);
    };

    const command = (flags: Record<string, any>) => {
      const self: any = Object.create(Smart.prototype);
      self.logs = [] as string[];
      self.ux = { log: (text: string) => self.logs.push(text) };
      self.parse = async () => ({ flags: { 'target-org': org, ...flags }, metadata: { flags: {} } });
      self.processDeployment = async (_flags: any, branch: any, user: string, plan: any) => {
        calls.process.push({ checkOnly: self.checkOnly, branch, user, plan: !!plan });
        if (plan) {
          plan.args = ['start'];
          plan.context = { testlevel: 'NoTestRun', testClasses: '', label: 'check', delta: true, started: Date.now() };
        }
        return { deployId: id };
      };
      self.completeDeployment = async (...args: any[]) => {
        calls.complete.push({ checkOnly: self.checkOnly, delta: self.delta, args });
      };
      return self;
    };

    // Success paths assert the absence of a rejection, so an unexpected throw is an assertion failure.
    const run = async (self: any) => {
      let result: any;
      await assert.doesNotReject(async () => { result = await Smart.prototype.run.call(self); });
      return result;
    };

    before(async () => {
      previousCwd = process.cwd();
      root = mkdtempSync(join(tmpdir(), 'smart-run-'));
      const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
      git('init', '-q', '-b', 'feature/run-contract');
      git('-c', 'user.email=a@example.invalid', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'init');
      process.chdir(root);
      process.env.SKIP_TECHNICAL_ORG = 'true';
      ({ default: Smart } = await import('../../../../../src/commands/hardis/project/deploy/smart.js'));
      ({ AsyncJob } = await import('../../../../../src/common/utils/asyncJob.js'));
      ({ GitProvider } = await import('../../../../../src/common/gitProvider/index.js'));
      ({ t } = await import('../../../../../src/common/utils/i18n.js'));
      ({ getActionsPhaseScope, setActionsPhaseScope } = await import('../../../../../src/common/utils/deploymentActionsPhaseUtils.js'));
      for (const k of ['start', 'resume']) saved[k] = AsyncJob.prototype[k];
      for (const k of ['getInstance', 'getPullRequestInfo', 'assertGitRepositoryNotRefused', 'managePostPullRequestComment']) saved[k] = GitProvider[k];
      AsyncJob.prototype.start = async function (options: any, prepare: () => Promise<void>) {
        calls.start.push(true);
        await prepare();
        calls.startContext.push(options.context);
        return startResult;
      };
      AsyncJob.prototype.resume = async function (_requested: any, _report: any, complete: any) {
        calls.resume.push(true);
        if (resumeContext) await complete({ id, status: 'Succeeded', success: true, done: true, details: { componentSuccesses: [] } }, { context: resumeContext });
        return resumeResult;
      };
      GitProvider.assertGitRepositoryNotRefused = async () => undefined;
      GitProvider.managePostPullRequestComment = async () => { calls.comment.push(true); };
      GitProvider.getInstance = async () => ({
        getPullRequestInfo: async () => ({ idStr: '42', idNumber: 42, sourceBranch: 'feature/run-contract', targetBranch: 'integration', description: '' }),
      });
      GitProvider.getPullRequestInfo = async () => {
        const stack = String(new Error().stack);
        calls.prInfo.push(stack.includes('buildCheckDeployCommitSummary') ? 'summary' : stack.includes('applyPromotionInheritedBehaviors') ? 'promotion' : 'other');
        return null;
      };
    });

    after(() => {
      if (AsyncJob) for (const k of ['start', 'resume']) AsyncJob.prototype[k] = saved[k];
      if (GitProvider) for (const k of ['getInstance', 'getPullRequestInfo', 'assertGitRepositoryNotRefused', 'managePostPullRequestComment']) GitProvider[k] = saved[k];
      process.chdir(previousCwd);
      rmSync(root, { recursive: true, force: true });
    });

    beforeEach(() => {
      calls = { process: [], complete: [], start: [], startContext: [], resume: [], prInfo: [], comment: [] };
      startResult = { id, status: 'Queued' };
      resumeResult = { id, status: 'Succeeded', done: true, success: true };
      resumeContext = undefined;
      writeConfig('projectName: contract\n');
      rmSync(join(root, 'scripts'), { recursive: true, force: true });
      rmSync(join(root, '.cache'), { recursive: true, force: true });
      setActionsPhaseScope('post-deploy', 'all');
      delete process.env.SFDX_HARDIS_DISABLE_DEPLOYMENT_ACTIONS;
    });

    it('submits an async check through the plan, logs the job and stays in check mode', async () => {
      const self = command({ async: true, check: true });
      const result = await run(self);
      assert.deepEqual(calls.process, [{ checkOnly: true, branch: 'feature/run-contract', user: username, plan: true }]);
      assert.equal(calls.resume.length, 0);
      assert.equal(result.deployId, id);
      assert.equal(result.deployStatus, 'Queued');
      assert.equal(self.logs.filter((l: string) => l.includes(id + ' Queued')).length, 1);
      assert.equal(self.logs.filter((l: string) => l.includes(t('asyncJobPending'))).length, 0);
    });

    it('forces check mode for an async agent run before preparing the plan', async () => {
      const self = command({ async: true, agent: true });
      await run(self);
      assert.equal(calls.process.length, 1);
      assert.equal(calls.process[0].checkOnly, true);
      assert.equal(calls.process[0].plan, true);
    });

    it('submits a real async deployment out of check mode', async () => {
      const self = command({ async: true });
      await run(self);
      assert.equal(calls.resume.length, 0);
      assert.equal(calls.process.length, 1);
      assert.equal(calls.process[0].checkOnly, false);
    });

    it('refuses async Smart when post-deploy commands read action outputs', async () => {
      writeConfig('projectName: contract\ncommandsPostDeploy:\n  - id: a\n    label: a\n    command: echo ${{ actions.b.output }}\n');
      await assert.rejects(Smart.prototype.run.call(command({ async: true, check: true })), { message: t('asyncSmartUnsupported') });
      assert.equal(calls.start.length, 0);
    });

    it('allows action outputs when deployment actions are disabled', async () => {
      writeConfig('projectName: contract\ndisableDeploymentActions: true\ncommandsPostDeploy:\n  - id: a\n    label: a\n    command: echo ${{ actions.b.output }}\n');
      const result = await run(command({ async: true, check: true }));
      assert.equal(result.deployId, id);
      assert.equal(calls.start.length, 1);
    });

    it('refuses async Smart when a Pull Request config reads action outputs', async () => {
      mkdirSync(join(root, 'scripts', 'actions'), { recursive: true });
      writeFileSync(join(root, 'scripts', 'actions', '.sfdx-hardis.42.yml'),
        'commandsPostDeploy:\n  - id: a\n    label: a\n    command: echo ${{ actions.b.output }}\n');
      await assert.rejects(Smart.prototype.run.call(command({ async: true, check: true })), { message: t('asyncSmartUnsupported') });
      assert.equal(calls.start.length, 0);
    });

    it('resumes in check mode without preparing a plan and logs the recovery command', async () => {
      resumeResult = { id, status: 'InProgress', done: false, success: null, recoveryCommand: 'sf resume-contract' };
      const self = command({ resume: true });
      const result = await run(self);
      assert.equal(calls.process.length, 0);
      assert.equal(calls.resume.length, 1);
      assert.equal(self.checkOnly, true);
      assert.equal(result.recoveryCommand, 'sf resume-contract');
      assert.equal(self.logs.filter((l: string) => l.includes(t('asyncJobPending') + ' sf resume-contract')).length, 1);
      assert.equal(self.logs.filter((l: string) => l.includes(id + ' InProgress')).length, 1);
    });

    it('completes a resumed check: check mode, commit summary, no deployment completion', async () => {
      resumeContext = { testlevel: 'NoTestRun', testClasses: '', label: 'check', delta: true, started: Date.now(), config: 'x' };
      const self = command({ resume: true });
      self.delta = false;
      await run(self);
      assert.equal(self.checkOnly, true);
      assert.equal(calls.complete.length, 0);
      assert.equal(self.delta, false);
      assert.ok(calls.prInfo.includes('summary'), 'the commit summary reads the Pull Request');
      assert.equal(getActionsPhaseScope('post-deploy'), 'all');
    });

    it('completes a resumed real deployment: real mode, delta, no release, completion once', async () => {
      resumeContext = { testlevel: 'NoTestRun', testClasses: '', label: 'deploy', delta: true, started: Date.now(),
        real: true, revision: 'r', quick: false };
      const self = command({ resume: true });
      self.delta = false;
      await run(self);
      assert.equal(self.checkOnly, false);
      assert.equal(calls.prInfo.filter(c => c === 'summary').length, 0, 'a real completion builds no check commit summary');
      assert.equal(calls.complete.length, 1);
      assert.equal(calls.complete[0].checkOnly, false);
      assert.equal(calls.complete[0].delta, true);
      const [branch, user, quick, , deferred, release, tag] = calls.complete[0].args;
      assert.deepEqual([branch, user, quick, deferred, release, tag], ['feature/run-contract', username, false, true, false, false]);
    });

    it('applies the promotion inherited behaviors when completing a resumed real deployment', async () => {
      writeConfig('projectName: contract\nenablePromotionBranches: true\n');
      resumeContext = { testlevel: 'NoTestRun', testClasses: '', label: 'deploy', delta: true, started: Date.now(),
        real: true, revision: 'r', quick: false };
      await run(command({ resume: true }));
      assert.equal(calls.prInfo.filter(c => c === 'promotion').length, 1);
      assert.equal(calls.complete.length, 1);
    });

    it('applies skip-post from the saved context to the post-deploy phase', async () => {
      resumeContext = { testlevel: 'NoTestRun', testClasses: '', label: 'check', delta: true, started: Date.now(), config: 'x', skipPost: true };
      await run(command({ resume: true }));
      assert.equal(getActionsPhaseScope('post-deploy'), 'none');
    });

    it('tracks resumed simulations in CI by releasing the running-simulation marker', async () => {
      const marker = join(root, '.cache', 'sfdx-hardis', 'running-deployment-simulation-' + orgId.slice(0, 15) + '-' + id + '.json');
      mkdirSync(join(root, '.cache', 'sfdx-hardis'), { recursive: true });
      writeFileSync(marker, JSON.stringify({ jobId: id, targetUsername: username, orgId: orgId.slice(0, 15), dryRun: true }));
      resumeContext = { testlevel: 'NoTestRun', testClasses: '', label: 'check', delta: true, started: Date.now(), config: 'x' };
      await run(command({ resume: true }));
      assert.equal(existsSync(marker), false);
    });
  });
}
