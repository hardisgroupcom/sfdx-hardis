import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Salesforce resolves its cache directory at import time. Only load it in the isolated child.
const home = process.env.HARDIS_TEST_CACHE_HOME;
if (!home) {
  it('checks native deployment cache shapes in a disposable home', function () {
    this.timeout(90000);
    const root = mkdtempSync(join(tmpdir(), 'hardis-cache-'));
    try {
      const child = spawnSync(process.execPath, ['--import', 'tsx/esm', fileURLToPath(import.meta.resolve('mocha/bin/_mocha')),
        '--no-config', '--no-package', '--fail-zero', '--forbid-pending', '--timeout', '15000', fileURLToPath(import.meta.url)], {
        timeout: 80000, encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, TMPDIR: root, HARDIS_TEST_CACHE_HOME: root,
          SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true', NO_OPEN: 'true' },
      });
      assert.ifError(child.error);
      assert.equal(child.status, 0, child.stdout + child.stderr);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
} else {
  assert.match(basename(home), /^hardis-cache-[a-zA-Z0-9]{6}$/);
  assert.equal(process.env.SF_USE_GENERIC_UNIX_KEYCHAIN, 'true');
  assert.equal(process.env.HOME, home);
  assert.equal(resolve(homedir()), resolve(home));
  const { runAsyncDeploy } = await import('../../../src/common/utils/asyncDeploy.js');
  const { AsyncJob } = await import('../../../src/common/utils/asyncJob.js');
  const { getSfDeployCacheFile } = await import('../../../src/common/utils/deployCancelUtils.js');
  const { t } = await import('../../../src/common/utils/i18n.js');
  const id = '0Af000000000001AAA';
  const username = 'fixture@example.invalid';
  // Hook order from the unmutated control: an unusable cache stops before the native report and every terminal hook.
  const REFUSED_CALLS = ['begin', 'summary', 'commandsPreDeploy:true', 'validate', 'check', 'check'];
  const ACCEPTED_CALLS = [...REFUSED_CALLS, 'render', 'success', 'commandsPostDeploy:true', 'comment'];
  const success = { id, done: true, checkOnly: true, success: true, status: 'Succeeded' };

  describe('native deployment cache shape', () => {
    const cacheFile = getSfDeployCacheFile();
    const previous = process.exitCode;
    let priorPrData: any;
    let jobRoot: string;
    let calls: string[];
    let wroteCache = false;

    before(() => {
      assert.equal(resolve(cacheFile), resolve(home, '.sf', 'deploy-cache.json'));
      mkdirSync(dirname(cacheFile), { recursive: true });
      assert.equal(realpathSync(dirname(cacheFile)), join(realpathSync(home), '.sf'));
      assert.equal(existsSync(cacheFile), false);
    });
    beforeEach(() => {
      priorPrData = globalThis.pullRequestData;
      globalThis.pullRequestData = {};
      jobRoot = mkdtempSync(join(tmpdir(), 'cache-shape-'));
      calls = [];
    });
    afterEach(() => {
      globalThis.pullRequestData = priorPrData;
      process.exitCode = previous;
      rmSync(jobRoot, { recursive: true, force: true });
      if (wroteCache) rmSync(cacheFile, { force: true });
      wroteCache = false;
    });

    const invoke = () => {
      const org = {
        getOrgId: () => '00D000000000001AAA',
        tracksSource: async () => false,
        getUsername: () => username,
        getConnection: () => ({ getApiVersion: () => '68.0', metadata: { checkDeployStatus: async (requested: string) => {
          assert.equal(requested, id);
          calls.push('check');
          return success;
        } } }),
      };
      const actions = {
        emitDeploymentStartEvent: async () => { calls.push('begin'); },
        executePrePostCommands: async (phase: string, options: any) => { calls.push(phase + ':' + options.success); },
        buildCheckDeployCommitSummary: async () => { calls.push('summary'); },
        setPullRequestData: () => {},
        emitSalesforceRunEvent: async (_: unknown, event: any) => { calls.push(event.status); },
        checkDeploymentOrgCoverage: async () => { calls.push('coverage'); },
        comment: async () => { calls.push('comment'); },
        handlePostDeploymentNotifications: async () => { calls.push('notify'); },
      };
      // No readCache argument: the default readNativeCache must parse the file at getSfDeployCacheFile().
      return runAsyncDeploy({ argv: ['--json'] } as any, 'validate', { 'target-org': org, wait: 1 },
        new AsyncJob<any>('org', 'validate', (value: string) => value === id, jobRoot),
        async (args: string[]) => { calls.push(args[0]); return { id }; }, actions,
        async (args: string[]) => {
          calls.push('render');
          assert.equal(args[0], 'report');
          return { status: 0, stdout: JSON.stringify({ status: 0, result: { id, files: [] } }), stderr: '' };
        }, async () => {}, 10);
    };

    // Settle first, then assert the observed call sequence (a value) before the outcome,
    // so a wrong cache decision fails on what ran, not only on whether the call rejected.
    const settle = (content: string) => {
      writeFileSync(cacheFile, content, { flag: 'wx' });
      wroteCache = true;
      return invoke().then(result => ({ result, error: undefined as Error | undefined }), (error: Error) => ({ result: undefined, error }));
    };
    const accepted = async (content: string) => {
      const { result, error } = await settle(content);
      assert.deepEqual(calls, ACCEPTED_CALLS);
      assert.equal(error, undefined);
      assert.equal(JSON.parse(result.outputstring.stdout).result.id, id);
    };
    const refused = async (content: string) => {
      const { error } = await settle(content);
      assert.deepEqual(calls, REFUSED_CALLS);
      assert.ok(error instanceof Error, 'an unusable cache must reject');
      // AsyncJob keeps the reservation and appends recovery guidance after the cause.
      const [cause, guidance] = error.message.split('\n');
      assert.equal(cause, t('asyncJobMissing'));
      assert.ok(guidance?.startsWith('validate ' + id + ' '), 'reservation guidance must name the retained job');
    };

    it('accepts an empty object cache and reports natively', () => accepted('{}'));
    it('accepts an object cache with an unrelated entry', () =>
      accepted(JSON.stringify({ '0Af000000000009AAA': { 'target-org': 'other@example.invalid' } })));
    it('refuses an array cache', () => refused('[]'));
    it('refuses a non-empty array cache', () => refused('[{"target-org":"fixture@example.invalid"}]'));
    it('refuses a null cache', () => refused('null'));
    it('refuses a string cache', () => refused('"cache"'));
    it('refuses a number cache', () => refused('5'));
    it('refuses a true cache', () => refused('true'));
  });
}
