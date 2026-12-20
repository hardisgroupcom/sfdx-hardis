import assert from 'node:assert/strict';
import child from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs, { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { mock } from 'node:test';
import timers from 'node:timers/promises';
import {
  formatSmartCoverage,
  directSmartCheckTarget,
  reserveSmartSources,
  runSmartCheck,
  type SmartPlan,
} from '../../../src/common/utils/asyncSmartDeploy.js';
import { smartSteps } from '../../../src/common/utils/asyncSmartSteps.js';
import { t } from '../../../src/common/utils/i18n.js';

describe('Smart checkout ownership and recovery', () => {
  let root: string;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const env = { SystemRoot: process.env.SystemRoot, SFDX_DEPLOY_WAIT_MINUTES: process.env.SFDX_DEPLOY_WAIT_MINUTES };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'smart-recovery-'));
  });
  afterEach(() => {
    mock.restoreAll();
    syncBuiltinESMExports();
    Object.defineProperty(process, 'platform', platform);
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });

  const reserve = (wait = 0) => reserveSmartSources(root, wait, root);
  const lock = () => join(root, readdirSync(root)[0]);
  const marker = () => readdirSync(lock())[0];
  const scope = (boot: string) =>
    createHash('sha256')
      .update(hostname() + ':' + boot)
      .digest('hex');

  function linux() {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const read = fs.readFileSync;
    const link = fs.readlinkSync;
    mock.method(fs, 'readFileSync', (file, ...args) =>
      file === '/proc/sys/kernel/random/boot_id' ? 'boot\n' : read(file, ...args)
    );
    mock.method(fs, 'readlinkSync', (file, ...args) =>
      file === '/proc/self/ns/pid' ? 'pid:[42]' : link(file, ...args)
    );
    syncBuiltinESMExports();
  }

  it('scopes Linux ownership to both the boot and PID namespace', async () => {
    linux();
    const release = await reserve();
    assert.equal(marker().split('-')[0], scope('bootpid:[42]'));
    release();
  });

  for (const [status, output, trusted] of [
    [0, '123\n', true],
    [1, '123', false],
    [0, 'bad', false],
  ] as const) {
    it(`trusts Windows boot ticks only on successful numeric output (${status}, ${output.trim()})`, async () => {
      Object.defineProperty(process, 'platform', { value: 'win32' });
      process.env.SystemRoot = root;
      mock.method(child, 'spawn', () => {
        const proc = Object.assign(new EventEmitter(), { stdout: new PassThrough() });
        queueMicrotask(() => {
          proc.stdout.end(output);
          proc.emit('close', status);
        });
        return proc;
      });
      syncBuiltinESMExports();
      const release = await reserve();
      assert.equal(marker().split('-')[0], trusted ? scope('123') : 'unknown');
      release();
    });
  }

  it('does not launch PowerShell on other platforms even with SystemRoot', async () => {
    Object.defineProperty(process, 'platform', { value: 'freebsd' });
    process.env.SystemRoot = root;
    const spawn = mock.method(child, 'spawn', () => {
      throw Error('unexpected command');
    });
    syncBuiltinESMExports();
    const release = await reserve();
    assert.equal(spawn.mock.callCount(), 0);
    release();
  });

  function clock() {
    let now = 0;
    const waits: number[] = [];
    mock.method(performance, 'now', () => now);
    const delay = timers.setTimeout;
    mock.method(timers, 'setTimeout', async (ms, value, options) => {
      if (options?.signal) return delay(ms, value, options);
      waits.push(ms);
      now += ms;
    });
    syncBuiltinESMExports();
    return waits;
  }

  it('waits for a protected owner at the maximum PID until the exact deadline', async () => {
    linux();
    await reserve();
    renameSync(join(lock(), marker()), join(lock(), marker().replace(`-${process.pid}-`, '-2147483647-')));
    const waits = clock();
    const probes: unknown[] = [];
    mock.method(process, 'kill', (pid, signal) => {
      probes.push([pid, signal]);
      if (probes.length > 3) throw Error('excessive retries');
      throw Object.assign(Error('protected'), { code: 'EPERM' });
    });
    await assert.rejects(reserve(100));
    assert.deepEqual(waits, [100]);
    assert.deepEqual(probes, [
      [2147483647, 0],
      [2147483647, 0],
    ]);
    assert.ok(marker().includes('-2147483647-'));
  });

  it('allows exactly one retry for an empty checkout directory', async () => {
    linux();
    await reserve();
    rmSync(join(lock(), marker()));
    const waits = clock();
    await assert.rejects(reserve(400));
    assert.deepEqual(waits, [100]);
    assert.deepEqual(readdirSync(lock()), []);
  });

  const id = '0Af000000000001AAA';
  const orgId = '00D000000000001';
  const context = { testlevel: 'NoTestRun', testClasses: '', label: 'package', delta: false, started: 1 };
  const resume = { resume: true, 'job-id': id };
  it('ignores a non-finite percentage in a valid JSON summary', async () => {
    const report = { id, done: true, checkOnly: true, status: 'Succeeded' };
    const result = await formatSmartCoverage(
      report,
      'target',
      root,
      true,
      async (_, args) => {
        const dir = join(args[args.indexOf('--results-dir') + 1], 'coverage');
        fs.mkdirSync(dir);
        writeFileSync(join(dir, 'coverage.json'), '{}');
        writeFileSync(join(dir, 'coverage-summary.json'), '{"total":{"lines":{"pct":1e400}}}');
        return { status: 0, stdout: JSON.stringify({ result: report }), stderr: '' };
      },
      {}
    );
    assert.equal(result, undefined);
  });

  it('rejects a malformed string org identifier from an otherwise usable connection', () => {
    assert.equal(
      directSmartCheckTarget(
        {
          getUsername: () => 'target',
          metadata: { checkDeployStatus() {} },
          getAuthInfoFields: () => ({ orgId: 'invalid' }),
        },
        'target'
      ),
      undefined
    );
  });

  function fixture(plan: SmartPlan = { args: ['deploy'], context: { ...context } }) {
    const commands: string[] = [];
    const recoveries: (string | undefined)[] = [];
    const reports: any[] = [];
    const completed: boolean[] = [];
    const metadata = {
      deployRecentValidation: async () => {
        commands.push('quick');
        return id;
      },
      checkDeployStatus: async () => reports.shift(),
    };
    const org = { getOrgId: () => orgId, getUsername: () => 'target', getConnection: () => ({ metadata }) };
    const job = {
      async start(_options, prepare, submit) {
        await prepare();
        return { id: await submit(), status: 'Queued' };
      },
      async resume(requested, inspect, finish) {
        recoveries.push(requested);
        const options = { context: plan.context };
        const report = await inspect(id, options);
        if (report.done) await finish(report, options);
        return report;
      },
    };
    const invoke = (flags: Record<string, unknown>, response?: unknown, revision = async () => 'a'.repeat(40)) =>
      runSmartCheck(
        org as any,
        flags,
        async (target) => {
          Object.assign(target, plan);
          return response;
        },
        async (report) => {
          completed.push(report.success);
        },
        job as any,
        async (command) => {
          commands.push(command);
          return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
        },
        undefined,
        25,
        undefined,
        revision
      );
    return { commands, recoveries, reports, completed, invoke, metadata, job };
  }

  it('submits an explicit plan even when preparation also returns a null deployment ID', async () => {
    const f = fixture();
    const result = await f.invoke({ async: true, check: true }, { deployId: null });
    assert.deepEqual(f.commands, [process.platform === 'win32' ? 'sf.cmd' : 'sf']);
    assert.equal(result.deployId, id);
  });

  for (const field of ['testlevel', 'label']) {
    it(`rejects a saved context missing only ${field} before reading status`, async () => {
      const f = fixture({ context: { ...context, [field]: '' } });
      const read = mock.method(f.metadata, 'checkDeployStatus');
      await assert.rejects(f.invoke(resume), { message: t('asyncJobMissing') });
      assert.equal(read.mock.callCount(), 0);
    });
  }

  it('never substitutes a supplied ID when the saved receipt is uncertain', async () => {
    const f = fixture();
    const recover = mock.method(f.job, 'resume', async () => { throw Error(t('asyncJobUnknown')); });
    await assert.rejects(f.invoke(resume), { message: t('asyncJobUnknown') });
    assert.deepEqual(recover.mock.calls.map(call => call.arguments[0]), [undefined]);
  });

  it('never retries an unknown status error after inspecting the saved job', async () => {
    const f = fixture();
    f.metadata.checkDeployStatus = async () => {
      throw Error(t('asyncJobUnknown'));
    };
    await assert.rejects(f.invoke(resume), { message: t('asyncJobUnknown') });
    assert.deepEqual(f.recoveries, [undefined]);
  });

  it('honours zero foreground wait from the environment', async () => {
    clock();
    process.env.SFDX_DEPLOY_WAIT_MINUTES = '0';
    const f = fixture();
    const read = mock.method(f.metadata, 'checkDeployStatus');
    await assert.rejects(f.invoke({ check: true }), { name: 'DeploymentStillRunning' });
    assert.equal(read.mock.callCount(), 0);
  });

  it('paces foreground status requests until completion', async () => {
    const waits = clock();
    const f = fixture();
    const done = { id, checkOnly: true, status: 'Succeeded', success: true, done: true, details: {} };
    f.reports.push({ ...done, done: false, status: 'Pending', success: false }, done, done);
    await f.invoke({ check: true, wait: 1 });
    assert.deepEqual(waits, [25]);
    assert.deepEqual(f.completed, [true]);
  });

  it('finishes and removes a failed split plan without staging the next manifest', async () => {
    const file = join(root, 'package.xml');
    writeFileSync(file, '<Package/>');
    const steps = smartSteps([file]);
    const dir = join(tmpdir(), 'hardis-smart-plan-' + steps.token);
    try {
      const f = fixture({ context: { ...context, steps, real: true } });
      f.reports.push({ id, checkOnly: false, status: 'Failed', done: true, success: false, details: {} });
      await assert.rejects(f.invoke(resume), { message: id + ' Failed - ' + t('asyncSmartStepReleased') });
      assert.equal(existsSync(dir), false);
      assert.deepEqual(f.commands, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not treat a partially successful validation as success', async () => {
    // Submission fingerprints the configuration, here no smartConfig. Only proven plans complete.
    const config = createHash('sha256').update(JSON.stringify(null)).digest('hex');
    const f = fixture({ args: ['deploy'], context: { ...context, config } });
    f.reports.push({ id, checkOnly: true, status: 'SucceededPartial', done: true, success: true, details: {} });
    assert.equal((await f.invoke(resume)).success, false);
    assert.deepEqual(f.completed, [false]);
  });

  for (const [reason, plan] of [
    ['two submission paths', { args: ['deploy'], quickValidation: id, context: { ...context, real: true } }],
    ['malformed validation ID', { quickValidation: 'invalid', context: { ...context, real: true } }],
    ['validation-only context', { quickValidation: id, context: { ...context } }],
  ] as const) {
    it(`rejects Quick Deploy with ${reason} before submission`, async () => {
      const f = fixture({ ...plan, args: 'args' in plan ? [...plan.args] : undefined });
      await assert.rejects(f.invoke({ async: true }), { message: t('asyncSmartUnsupported') });
      assert.deepEqual(f.commands, []);
    });
  }

  it('rejects a real agent plan before requesting a deployment revision', async () => {
    const f = fixture({ args: ['deploy'], context: { ...context, real: true } });
    let revisions = 0;
    await assert.rejects(
      f.invoke({ async: true, agent: true }, undefined, async () => String(++revisions)),
      { message: t('asyncSmartUnsupported') }
    );
    assert.equal(revisions, 0);
    assert.deepEqual(f.commands, []);
  });

  it('rejects a checkout revision change during preparation', async () => {
    const f = fixture({ args: ['deploy'], context: { ...context, real: true } });
    let revisions = 0;
    await assert.rejects(
      f.invoke({ async: true }, undefined, async () => String(++revisions)),
      { message: t('asyncSmartUnsupported') }
    );
    assert.deepEqual(f.commands, []);
  });

  function limitCheckoutAttempts(limit: number) {
    const mkdir = fs.mkdirSync;
    let attempts = 0;
    mock.method(fs, 'mkdirSync', (path, options) => {
      if (String(path).startsWith(join(root, 'hardis-smart-'))) {
        assert.ok(++attempts <= limit, 'repeated checkout without progress');
      }
      return mkdir(path, options);
    });
    syncBuiltinESMExports();
    return () => attempts;
  }

  it('bounds checkout recovery to one stale generation', async () => {
    linux();
    await reserve();
    renameSync(join(lock(), marker()), join(lock(), marker().replace('-' + process.pid + '-', '-2147483647-')));
    mock.method(process, 'kill', () => {
      throw Object.assign(Error('gone'), { code: 'ESRCH' });
    });
    const attempts = limitCheckoutAttempts(2);
    (await reserve())();
    assert.equal(attempts(), 2);
    assert.deepEqual(readdirSync(root), []);
  });

  it('bounds malformed checkout rejection to one attempt', async () => {
    linux();
    await reserve();
    renameSync(join(lock(), marker()), join(lock(), 'unknown.clean'));
    const attempts = limitCheckoutAttempts(1);
    await assert.rejects(reserve(), { message: t('asyncSmartSourcesLocked', { lock: lock() }) });
    assert.equal(attempts(), 1);
    assert.deepEqual(readdirSync(lock()), ['unknown.clean']);
  });

  it('bounds Smart resume to one pending snapshot', async () => {
    clock();
    const f = fixture();
    let reads = 0;
    f.metadata.checkDeployStatus = async () => {
      assert.equal(++reads, 1, 'resume requested another snapshot');
      return { id, done: false, success: false, checkOnly: true, status: 'Pending' };
    };
    await f.invoke(resume);
    assert.equal(reads, 1);
    assert.deepEqual(f.completed, []);
  });

  it('bounds receipt traversal to one read per transition', async () => {
    const { currentSmartStep } = await import('../../../src/common/utils/asyncSmartSteps.js');
    const file = join(root, 'manifest.xml');
    writeFileSync(file, '<Package/>');
    const steps = smartSteps([file]);
    const dir = join(tmpdir(), 'hardis-smart-plan-' + steps.token);
    try {
      const next = '0Af000000000002AAA';
      await currentSmartStep(steps, id).advance(
        {},
        async () => () => {},
        async () => next
      );
      const read = fs.readFileSync;
      let reads = 0;
      mock.method(fs, 'readFileSync', (path, ...args) => {
        if (path === join(dir, '1')) assert.equal(++reads, 1, 'receipt visited twice');
        return read(path, ...args);
      });
      syncBuiltinESMExports();
      assert.equal(currentSmartStep(steps, id).id, next);
      assert.equal(reads, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  for (const boundary of ['before request', 'on response', 'after response', 'retry limit']) {
    it('bounds polling for ' + boundary, async () => {
      const { readDeployStatus } = await import('../../../src/common/utils/asyncDeployPoll.js');
      let now = boundary === 'before request' ? 100 : 0;
      mock.method(performance, 'now', () => now);
      const signals: AbortSignal[] = [];
      const waits: number[] = [];
      mock.method(timers, 'setTimeout', async (ms, _value, options) => {
        if (options?.signal) {
          signals.push(options.signal);
          return new Promise<void>(() => {});
        }
        assert.ok(waits.length < 2, 'unexpected third backoff');
        waits.push(ms);
        now += ms;
      });
      syncBuiltinESMExports();
      const report = { id, done: false, success: false, checkOnly: true, status: 'Pending' };
      let reads = 0;
      const checkDeployStatus = async () => {
        reads++;
        if (boundary === 'on response') now = 100;
        if (boundary === 'retry limit') {
          assert.ok(reads <= 3, 'fourth transient read');
          throw Object.assign(Error('DNS failure'), { code: 'EAI_AGAIN' });
        }
        return report;
      };
      const org = { getConnection: () => ({ metadata: { checkDeployStatus } }) };
      const result = readDeployStatus(org as any, id, 100, 10);
      if (boundary === 'retry limit') {
        await assert.rejects(result, { code: 'EAI_AGAIN' });
        assert.deepEqual(waits, [10, 10]);
        assert.equal(reads, 3);
      } else {
        assert.equal(
          await result,
          boundary === 'after response' ? report : undefined,
          'deadline must exclude late responses'
        );
        assert.equal(reads, boundary === 'before request' ? 0 : 1);
      }
      assert.equal(signals.length, reads);
      assert.ok(
        signals.every((signal) => signal.aborted),
        'request timer still active'
      );
    });
  }
});
