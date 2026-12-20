import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const home = process.env.HARDIS_GUARDS_HOME;
if (!home) {
  it('checks deployment outcomes in a disposable home', function () {
    this.timeout(90000);
    const root = mkdtempSync(join(tmpdir(), 'hardis-guards-'));
    try {
      const child = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx/esm'), fileURLToPath(import.meta.resolve('mocha/bin/_mocha')),
        '--no-config', '--no-package', '--fail-zero', '--forbid-pending', '--timeout', '15000', fileURLToPath(import.meta.url)], {
        timeout: 80000, cwd: root, encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, TMPDIR: root, HARDIS_GUARDS_HOME: root,
          SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true', NO_OPEN: 'true' },
      });
      assert.ifError(child.error);
      assert.equal(child.status, 0, child.stdout + child.stderr);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
} else {
  assert.match(basename(home), /^hardis-guards-[a-zA-Z0-9]{6}$/);
  assert.equal(process.env.SF_USE_GENERIC_UNIX_KEYCHAIN, 'true');
  assert.equal(process.env.HOME, home);
  assert.equal(resolve(homedir()), resolve(home));
  assert.equal(resolve(tmpdir()), resolve(home));
  const { runAsyncDeploy, submissionArgs, runDeployJson } = await import('../../../src/common/utils/asyncDeploy.js');
  const { readDeployStatus } = await import('../../../src/common/utils/asyncDeployPoll.js');
  const { assertSmartFlags, smartCoverage, directSmartCheckTarget, reserveSmartSources, formatSmartCoverage, runSmartCheck } = await import('../../../src/common/utils/asyncSmartDeploy.js');
  const { smartSteps, currentSmartStep } = await import('../../../src/common/utils/asyncSmartSteps.js');
  const { AsyncJob } = await import('../../../src/common/utils/asyncJob.js');
  const { getSfDeployCacheFile } = await import('../../../src/common/utils/deployCancelUtils.js');
  const { t } = await import('../../../src/common/utils/i18n.js');
  const { AiProvider } = await import('../../../src/common/aiProvider/index.js');

  const id = '0Af000000000001AAA';
  const next = '0Af000000000002AAA';
  type Outcome = { value: unknown } | { error: string };
  async function settle(action: () => unknown): Promise<Outcome> {
    try {
      return { value: await action() };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  describe('submission arguments', () => {
    it('infers RunSpecifiedTests when tests are named without a level', async () => {
      const flags = { 'target-org': { getUsername: () => 'fixture@example.invalid' }, tests: ['First'], json: true };
      assert.deepEqual(await settle(() => submissionArgs('validate', flags as any)), { value: [
        'validate', '--async', '--target-org', 'fixture@example.invalid', '--test-level', 'RunSpecifiedTests',
        '--tests', 'First'] });
    });
  });

  describe('detailed terminal read', () => {
    const org = (full: object) => ({ getConnection: () => ({ metadata: { checkDeployStatus: async (_: string, details: boolean) =>
      details ? { id, checkOnly: true, done: true, success: true, status: 'Succeeded', details: { componentFailures: [] }, ...full }
        : { id, checkOnly: true, done: true, success: true, status: 'Succeeded' } } }) });
    it('returns the detailed snapshot of a completed deployment', async () => {
      const outcome = await settle(() => readDeployStatus(org({}) as any, id, performance.now() + 10000, 1, true));
      assert.deepEqual(outcome, { value: { id, checkOnly: true, done: true, success: true, status: 'Succeeded', details: { componentFailures: [] } } });
    });
    it('rejects a detailed snapshot that is no longer done', async () => {
      const outcome = await settle(() => readDeployStatus(org({ done: false }) as any, id, performance.now() + 10000, 1, true));
      assert.deepEqual(outcome, { error: t('asyncJobMissing') });
    });
  });

  describe('async smart flags', () => {
    const keys = ['CI_DEPLOY_QUICK_ACTIONS_DUMMY', 'SFDX_DEPLOY_DEV_DEBUG'];
    const saved = keys.map(key => process.env[key]);
    beforeEach(() => keys.forEach(key => delete process.env[key]));
    afterEach(() => keys.forEach((key, index) => saved[index] === undefined ? delete process.env[key] : process.env[key] = saved[index]));
    const outcome = (flags: object) => { try { assertSmartFlags(flags as any); return 'accepted'; } catch (error) { return (error as Error).message; } };
    it('accepts a plain async start and a plain resume', () => {
      assert.equal(outcome({ async: true }), 'accepted');
      assert.equal(outcome({ resume: true }), 'accepted');
    });
    it('refuses action-only flags as unsupported, not as resume flags', () => {
      assert.equal(outcome({ async: true, 'pre-deploy-actions-only': true }), t('asyncSmartUnsupported'));
    });
    it('refuses dummy quick actions only for async starts', () => {
      process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY = 'true';
      assert.equal(outcome({ async: true }), t('asyncSmartUnsupported'));
      assert.equal(outcome({ resume: true }), 'accepted');
    });
  });

  describe('smart coverage', () => {
    it('accepts fully covered and fully missed rows', async () => {
      assert.deepEqual(await settle(() => smartCoverage([{ numLocations: 4, numLocationsNotCovered: 0 }])), { value: '100.00' });
      assert.deepEqual(await settle(() => smartCoverage([{ numLocations: 4, numLocationsNotCovered: 4 }])), { value: '0.00' });
    });
  });

  describe('direct smart check target', () => {
    const orgId = '00D000000000001AAA';
    const conn = (extra: object = {}) => ({ getUsername: () => 'fixture@example.invalid', getAuthInfoFields: () => ({ orgId }),
      metadata: { checkDeployStatus: async () => undefined }, ...extra });
    it('binds a verified connection to its org and username', () => {
      const target = directSmartCheckTarget(conn(), 'fixture@example.invalid');
      assert.deepEqual(target && [target.getOrgId(), target.getUsername()], [orgId, 'fixture@example.invalid']);
    });
    it('refuses a connection without a status reader or a string org id', () => {
      assert.equal(directSmartCheckTarget(conn({ metadata: {} }), 'fixture@example.invalid'), undefined);
      assert.equal(directSmartCheckTarget(conn({ getAuthInfoFields: () => ({ orgId: 15 }) }), 'fixture@example.invalid'), undefined);
    });
  });

  describe('smart checkout release', () => {
    it('tolerates a second release of the same reservation', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'release-'));
      try {
        const release = await reserveSmartSources(dir, 0, dir);
        assert.deepEqual(await settle(() => release()), { value: undefined });
        assert.deepEqual(await settle(() => release()), { value: undefined });
        const again = await settle(() => reserveSmartSources(dir, 0, dir));
        assert.equal(typeof (again as { value: unknown }).value, 'function');
        ((again as { value: () => void }).value)();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('split smart steps', () => {
    it('records each advanced step and resumes from its receipt', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'steps-'));
      const files = [join(dir, 'second.xml'), join(dir, 'third.xml')];
      files.forEach((file, index) => writeFileSync(file, '<Package>' + index + '</Package>'));
      let plan: string | undefined;
      try {
        const created = await settle(() => smartSteps([files[0]]));
        assert.deepEqual(Object.keys((created as any).value ?? {}), ['token', 'hashes']);
        const steps = (created as any).value;
        plan = join(tmpdir(), 'hardis-smart-plan-' + steps.token);
        const step = currentSmartStep(steps, id);
        assert.deepEqual([step.id, step.manifest, step.previous], [id, files[0], []]);
        const staged: string[] = [];
        const advanced = await settle(() => step.advance({}, async (file: string) => { staged.push(file); return () => staged.push('restored'); },
          async () => next));
        assert.deepEqual(advanced, { value: next });
        assert.deepEqual(staged, [files[0], 'restored']);
        const resumed = await settle(() => { const after = currentSmartStep(steps, id); return [after.id, after.manifest, after.previous.length]; });
        assert.deepEqual(resumed, { value: [next, undefined, 1] });
      } finally {
        if (plan) rmSync(plan, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
      }
    });
    it('accepts a hand-checked receipt with zero totals', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'steps-'));
      const file = join(dir, 'second.xml');
      writeFileSync(file, '<Package/>');
      let plan: string | undefined;
      try {
        const steps = smartSteps([file]);
        plan = join(tmpdir(), "hardis-smart-plan-" + steps.token);
        const totals = Object.fromEntries(['componentsDeployed', 'componentsTotal', 'testsRun', 'testsTotal', 'componentsCreated',
          'componentsUpdated', 'componentsDeleted', 'componentsUnchanged', 'componentsChangeTotal'].map(key => [key, 0]));
        writeFileSync(join(plan, '1'), JSON.stringify({ id: next, parent: id, totals }));
        const resumed = await settle(() => { const after = currentSmartStep(steps, id); return [after.id, after.previous]; });
        assert.deepEqual(resumed, { value: [next, [totals]] });
      } finally {
        if (plan) rmSync(plan, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('foreground deployment reports', () => {
    const previous = process.exitCode;
    const available = AiProvider.isAiAvailable;
    let dir: string;
    beforeEach(() => {
      AiProvider.isAiAvailable = async () => false;
      dir = mkdtempSync(join(tmpdir(), 'wrapper-'));
      assert.equal(existsSync(getSfDeployCacheFile()), false, 'fixture needs no native deploy cache');
    });
    afterEach(() => {
      AiProvider.isAiAvailable = available;
      process.exitCode = previous;
      rmSync(dir, { recursive: true, force: true });
    });
    type Report = { success: boolean; status: string; done?: boolean };
    function invoke(command: 'start' | 'validate', flags: object, options: {
      report?: Report; tracks?: boolean; submit?: (args: string[]) => Promise<any>; rendered?: { status: number; stdout: string; stderr: string };
    } = {}) {
      const calls: string[][] = [];
      const renders: string[][] = [];
      const report = { id, checkOnly: command === 'validate', done: true, details: { componentFailures: [] }, success: true, status: 'Succeeded', ...options.report };
      const org = { getUsername: () => 'fixture@example.invalid', getOrgId: () => '00D000000000001AAA', tracksSource: async () => options.tracks ?? false,
        getConnection: () => ({ getApiVersion: () => '66.0', metadata: { checkDeployStatus: async () => report } }) };
      const actions = { emitDeploymentStartEvent: async () => {}, buildCheckDeployCommitSummary: async () => {}, setPullRequestData: () => {},
        executePrePostCommands: async () => {}, emitSalesforceRunEvent: async () => {}, checkDeploymentOrgCoverage: async () => {},
        handlePostDeploymentNotifications: async () => {}, comment: async () => {} };
      const promise = settle(() => runAsyncDeploy({ argv: [] } as any, command, { 'target-org': org, ...flags } as any,
        new AsyncJob<any>('fixture', command, (value: string) => value === id, dir),
        options.submit ?? (async (args: string[]) => { calls.push(args); return { id }; }), actions,
        async (args: string[]) => { renders.push(args); return options.rendered ?? { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' }; },
        undefined, 1));
      return { promise, calls, renders };
    }

    it('renders a native check-only report from the default cache and results directory', async () => {
      const { promise, calls, renders } = invoke('validate', { json: true, junit: true });
      const outcome: any = await promise;
      const scope = createHash('sha256').update(JSON.stringify(['00D000000000001', id])).digest('hex');
      assert.deepEqual(calls.map(args => args[0]), ['validate']);
      assert.equal(renders.length, 1);
      assert.deepEqual(renders[0].slice(0, 3), ['report', '--job-id', id]);
      assert.ok(renders[0].at(-2)!.endsWith(scope), 'default results directory is scoped by org and job');
      assert.equal(outcome.value?.outputstring?.result?.id, id);
      assert.equal(typeof outcome.value.outputstring.stdout, "string", "JSON output keeps its stdout copy");
      assert.deepEqual([JSON.parse(outcome.value.outputstring.stdout).status, JSON.parse(outcome.value.outputstring.stdout).result.id], [0, id]);
    });

    it('reads a check-only report through report even when the org tracks source', async () => {
      const { promise, renders } = invoke('validate', { json: true }, { tracks: true });
      const outcome: any = await promise;
      assert.deepEqual(renders.map(args => args[0]), ['report']);
      assert.equal(outcome.value?.outputstring?.result?.id, id);
    });

    it('keeps a failed native report as a diagnostic instead of an unknown job', async () => {
      const rendered = { status: 1, stdout: JSON.stringify({ status: 1, result: { id, status: 'Failed' } }), stderr: '' };
      const { promise, renders } = invoke('validate', { json: true }, { report: { success: false, status: 'Failed' }, tracks: true, rendered });
      const outcome: any = await promise;
      assert.deepEqual(renders.map(args => args[0]), ['report']);
      assert.equal(process.exitCode, 1);
      assert.equal(typeof outcome.value?.outputstring, 'string');
    });

    it('returns the native empty-start result in JSON and human modes', async () => {
      for (const json of [true, false]) {
        const empty = invoke('start', { json }, { submit: async () => ({ status: 'Nothing to deploy', files: [] }) });
        const outcome: any = await empty.promise;
        const expected = json ? { status: 0, result: { status: 'Nothing to deploy', files: [] }, warnings: [] }
          : { status: 0, stdout: t('asyncDeployEmpty'), stderr: '' };
        assert.deepEqual(outcome, { value: { outputstring: { ...expected, stdout: JSON.stringify(expected) } } });
        assert.equal(process.exitCode, 0);
      }
    });

    it('returns a local CLI parser failure without throwing', async () => {
      const message = 'Parsing --api-version\nnot a version';
      const failed = invoke('start', { json: true }, { submit: args => runDeployJson(args, [], async () => ({ status: 2, stderr: '',
        stdout: JSON.stringify({ status: 2, name: 'InvalidApiVersionError', message }) })) });
      assert.deepEqual(await failed.promise, { value: { outputstring: message } });
      assert.equal(process.exitCode, 2);
    });

    it('returns a rejected submission diagnostic in the output', async () => {
      const rejected = invoke('start', { json: true }, { submit: args => runDeployJson(args, [], async () => ({ status: 1, stderr: '',
        stdout: JSON.stringify({ status: 1, name: 'DeployFailed', message: 'Example rejection' }) })) });
      const outcome: any = await rejected.promise;
      assert.match(outcome.value?.outputstring ?? '', /Example rejection/);
      assert.equal(process.exitCode, 1);
    });

    it('returns the recovery command when the deployment is still running at the deadline', async () => {
      const running = invoke('validate', { json: true, wait: 0 }, { report: { success: false, status: 'InProgress', done: false } });
      const outcome: any = await running.promise;
      assert.deepEqual(outcome, { value: { outputstring: id + ' InProgress (sf hardis:project:deploy:validate --resume --job-id ' + id + ')' } });
      assert.equal(process.exitCode, 69);
    });

    it('returns malformed native diagnostic text that mentions object-form component failures', async () => {
      const rendered = { status: 0, stdout: 'broken "componentFailures": {', stderr: '' };
      const failed = invoke('validate', { json: false }, { report: { success: false, status: 'Failed' }, rendered });
      const outcome: any = await failed.promise;
      assert.match(outcome.value?.outputstring ?? JSON.stringify(outcome), /broken "componentFailures": \{/);
      assert.equal(process.exitCode, 1);
    });

    it('leaves a report without component failures unchanged when only stderr mentions them', async () => {
      const stdout = JSON.stringify({ status: 1, result: { id, status: 'Failed', details: {} } });
      const rendered = { status: 0, stdout, stderr: 'note "componentFailures": {' };
      const failed = invoke('validate', { json: false }, { report: { success: false, status: 'Failed' }, rendered });
      const outcome: any = await failed.promise;
      assert.equal(typeof outcome.value?.outputstring, 'string');
      assert.doesNotMatch(outcome.value.outputstring, /"componentFailures":\[null\]/);
    });
  });


  describe('native JSON submission parsing', () => {
    it('returns the native empty start result and a queued receipt', async () => {
      const parse = (body: object) => settle(() => runDeployJson(['start', '--async'], [], async () => ({ status: 0, stderr: '', stdout: JSON.stringify(body) })));
      assert.deepEqual(await parse({ status: 0, result: { status: 'Nothing to deploy', files: [] } }), { value: { status: 'Nothing to deploy', files: [] } });
      assert.deepEqual(await parse({ status: 0, result: { id, status: 'Queued' } }), { value: { id, status: 'Queued' } });
    });
  });

  describe('local check-only report default destination', () => {
    const previous = process.exitCode;
    const cwd = process.cwd();
    let dir: string;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'local-default-')); process.chdir(dir); });
    afterEach(() => { process.chdir(cwd); process.exitCode = previous; rmSync(dir, { recursive: true, force: true }); });
    it('writes JUnit results under the scoped default directory when none is given', async () => {
      const report = { id, done: true, checkOnly: true, success: true, status: 'Succeeded', numberTestsTotal: 1, numberTestsCompleted: 1,
        details: { componentSuccesses: [], componentFailures: [], runTestResult: { numTestsRun: 1, numFailures: 0, totalTime: 5,
          successes: [{ name: 'ExampleTest', methodName: 'works', time: 5 }] } } };
      const org = { getUsername: () => 'fixture@example.invalid', getOrgId: () => '00D000000000001AAA',
        getConnection: () => ({ getApiVersion: () => '66.0', metadata: { checkDeployStatus: async () => report } }) };
      const outcome: any = await settle(() => runAsyncDeploy({ argv: [] } as any, 'validate',
        { 'target-org': org, json: true, 'metadata-dir': 'fixture.zip', junit: true } as any,
        new AsyncJob<any>('fixture', 'validate', (value: string) => value === id, join(dir, 'jobs')), async () => ({ id }), {
          emitDeploymentStartEvent: async () => {}, buildCheckDeployCommitSummary: async () => {}, setPullRequestData: () => {},
          executePrePostCommands: async () => {}, emitSalesforceRunEvent: async () => {}, checkDeploymentOrgCoverage: async () => {},
          handlePostDeploymentNotifications: async () => {}, comment: async () => {},
        }, async () => assert.fail('native report'), undefined, 1, () => assert.fail('cache')));
      const scope = createHash('sha256').update(JSON.stringify(['00D000000000001', id])).digest('hex');
      assert.equal(process.exitCode, 0);
      assert.ok(!JSON.stringify(outcome).includes(t('asyncJobLocalReportFailed')));
      assert.ok(existsSync(join(dir, 'hardis-report', scope, 'junit', 'junit.xml')), 'JUnit file in the scoped default directory');
    });
  });

  describe('smart coverage artefacts', () => {
    it('copies the verified coverage files and writes the legacy coverage file', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'smart-coverage-'));
      try {
        const report = { id, done: true, checkOnly: true, status: 'Succeeded' };
        const run = async (_exe: string, args: string[]) => {
          const out = join(args[args.indexOf('--results-dir') + 1], 'coverage');
          mkdirSync(out);
          writeFileSync(join(out, 'coverage.json'), '{"new":true}');
          writeFileSync(join(out, 'coverage-summary.json'), '{"total":{"lines":{"pct":75}}}');
          return { status: 0, stdout: JSON.stringify({ result: report }), stderr: '' };
        };
        assert.deepEqual(await settle(() => formatSmartCoverage(report, 'target', dir, true, run, {})), { value: '75.00' });
        const legacy = join(dir, 'apex-coverage-results.json');
        assert.ok(existsSync(legacy), 'legacy coverage file written');
        assert.deepEqual(JSON.parse(readFileSync(legacy, 'utf8')), { new: true });
        assert.equal(readFileSync(join(dir, 'coverage', 'coverage.json'), 'utf8'), '{"new":true}');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('smart check lifecycle', () => {
    const context = { testlevel: 'RunSpecifiedTests', testClasses: 'A B', label: 'check', delta: true, started: 1 };
    let dir: string;
    let report: any;
    let events: string[];
    let branch: string | undefined;
    const org: any = { getOrgId: () => '00D000000000001', getUsername: () => 'target',
      getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string) => ({ ...report, id: requested }) } }) };
    const job = () => new AsyncJob<any>('00D000000000001', 'smart', (value: string) => /^0Af/.test(value), dir);
    beforeEach(() => {
      branch = process.env.CI_COMMIT_REF_NAME;
      process.env.CI_COMMIT_REF_NAME = 'smart-test';
      dir = mkdtempSync(join(tmpdir(), 'smart-life-'));
      events = [];
      report = { id, status: 'InProgress', done: false, success: false, checkOnly: true, details: {} };
    });
    afterEach(() => {
      if (branch === undefined) delete process.env.CI_COMMIT_REF_NAME; else process.env.CI_COMMIT_REF_NAME = branch;
      rmSync(dir, { recursive: true, force: true });
    });

    it('releases a no-op preparation with its completed response', async () => {
      const outcome = await settle(() => runSmartCheck(org, { async: true, check: true }, async () => ({ deployId: null }),
        async () => { events.push('complete'); }, job(), async () => assert.fail('submit')));
      assert.deepEqual(outcome, { value: { deployId: null, done: true, success: true } });
      assert.deepEqual(events, []);
    });

    for (const staged of [true, false]) {
      it(staged ? 'carries step totals into completion of a split plan' : 'refuses to advance a split plan without a stager', async () => {
        const manifest = join(dir, 'next.xml');
        writeFileSync(manifest, 'next');
        const target = { ...org, getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string) => ({ ...report, id: requested, checkOnly: false }) } }) };
        const saved: any[] = [];
        const shared = job();
        const invoke = (flags: any, stager = true) => runSmartCheck(target, flags, async (plan: any) => {
          plan.args = ['first'];
          plan.context = { ...context, real: true, steps: smartSteps([manifest]) };
          planDir = join(tmpdir(), 'hardis-smart-plan-' + plan.context.steps.token);
        }, async (result: any, options: any) => { saved.push([result.id, options.previous]); }, shared, async (_exe: string, args: string[]) => {
          if (args[0] === 'first') return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
          events.push('second');
          return { status: 0, stdout: JSON.stringify({ status: 0, result: { id: next } }), stderr: '' };
        }, { file: join(dir, 'simulation.json'), readCache: () => ({}) }, 0, stager ? async () => {
          events.push('stage');
          return () => events.push('restore');
        } : undefined, async () => 'revision');
        let planDir: string | undefined;
        try {
          await invoke({ async: true });
          Object.assign(report, { done: true, success: true, status: 'Succeeded', numberComponentsDeployed: 3 });
          const first = await settle(async () => (await invoke({ resume: true, 'job-id': id }, staged)).deployId);
          if (!staged) {
            assert.deepEqual(first, { error: t('asyncSmartUnsupported') });
            assert.deepEqual(events, []);
            return;
          }
          assert.deepEqual(first, { value: next });
          assert.deepEqual(events, ['stage', 'second', 'restore']);
          const last = await settle(async () => (await invoke({ resume: true, 'job-id': next })).success);
          assert.deepEqual(last, { value: true });
          assert.equal(saved.length, 1);
          assert.equal(saved[0][0], next);
          assert.equal(saved[0][1]?.[0]?.componentsDeployed, 3);
        } finally {
          if (planDir) rmSync(planDir, { recursive: true, force: true });
        }
      });
    }
  });
}
