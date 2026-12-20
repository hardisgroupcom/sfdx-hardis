import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';

const id = '0Af000000000001AAA';
function fixture(root: string, resource: string, check: () => Promise<any>, calls: string[], tracked = false,
  renderFailure?: { status: number; stdout: string; stderr: string }, cache?: Record<string, unknown>,
  { jobId = id, orgId = '00D000000000001AAA' } = {}) {
  const org = {
    getOrgId: () => orgId,
    tracksSource: async () => tracked,
    getUsername: () => 'fixture@example.invalid',
    getConnection: () => ({ getApiVersion: () => '68.0', metadata: { checkDeployStatus: async (requested: string, details: boolean) => {
      assert.equal(requested, jobId);
      calls.push(details ? 'details' : 'check');
      const report = await check();
      return details ? report : { ...report, details: undefined };
    } } }),
  };
  const actions = {
    emitDeploymentStartEvent: async () => { calls.push('begin'); },
    executePrePostCommands: async (phase, options) => { calls.push(phase + ':' + options.success); },
    buildCheckDeployCommitSummary: async () => { calls.push('summary'); },
    setPullRequestData: () => {},
    emitSalesforceRunEvent: async (_, event) => { calls.push(event.status); },
    checkDeploymentOrgCoverage: async value => { calls.push('coverage:' + value); },
    comment: async () => { calls.push('comment'); },
    handlePostDeploymentNotifications: async () => { calls.push('notify'); },
  };
  return (flags: Record<string, any> = {}, command: 'start' | 'validate' = 'start') =>
    runAsyncDeploy({ argv: flags.json === false ? [] : ['--json'] } as any, command, { 'target-org': org, wait: 1, ...flags },
      new AsyncJob<any>(resource, command, value => value === jobId, root),
      async (args, warnings) => {
        assert.ok(args.includes('--async'));
        assert.ok(!args.includes('--wait'));
        calls.push(args[0]);
        warnings?.push('Submission warning');
        return { id: jobId, zipSize: 500, zipFileCount: 2, deployUrl: 'https://fixture.invalid/deploy' };
      }, actions, async args => {
        calls.push(args.join(' '));
        if (renderFailure) return renderFailure;
        if (!args.includes('--json')) return { status: 0, stdout: 'Fixture deployment report', stderr: '' };
        return { status: 0, stdout: JSON.stringify({ status: 0, result: { id: jobId, files: ['fixture'] },
          warnings: ['Report warning'] }), stderr: '' };
      }, async () => { calls.push('artifacts'); }, 10, () => cache ?? (tracked && command === 'start' && !flags['dry-run']
        ? { [jobId]: { 'target-org': org.getUsername() } } : {}));
}

const success = { id, done: true, checkOnly: false, success: true, status: 'Succeeded' };
if (process.argv[2] === 'deploy-worker') {
  const [, , , root, resource] = process.argv;
  const calls: string[] = [];
  let ready = resource !== 'first';
  process.on('message', () => { ready = true; });
  const invoke = fixture(root, resource, async () => {
    if (ready) return success;
    if (calls.filter(call => call === 'check').length === 1) process.send?.('pending');
    return { ...success, done: false, success: false, status: 'InProgress' };
  }, calls);
  invoke().then(() => {
    process.send?.('finished');
    process.disconnect?.();
  }).catch(error => {
    process.send?.(error.message);
    process.disconnect?.();
  });
} else {
  describe('ordinary deploy waits for an asynchronous submission', () => {
    const previous = process.exitCode;
    let priorPrData: any;
    let root: string;
    let calls: string[];
    beforeEach(() => {
      priorPrData = globalThis.pullRequestData;
      globalThis.pullRequestData = {};
      root = mkdtempSync(join(tmpdir(), 'deploy-wait-'));
      calls = [];
    });
    afterEach(() => {
      globalThis.pullRequestData = priorPrData;
      process.exitCode = previous;
      rmSync(root, { recursive: true, force: true });
    });

    it('returns the complete wrapped validation only after the terminal report', async () => {
      let done = false;
      const invoke = fixture(root, 'org', async () => {
        const report = { ...success, checkOnly: true, done, success: done, status: done ? 'Succeeded' : 'InProgress',
          details: { runTestResult: { codeCoverage: [{ numLocations: 10, numLocationsNotCovered: 2 }] } } };
        done = true;
        return report;
      }, calls);
      const result = await invoke({ junit: true, 'results-dir': 'my dir', 'coverage-formatters': 'json' }, 'validate');
      assert.equal(result.outputstring.result.zipSize, 500);
      assert.equal(result.outputstring.result.zipFileCount, 2);
      assert.equal(result.outputstring.result.deployUrl, 'https://fixture.invalid/deploy');
      assert.deepEqual(JSON.parse(result.outputstring.stdout).warnings, ['Submission warning', 'Report warning']);
      assert.deepEqual(result.outputstring.result.files, ['fixture']);
      assert.equal(JSON.parse(result.outputstring.stdout).result.id, id);
      assert.equal(process.exitCode, 0);
      assert.deepEqual(calls, ['begin', 'summary', 'commandsPreDeploy:true', 'validate', 'check', 'check', 'details',
        'report --job-id ' + id + ' --target-org fixture@example.invalid --coverage-formatters json --junit --results-dir my dir --json',
        'success', 'coverage:80', 'commandsPostDeploy:true', 'comment']);
    });

    it('preserves the text wrapper and runs success notifications once', async () => {
      const result = await fixture(root, 'org', async () => success, calls)({ json: false });
      assert.equal(JSON.parse(result.outputstring.stdout).stdout, 'Fixture deployment report');
      assert.deepEqual(calls, ['begin', 'commandsPreDeploy:true', 'start', 'check', 'details',
        'report --job-id ' + id + ' --target-org fixture@example.invalid',
        'success', 'commandsPostDeploy:true', 'comment', 'notify']);
    });

    it('finishes a tracked deployment by ID once, isolating default reports', async () => {
      const invoke = fixture(root, 'org', async () => success, calls, true);
      const result = await invoke({ junit: true, 'coverage-formatters': ['json', 'html'] });
      assert.equal(result.outputstring.result.zipSize, 500);
      // Fixed SHA-256 vector for the JSON pair of 15-character org ID and full job ID.
      const directory = join('hardis-report', '57643eb3ce3ec82a0b01accb04f1de9dcd1881ec0486a91cd0645ac15cd15908');
      assert.deepEqual(calls.slice(3, 6), ['check', 'details', 'resume --job-id ' + id +
        ' --coverage-formatters json --coverage-formatters html --junit --results-dir ' +
        directory + ' --json']);
      assert.equal(calls.filter(call => call === 'start').length, 1);
      assert.deepEqual(calls.slice(6), ['success', 'commandsPostDeploy:true', 'comment', 'notify']);

      const reportDir = async (scope: { jobId?: string; orgId?: string }) => {
        const otherCalls: string[] = [];
        await fixture(root, 'org', async () => ({ ...success, id: scope.jobId ?? id }), otherCalls, true,
          undefined, undefined, scope)({ junit: true, 'coverage-formatters': ['json', 'html'] });
        const resume = otherCalls.find(call => call.startsWith('resume '));
        const path = resume?.match(/ --results-dir (.+) --json$/)?.[1];
        assert.ok(path);
        return path;
      };
      assert.notEqual(await reportDir({ jobId: '0Af000000000002AAA' }), directory);
      assert.notEqual(await reportDir({ orgId: '00D000000000002AAA' }), directory);
    });

    for (const command of ['start', 'validate'] as const) {
      it('never resumes a tracked check-only ' + command, async () => {
        await fixture(root, 'org', async () => ({ ...success, checkOnly: true }), calls, true)(
          { 'dry-run': command === 'start' }, command);
        assert.ok(calls.some(call => call.startsWith('report --job-id ' + id)));
        assert.ok(!calls.some(call => call.startsWith('resume ')));
      });
    }

    it('retains the reservation when a different org owns the tracking entry', async () => {
      const invoke = fixture(root, 'org', async () => success, calls, true, undefined,
        { [id]: { 'target-org': 'other@example.invalid' } });
      await assert.rejects(invoke(), new RegExp(id));
      await assert.rejects(invoke({ resume: true, 'job-id': id }), new RegExp(id));
      await assert.rejects(invoke(), new RegExp(id));
      assert.deepEqual(calls.slice(2), ['start', 'check', 'details']);
    });

    it('preserves partial failure even when the native report exits zero', async () => {
      const invoke = fixture(root, 'org', async () => ({ ...success, status: 'SucceededPartial' }), calls);
      const result = await invoke({ json: false });
      assert.equal(process.exitCode, 68);
      assert.match(result.outputstring, /Fixture deployment report/);
      assert.deepEqual(calls.slice(-3), ['failed', 'commandsPostDeploy:false', 'comment']);
      await assert.rejects(invoke({ resume: true }));
    });

    it('keeps the deployment exit code and coverage tips when report formatting also fails', async () => {
      const invoke = fixture(root, 'org', async () => ({
        ...success, status: 'SucceededPartial', success: false,
        details: { runTestResult: { codeCoverageWarnings: [{ message: 'Fixture coverage below minimum' }] } },
      }), calls, true, { status: 1, stdout: '', stderr: 'Fixture formatter failed' });
      const result = await invoke();
      assert.equal(process.exitCode, 68);
      assert.match(result.outputstring, /Fixture coverage below minimum/);
      assert.match(result.outputstring, /Fixture formatter failed/);
      assert.deepEqual(calls.slice(-3), ['failed', 'commandsPostDeploy:false', 'comment']);
    });

    it('rejects a stale intermediate report before any terminal hooks', async () => {
      const invoke = fixture(root, 'org', async () => ({ ...success, done: false, id: 'other' }), calls);
      await assert.rejects(invoke());
      assert.deepEqual(calls, ['begin', 'commandsPreDeploy:true', 'start', 'check']);
    });

    it('keeps the receipt on timeout and resumes without submitting again', async () => {
      let ready = false;
      const invoke = fixture(root, 'org', async () => ready ? success : new Promise(() => {}), calls);
      // Keep setup from consuming the wait budget. The stalled poll still races a real timer.
      const clock = mock.method(performance, 'now', () => 0);
      const result = await invoke({ wait: 0.001 }).finally(() => clock.mock.restore());
      assert.equal(process.exitCode, 69);
      assert.match(JSON.stringify(result), new RegExp('--resume --job-id ' + id));
      assert.deepEqual(calls, ['begin', 'commandsPreDeploy:true', 'start', 'check']);
      await assert.rejects(invoke());
      ready = true;
      assert.equal((await invoke({ resume: true, 'job-id': id })).success, true);
      assert.equal(calls.filter(call => call === 'start').length, 1);
      assert.equal(calls.filter(call => call === 'notify').length, 1);
    });

    it('allows another process on another org to finish while protecting the pending org', async function () {
      this.timeout(60000);
      const worker = (resource: string) => fork(new URL(import.meta.url), ['deploy-worker', root, resource],
        { execArgv: ['--import=tsx/esm'], silent: true });
      const first = worker('first');
      const children = [first];
      const message = async child => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
          return await Promise.race(['message', 'exit'].map(event => once(child, event, { signal: controller.signal }).then(([value]) => value)));
        } finally {
          clearTimeout(timeout);
          controller.abort();
        }
      };
      try {
        assert.equal(await message(first), 'pending');
        await assert.rejects(fixture(root, 'first', async () => success, calls)());
        assert.deepEqual(calls, []);
        const second = worker('second');
        children.push(second);
        assert.equal(await message(second), 'finished');
        assert.equal(first.connected, true);
        const finished = message(first);
        first.send('finish');
        assert.equal(await finished, 'finished');
      } finally {
        for (const child of children) if (child.exitCode === null) child.kill();
      }
    });
  });
}
