import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Smart reads CI on import and updates process-wide Git, org and deployment state.
// Run the contracts once in a clean process even when other tests loaded Smart first.
if (process.env.SMART_PROCESS_FIXTURE !== '1') {
  it('runs the Smart foreground and preparation contracts in an isolated CI checkout', function () {
    this.timeout(90000);
    const home = mkdtempSync(join(tmpdir(), 'smart-process-ci-'));
    try {
      const mocha = fileURLToPath(import.meta.resolve('mocha/bin/_mocha'));
      const child = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx/esm'), mocha, '--no-config', '--no-package', '--forbid-pending',
        '--fail-zero', fileURLToPath(import.meta.url)], {
        timeout: 80000, encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, CI: 'true', SMART_PROCESS_FIXTURE: '1',
          SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true', NO_OPEN: 'true', SKIP_TECHNICAL_ORG: 'true' },
      });
      assert.ifError(child.error);
      assert.equal(child.status, 0, child.stdout + child.stderr);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
} else {
  registerContracts();
}

function registerContracts() {
  describe('Smart processDeployment and synchronous check branch', function () {
    this.timeout(20000);
    const id = '0Af000000000001AAA';
    const orgId = '00D000000000001AAA';
    const username = 'target@example.invalid';
    const branch = 'feature/process-contract';
    let Smart: any, AsyncJob: any, GitProvider: any, FlowDeletionHandler: any, t: any;
    let root: string, previousCwd: string;
    const saved: Record<string, any> = {};
    let savedGetter: PropertyDescriptor | undefined;
    let calls: Record<string, any[]>;
    let postDeletions: boolean, movePre: boolean, current: any, startContext: any;

    const org: any = {
      getOrgId: () => orgId,
      getUsername: () => username,
      getConnection: () => ({ metadata: {}, userInfo: { organizationId: orgId } }),
    };

    // Success paths assert the absence of a rejection, so an unexpected throw is an assertion failure.
    const settle = async (work: () => Promise<any>) => {
      let result: any;
      await assert.doesNotReject(async () => { result = await work(); });
      return result;
    };

    const runCommand = (flags: Record<string, any>) => {
      const self: any = Object.create(Smart.prototype);
      self.logs = [] as string[];
      self.ux = { log: (text: string) => self.logs.push(text) };
      self.parse = async () => ({ flags: { 'target-org': org, ...flags }, metadata: { flags: {} } });
      self.processDeployment = async (_flags: any, b: any, user: string, plan: any) => {
        calls.process.push({ checkOnly: self.checkOnly, branch: b, user, plan: !!plan });
        if (plan) {
          plan.args = ['start'];
          plan.context = { testlevel: 'NoTestRun', testClasses: '', label: 'check', delta: true, started: Date.now() };
          plan.finish = async (report: any) => 'formatted ' + report.status;
        }
        return { orgId, deployId: null };
      };
      return self;
    };

    // A processDeployment receiver: every instance step it calls is recorded, the module calls are real.
    const receiver = (checkOnly: boolean, configInfo: any = {}) => {
      const self: any = Object.create(Smart.prototype);
      current = self;
      self.logs = [] as string[];
      self.ux = { log: (text: string) => self.logs.push(text) };
      Object.assign(self, { checkOnly, configInfo, actionsOnlyPhase: null, debugMode: false, delta: false,
        metadataDeploymentSkipped: false, targetOrg: org, testLevel: 'NoTestRun' });
      self.smartDeployOptions = { targetUsername: username, conn: { getUsername: () => username }, testClasses: '',
        preDestructiveChanges: 'pre.xml' };
      self.initTestLevelAndTestClasses = async () => undefined;
      self.handlePackages = async (user: string) => calls.packages.push(user);
      self.initPackageXmlAndDestructiveChanges = async (packageXml: any, user: string) => {
        calls.packageXml.push([packageXml, user]);
        self.packageXmlFile = join(root, 'missing-package.xml');
      };
      self.handleMetadataChangesSkip = async (b: any, agent: any) => {
        calls.skip.push([b, agent]);
        self.smartDeployOptions.skipMetadataDeployment = { reason: 'contract' };
      };
      self.handleDeltaDeployment = async (delta: any, user: string, b: any) => calls.delta.push([delta, user, b]);
      self.setAdditionalOptions = async () => undefined;
      self.applyPluginTestSelection = async () => undefined;
      self.completeDeployment = async (...args: any[]) => calls.complete.push(args);
      return self;
    };

    const process_ = (self: any, flags: Record<string, any>, plan?: any) =>
      Smart.prototype.processDeployment.call(self, flags, branch, username, plan);

    before(async () => {
      previousCwd = process.cwd();
      root = mkdtempSync(join(tmpdir(), 'smart-process-'));
      const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
      git('init', '-q', '-b', branch);
      git('-c', 'user.email=a@example.invalid', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'init');
      mkdirSync(join(root, 'config'), { recursive: true });
      writeFileSync(join(root, 'config', '.sfdx-hardis.yml'), 'projectName: contract\n');
      process.chdir(root);
      process.env.SKIP_TECHNICAL_ORG = 'true';
      ({ default: Smart } = await import('../../../../../src/commands/hardis/project/deploy/smart.js'));
      ({ AsyncJob } = await import('../../../../../src/common/utils/asyncJob.js'));
      ({ GitProvider } = await import('../../../../../src/common/gitProvider/index.js'));
      ({ FlowDeletionHandler } = await import('../../../../../src/common/utils/flowDeletionHandler.js'));
      ({ t } = await import('../../../../../src/common/utils/i18n.js'));
      for (const k of ['start', 'resume']) saved[k] = AsyncJob.prototype[k];
      for (const k of ['prepare', 'execute']) saved['flow' + k] = FlowDeletionHandler.prototype[k];
      for (const k of ['getInstance', 'getPullRequestInfo', 'assertGitRepositoryNotRefused', 'managePostPullRequestComment']) saved[k] = GitProvider[k];
      savedGetter = Object.getOwnPropertyDescriptor(FlowDeletionHandler.prototype, 'hasPostDeployDeletions');
      AsyncJob.prototype.start = async function (options: any, prepare: () => Promise<void>) {
        calls.start.push(true);
        await prepare();
        startContext = options.context;
        return { id, status: 'Queued' };
      };
      AsyncJob.prototype.resume = async function (_requested: any, _report: any, complete: any) {
        calls.resume.push(true);
        await complete({ id, status: 'Succeeded', success: true, done: true, details: { componentSuccesses: [] } }, { context: startContext });
        return { id, status: 'Succeeded', done: true, success: true };
      };
      FlowDeletionHandler.prototype.prepare = async function () {
        calls.flow.push('prepare');
        if (movePre) current.smartDeployOptions.preDestructiveChanges = 'moved.xml';
      };
      FlowDeletionHandler.prototype.execute = async function (phase: string) { calls.flow.push(phase); };
      Object.defineProperty(FlowDeletionHandler.prototype, 'hasPostDeployDeletions', { configurable: true, get: () => postDeletions });
      GitProvider.assertGitRepositoryNotRefused = async () => undefined;
      GitProvider.managePostPullRequestComment = async () => { calls.comment.push(true); };
      GitProvider.getInstance = async () => null;
      GitProvider.getPullRequestInfo = async () => null;
    });

    after(() => {
      if (AsyncJob) for (const k of ['start', 'resume']) AsyncJob.prototype[k] = saved[k];
      if (FlowDeletionHandler) {
        for (const k of ['prepare', 'execute']) FlowDeletionHandler.prototype[k] = saved['flow' + k];
        if (savedGetter) Object.defineProperty(FlowDeletionHandler.prototype, 'hasPostDeployDeletions', savedGetter);
      }
      if (GitProvider) for (const k of ['getInstance', 'getPullRequestInfo', 'assertGitRepositoryNotRefused', 'managePostPullRequestComment']) GitProvider[k] = saved[k];
      process.chdir(previousCwd);
      rmSync(root, { recursive: true, force: true });
    });

    beforeEach(() => {
      calls = { process: [], start: [], resume: [], packages: [], packageXml: [], skip: [], delta: [], complete: [], flow: [], comment: [] };
      postDeletions = false;
      movePre = false;
      startContext = undefined;
      rmSync(join(root, '.cache'), { recursive: true, force: true });
      delete process.env.SFDX_DEPLOY_DEV_DEBUG;
    });

    describe('run() synchronous check branch', () => {
      it('validates a check through a saved plan and returns the formatted report', async () => {
        const result = await settle(() => Smart.prototype.run.call(runCommand({ check: true })));
        assert.deepEqual(calls.process, [{ checkOnly: true, branch, user: username, plan: true }]);
        assert.equal(calls.start.length, 1);
        assert.equal(calls.resume.length, 1);
        assert.deepEqual(result, { orgId, deployId: id, deployStatus: 'Succeeded', outputString: 'formatted Succeeded' });
      });

      it('deploys a real synchronous run directly, without a plan or a job', async () => {
        await settle(() => Smart.prototype.run.call(runCommand({})));
        assert.deepEqual(calls.process, [{ checkOnly: false, branch, user: username, plan: false }]);
        assert.equal(calls.start.length + calls.resume.length, 0);
      });

      it('keeps the direct path for a check when SFDX_DEPLOY_DEV_DEBUG is set', async () => {
        process.env.SFDX_DEPLOY_DEV_DEBUG = 'true';
        await settle(() => Smart.prototype.run.call(runCommand({ check: true })));
        assert.deepEqual(calls.process, [{ checkOnly: true, branch, user: username, plan: false }]);
        assert.equal(calls.start.length, 0);
      });

      it('releases the CI running-simulation marker when the check completes', async () => {
        const marker = join(root, '.cache', 'sfdx-hardis', 'running-deployment-simulation-' + orgId.slice(0, 15) + '-' + id + '.json');
        mkdirSync(join(root, '.cache', 'sfdx-hardis'), { recursive: true });
        writeFileSync(marker, JSON.stringify({ jobId: id, targetUsername: username, orgId: orgId.slice(0, 15), dryRun: true }));
        await settle(() => Smart.prototype.run.call(runCommand({ check: true })));
        assert.equal(existsSync(marker), false);
      });
    });

    describe('processDeployment', () => {
      it('passes agent mode, delta and package.xml flags to their steps', async () => {
        const self = receiver(true);
        await settle(() => process_(self, { agent: true, delta: true, packagexml: 'p.xml' }));
        assert.deepEqual(calls.skip, [[branch, true]]);
        assert.deepEqual(calls.delta, [[true, username, branch]]);
        assert.deepEqual(calls.packageXml, [['p.xml', username]]);
      });

      it('defaults agent mode, delta and package.xml to false, false and null', async () => {
        const self = receiver(true);
        await settle(() => process_(self, {}));
        assert.deepEqual(calls.skip, [[branch, false]]);
        assert.deepEqual(calls.delta, [[false, username, branch]]);
        assert.deepEqual(calls.packageXml, [[null, username]]);
      });

      it('completes a synchronous check once: packages handled, nothing executed, no pre deletions', async () => {
        const self = receiver(true, { installedPackages: [{ SubscriberPackageName: 'p' }] });
        const result = await settle(() => process_(self, {}));
        assert.deepEqual(calls.packages, [username]);
        assert.deepEqual(calls.flow, ['prepare']);
        assert.equal(calls.complete.length, 1);
        const [b, user, quick, , executed, release, defer] = calls.complete[0];
        assert.deepEqual([b, user, quick, executed, release, defer], [branch, username, false, false, false, false]);
        assert.equal(result.orgId, orgId);
        assert.equal(result.deployId, null);
      });

      it('completes a real synchronous deployment with packages, pre deletions and no deployed metadata', async () => {
        const self = receiver(false, { installedPackages: [{ SubscriberPackageName: 'p' }] });
        await settle(() => process_(self, {}));
        assert.deepEqual(calls.packages, [username]);
        assert.deepEqual(calls.flow, ['prepare', 'pre']);
        assert.equal(calls.complete.length, 1);
        assert.equal(calls.complete[0][4], false, 'no metadata was deployed');
      });

      it('refuses a real async plan while a package is installed during deployments', async () => {
        const self = receiver(false, { installedPackages: [{ SubscriberPackageName: 'p' }] });
        await assert.rejects(process_(self, { async: true }, { args: ['start'] }), { message: t('asyncSmartUnsupported') });
        assert.equal(calls.packages.length, 0);
        assert.equal(calls.complete.length, 0);
      });

      it('lets a real async plan through when packages opt out, without installing them', async () => {
        const self = receiver(false, { installedPackages: [{ SubscriberPackageName: 'p', installDuringDeployments: false }] });
        const result = await settle(() => process_(self, { async: true }, { args: ['start'] }));
        assert.deepEqual(result, { orgId });
        assert.equal(calls.packages.length, 0);
        assert.equal(calls.complete.length, 0);
      });

      it('handles packages and ignores post deletions for an async check plan', async () => {
        postDeletions = true;
        const self = receiver(true, { installedPackages: [{ SubscriberPackageName: 'p' }] });
        const result = await settle(() => process_(self, { async: true }, { args: ['start'] }));
        assert.deepEqual(result, { orgId });
        assert.deepEqual(calls.packages, [username]);
        assert.equal(calls.complete.length, 0);
      });

      it('refuses a real async plan with post-deploy Flow deletions', async () => {
        postDeletions = true;
        await assert.rejects(process_(receiver(false), { async: true }, { args: ['start'] }), { message: t('asyncSmartUnsupported') });
        assert.equal(calls.complete.length, 0);
      });

      it('refuses a real async plan whose pre-destructive manifest the Flow step rewrote', async () => {
        movePre = true;
        await assert.rejects(process_(receiver(false), { async: true }, { args: ['start'] }), { message: t('asyncSmartUnsupported') });
        assert.equal(calls.complete.length, 0);
      });

      it('returns the org id without completing for a quick validation plan', async () => {
        const result = await settle(() => process_(receiver(false), { async: true }, { quickValidation: '0Af000000000002AAA' }));
        assert.deepEqual(result, { orgId });
        assert.equal(calls.complete.length, 0);
      });
    });

    describe('completeDeployment', () => {
      it('runs post Flow deletions and posts the deferred comment on a real deployment', async () => {
        const self = receiver(false);
        delete self.completeDeployment;
        self.flowDeletion = new FlowDeletionHandler({ commandThis: self, checkOnly: false, configInfo: {}, targetOrg: org, smartDeployOptions: {} });
        await settle(() => Smart.prototype.completeDeployment.call(self, branch, username, false, { deployId: null }, false, false, true));
        assert.deepEqual(calls.flow, ['post']);
        assert.equal(calls.comment.length, 1);
      });

      it('does not post the comment when it is not deferred', async () => {
        const self = receiver(false);
        delete self.completeDeployment;
        self.flowDeletion = new FlowDeletionHandler({ commandThis: self, checkOnly: false, configInfo: {}, targetOrg: org, smartDeployOptions: {} });
        await settle(() => Smart.prototype.completeDeployment.call(self, branch, username, false, { deployId: null }, false, false, false));
        assert.deepEqual(calls.flow, ['post']);
        assert.equal(calls.comment.length, 0);
      });
    });
  });
}
