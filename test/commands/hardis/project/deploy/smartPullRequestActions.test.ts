import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Completion runs the Pull Request actions read from scripts/actions and from the Pull Request
// description. Each phase runs in its own process, like a CI job submitting and a later one resuming.
const id = '0Af000000000001AAA';
const orgId = '00D000000000001AAA';
const actionFile = (root: string) => join(root, 'scripts', 'actions', '.sfdx-hardis.42.yml');
const actions = (command: string) => `commandsPostDeploy:\n  - id: a\n    label: a\n    command: ${command}\n`;

if (process.env.SMART_PR_PHASE) {
  it('runs one Smart phase', async function () {
    this.timeout(60000);
    await (process.env.SMART_PR_PHASE === 'freeze' ? freeze() : phase());
  });
} else {
  describe('Smart Pull Request actions between submission and completion', function () {
    this.timeout(120000);
    let home: string;
    let root: string;

    const run = (name: 'start' | 'resume' | 'freeze', flags: Record<string, unknown>, description = '', real = false) => {
      const out = join(home, name + '.json');
      rmSync(out, { force: true });
      const mocha = fileURLToPath(import.meta.resolve('mocha/bin/_mocha'));
      const child = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx/esm'), mocha, '--no-config', '--no-package',
        '--forbid-pending', '--fail-zero', fileURLToPath(import.meta.url)], {
        timeout: 90000, encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, CI: 'true', SF_USE_GENERIC_UNIX_KEYCHAIN: 'true',
          SF_DISABLE_TELEMETRY: 'true', NO_OPEN: 'true', SKIP_TECHNICAL_ORG: 'true', SMART_PR_PHASE: name, SMART_PR_ROOT: root,
          SMART_PR_OUT: out, SMART_PR_FLAGS: JSON.stringify(flags), SMART_PR_DESCRIPTION: description, SMART_PR_REAL: real ? '1' : '' },
      });
      assert.ifError(child.error);
      assert.equal(child.status, 0, child.stdout + child.stderr);
      return JSON.parse(readFileSync(out, 'utf8'));
    };
    const resume = (description?: string, real = false) => run('resume', { resume: true, 'job-id': id }, description, real);
    const missing = async () => (await import('../../../../../src/common/utils/i18n.js')).t('asyncJobMissing');

    beforeEach(() => {
      home = mkdtempSync(join(tmpdir(), 'smart-pr-'));
      root = join(home, 'repo');
      mkdirSync(join(root, 'config', 'branches'), { recursive: true });
      writeFileSync(join(root, 'config', 'branches', '.sfdx-hardis.integration.yml'), 'mergeTargets: [main]\n');
      writeFileSync(join(root, 'config', '.sfdx-hardis.yml'), 'projectName: contract\n');
      const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
      git('init', '-q', '-b', 'feature/pr-actions');
      git('add', '.');
      git('-c', 'user.email=a@example.invalid', '-c', 'user.name=a', 'commit', '-q', '-m', 'init');
    });
    afterEach(() => rmSync(home, { recursive: true, force: true }));

    const write = (command: string) => {
      mkdirSync(join(root, 'scripts', 'actions'), { recursive: true });
      writeFileSync(actionFile(root), actions(command));
    };

    it('refuses an uncommitted action file edit on a pending validation before completing, then completes the bound actions once', async () => {
      write('echo before');
      assert.equal(run('start', { async: true, check: true }).result.deployId, id);
      write('echo after');
      const refused = resume();
      assert.equal(refused.error, await missing());
      assert.deepEqual(refused.events, []);
      write('echo before');
      const completed = resume();
      assert.equal(completed.error, undefined);
      assert.deepEqual(completed.events, ['status', 'complete']);
      // Edited again during completion: the frozen actions are the ones run
      assert.deepEqual(completed.completed, ['echo before']);
      const replay = resume();
      assert.ok(replay.error);
      assert.deepEqual(replay.events, []);
    });

    it('refuses an edited Pull Request description on a pending validation before completing', async () => {
      const yaml = (command: string) => 'Story\n```yaml\n' + actions(command) + '```\n';
      run('start', { async: true, check: true }, yaml('echo before'));
      const refused = resume(yaml('echo after'));
      assert.equal(refused.error, await missing());
      assert.deepEqual(refused.events, []);
      assert.equal(resume('Story').error, await missing());
      const completed = resume(yaml('echo before'));
      assert.deepEqual(completed.events, ['status', 'complete']);
      assert.deepEqual(completed.completed, ['echo before']);
    });

    it('refuses an uncommitted action file edit on a revision-bound real deployment before completing', async () => {
      write('echo before');
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['-c', 'user.email=a@example.invalid', '-c', 'user.name=a', 'commit', '-q', '-m', 'actions'], { cwd: root });
      run('start', { async: true }, '', true);
      write('echo after');
      const refused = resume(undefined, true);
      assert.equal(refused.error, await missing());
      assert.deepEqual(refused.events, []);
      write('echo before');
      const completed = resume(undefined, true);
      assert.deepEqual(completed.events, ['status', 'complete']);
      assert.deepEqual(completed.completed, ['echo before']);
    });

    it('runs a carried post-action once from the merged batch on real deployment resume', () => {
      writeFileSync(join(root, 'config', 'branches', '.sfdx-hardis.main.yml'), 'mergeTargets: []\n');
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['-c', 'user.email=a@example.invalid', '-c', 'user.name=a', 'commit', '-q', '-m', 'branches'], { cwd: root });
      const marker = join(home, 'carried.log');
      const submitted = run('start', { async: true }, 'batch', true);
      assert.equal(submitted.error, undefined);
      assert.equal(submitted.result.deployId, id);
      assert.ok(!readdirSync(home).includes('carried.log'));
      const completed = resume('batch', true);
      assert.equal(completed.error, undefined);
      assert.deepEqual(completed.events, ['merged', 'status', 'complete']);
      assert.deepEqual(submitted.events, ['merged']);
      assert.equal(readFileSync(marker, 'utf8').trim(), 'carried');
      const replay = resume('batch', true);
      assert.ok(replay.error);
      assert.ok(!replay.events.includes('status'));
      assert.equal(readFileSync(marker, 'utf8').trim(), 'carried');
    });

    it('binds the actions of a foreground validation interrupted while waiting', async () => {
      write('echo before');
      assert.match(run('start', { check: true, wait: 0 }).error, /--resume --job-id/);
      write('echo after');
      assert.equal(resume().error, await missing());
      write('echo before');
      assert.deepEqual(resume().events, ['status', 'complete']);
    });

    it('keeps the branch-only fingerprint when no Pull Request carries an action', async () => {
      run('start', { async: true, check: true }, 'Story without actions');
      const jobs = join(home, '.sfdx-hardis', 'jobs');
      const [slot] = readdirSync(jobs).filter(name => !name.includes('.released.'));
      const generation = readdirSync(join(jobs, slot)).find(name => /^[a-f0-9-]{36}$/.test(name))!;
      const saved = JSON.parse(readFileSync(join(jobs, slot, generation, 'options.json'), 'utf8'));
      const branchOnly = createHash('sha256').update(JSON.stringify(JSON.stringify(Array(8).fill(null)))).digest('hex');
      assert.equal(saved.context.config, branchOnly);
      assert.ok(!readFileSync(join(jobs, slot, generation, 'options.json'), 'utf8').includes('echo'));
    });

    it('freezes fresh copies of the scope and refuses anything outside it', () => {
      assert.deepEqual(run('freeze', {}), { done: true });
    });
  });
}

async function phase() {
  const root = process.env.SMART_PR_ROOT!;
  const flags = JSON.parse(process.env.SMART_PR_FLAGS!);
  const pr = { idStr: '42', idNumber: 42, sourceBranch: 'feature/pr-actions', targetBranch: 'integration',
    description: process.env.SMART_PR_DESCRIPTION };
  const events: string[] = [];
  const record: Record<string, unknown> = { events };
  process.chdir(root);
  const { default: Smart } = await import('../../../../../src/commands/hardis/project/deploy/smart.js');
  const { AsyncJob } = await import('../../../../../src/common/utils/asyncJob.js');
  const { GitProvider } = await import('../../../../../src/common/gitProvider/index.js');
  const { getPullRequestScopedSfdxHardisConfig } = await import('../../../../../src/common/utils/pullRequestUtils.js');
  const gitProvider: any = GitProvider;
  gitProvider.assertGitRepositoryNotRefused = async () => undefined;
  gitProvider.managePostPullRequestComment = async () => undefined;
  gitProvider.getInstance = async () => ({ getPullRequestInfo: async () => pr });
  gitProvider.getPullRequestInfo = async () => null;
  const batch = pr.description === 'batch';
  if (batch) {
    Object.assign(pr, { sourceBranch: 'integration', targetBranch: 'main', mergeCommitSha: 'a'.repeat(40) });
    const story = { idStr: '41', idNumber: 41, sourceBranch: 'feature/story', targetBranch: 'integration',
      description: '```yaml\n' + actions('echo carried >> "../carried.log"') + '```\n' };
    gitProvider.getPullRequestInfo = async () => pr;
    gitProvider.getInstance = async () => ({
      getPullRequestInfo: async () => pr,
      listPullRequestsInBranchSinceLastMerge: async () => { events.push('validation'); return []; },
      listPullRequestsInGoLive: async () => { events.push('merged'); return [story]; },
    });
  }
  const start = AsyncJob.prototype.start;
  AsyncJob.prototype.start = function (options: any, prepare: () => Promise<void>) {
    return start.call(this, options, prepare, async () => id);
  };
  const resume = AsyncJob.prototype.resume;
  AsyncJob.prototype.resume = function (requested: any, report: any, _complete: any, ...rest: any[]) {
    if (batch) return resume.call(this, requested, report, _complete, ...rest);
    return resume.call(this, requested, report, async () => {
      events.push('complete');
      mkdirSync(join(root, 'scripts', 'actions'), { recursive: true });
      writeFileSync(actionFile(root), actions('echo late'));
      const config: any = await getPullRequestScopedSfdxHardisConfig(pr as any);
      record.completed = (config?.commandsPostDeploy ?? []).map((command: any) => command.command);
    }, ...rest);
  } as any;
  const org: any = {
    getOrgId: () => orgId,
    getUsername: () => 'target@example.invalid',
    getConnection: () => ({
      getUsername: () => 'target@example.invalid',
      userInfo: { organizationId: orgId },
      metadata: {
        checkDeployStatus: async (requested: string) => {
          events.push('status');
          return { id: requested, status: 'Succeeded', success: true, done: true, checkOnly: !process.env.SMART_PR_REAL, details: {} };
        },
      },
    }),
  };
  const self: any = Object.create(Smart.prototype);
  self.completeDeployment = async () => { events.push('complete'); };
  self.ux = { log: () => undefined };
  self.parse = async () => ({ flags: { 'target-org': org, ...flags }, metadata: { flags: {} } });
  self.processDeployment = async (_flags: any, _branch: any, _user: string, plan: any) => {
    plan.args = ['start'];
    plan.context = { testlevel: 'NoTestRun', testClasses: '', label: 'check', delta: true, started: 1, real: !self.checkOnly };
    return { deployId: id };
  };
  try {
    record.result = await Smart.prototype.run.call(self);
  } catch (error) {
    record.error = (error as Error).message;
  }
  writeFileSync(process.env.SMART_PR_OUT!, JSON.stringify(record));
}

async function freeze() {
  const root = process.env.SMART_PR_ROOT!;
  process.chdir(root);
  const { freezePullRequestScopedConfigs, getPullRequestScopedSfdxHardisConfig } =
    await import('../../../../../src/common/utils/pullRequestUtils.js');
  const { t } = await import('../../../../../src/common/utils/i18n.js');
  const unsupported = { message: t('asyncSmartUnsupported') };
  const pr = (idStr: string, description = '') => ({ idStr, idNumber: Number(idStr), description }) as any;
  const block = (yaml: string) => '```yaml\n' + yaml + '```\n';
  mkdirSync(join(root, 'scripts', 'actions'), { recursive: true });
  writeFileSync(join(root, 'scripts', 'actions', '.sfdx-hardis.1.yml'), 'commandsPostDeploy: []\ncommandsPreDeploy: []\n');
  writeFileSync(join(root, 'scripts', 'actions', '.sfdx-hardis.2.yml'), 'commandsPreDeploy:\n  - id: p\n    command: echo pre\n');
  const scope = [pr('1'), pr('2'), pr('3', block(actions('echo described'))), pr('4', 'none')];
  // A Pull Request listed twice must carry the same actions both times
  await assert.rejects(freezePullRequestScopedConfigs([...scope, pr('3', block(actions('echo other')))]), unsupported);
  assert.deepEqual(await freezePullRequestScopedConfigs([...scope, pr('3', block(actions('echo described')))]), [
    ['2', [{ id: 'p', command: 'echo pre' }], null],
    ['3', null, [{ id: 'a', label: 'a', command: 'echo described' }]],
  ]);
  writeFileSync(join(root, 'scripts', 'actions', '.sfdx-hardis.2.yml'), actions('echo late'));
  const first: any = await getPullRequestScopedSfdxHardisConfig(pr('2'));
  assert.deepEqual(first, { commandsPreDeploy: [{ id: 'p', command: 'echo pre' }] });
  const annotated: any = first;
  annotated.commandsPreDeploy[0].pullRequest = 'annotated';
  assert.deepEqual(await getPullRequestScopedSfdxHardisConfig(pr('2')), { commandsPreDeploy: [{ id: 'p', command: 'echo pre' }] });
  assert.equal(await getPullRequestScopedSfdxHardisConfig(pr('4', block(actions('echo new')))), null);
  await assert.rejects(getPullRequestScopedSfdxHardisConfig(pr('5')), unsupported);
  writeFileSync(process.env.SMART_PR_OUT!, JSON.stringify({ done: true }));
}
