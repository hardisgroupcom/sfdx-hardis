import Start from '../../../src/commands/hardis/project/deploy/start.js';
import { AiProvider } from '../../../src/common/aiProvider/index.js';
import Validate from '../../../src/commands/hardis/project/deploy/validate.js';
import { withClock } from './deploymentClock.js';
import assert from 'node:assert/strict';
import child from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import { PassThrough } from 'node:stream';
import { reinitI18n, SUPPORTED_LOCALES, t } from '../../../src/common/utils/i18n.js';
import { runAsyncDeploy, runDeployJson } from '../../../src/common/utils/asyncDeploy.js';

describe('plain deployment contracts', () => {
  const id = '0Af000000000001AAA';
  const username = 'fixture@example.invalid';
  let previous: typeof process.exitCode;
  let previousData: typeof globalThis.pullRequestData;
  beforeEach(() => {
    previousData = globalThis.pullRequestData;
    globalThis.pullRequestData = undefined;
    previous = process.exitCode;
    process.exitCode = 0;
  });
  afterEach(() => {
    globalThis.pullRequestData = previousData;
    process.exitCode = previous;
  });

  function fixture(beforePoll?: () => void, operation: 'start' | 'validate' = 'start', jobId = id) {
    const logs: string[] = [];
    const calls: string[][] = [];
    const events: any[] = [];
    const command = { ux: { log: (message: string) => logs.push(message) } };
    const state = {
      report: { id: jobId, status: 'Succeeded', success: true, done: true, checkOnly: operation === 'validate', details: {} },
      saved: { checkOnly: false } as Record<string, unknown>,
      beforeFinish: (_report: any) => {},
      tracking: false,
      cache: {} as Record<string, unknown>,
      readCache() { return this.cache; },
      rendered: { status: 0, stdout: 'formatted deployment', stderr: '' },
      submit: async (args: string[], _warnings?: string[]): Promise<any> => {
        calls.push(args);
        return { id: jobId, status: 'Queued' };
      },
    };
    const org = {
      getUsername: () => username,
      tracksSource: async () => state.tracking,
      getConnection: () => ({ metadata: { checkDeployStatus: async () => state.report } }),
    };
    const job = {
      async start(options, prepare, submit) {
        state.saved = options;
        await prepare();
        return { id: await submit(), status: 'Queued' };
      },
      async resume(requested, poll, finish) {
        assert.equal(requested, jobId);
        beforePoll?.();
        const result = await poll(requested, state.saved);
        if (result.done) state.beforeFinish(result);
        if (result.done) await finish(result, state.saved);
        return result;
      },
    };
    const noop = async () => {};
    const actions = {
      emitDeploymentStartEvent: noop,
      executePrePostCommands: noop,
      buildCheckDeployCommitSummary: noop,
      setPullRequestData: noop,
      emitSalesforceRunEvent: async (_, event) => {
        events.push(event);
      },
      comment: noop,
      handlePostDeploymentNotifications: noop,
      checkDeploymentOrgCoverage: noop,
    };
    const invoke = (flags = {}, native = false, interval = 0) =>
      runAsyncDeploy(
        command as any,
        operation,
        { 'target-org': org, ...flags },
        job as any,
        native ? undefined : state.submit,
        actions as any,
        native
          ? undefined
          : async (args) => {
              calls.push(args);
              return state.rendered;
            },
        noop,
        interval,
        () => state.readCache()
      );
    return { state, logs, calls, events, invoke, org };
  }

  it('saves the inferred test level only for local check-only metadata reports', async () => {
    for (const local of [true, false]) {
      const { state, invoke } = fixture(undefined, 'validate');
      await invoke({ async: true, tests: ['ExampleTest'], ...(local ? { 'metadata-dir': 'fixture.zip' } : {}) });
      assert.equal(state.saved.testLevel, local ? 'RunSpecifiedTests' : undefined);
    }
  });

  it('rejects an unfinished terminal snapshot even with matching job and mode', async () => {
    const { state, invoke } = fixture(undefined, 'validate');
    state.beforeFinish = report => { report.terminal.done = false; };
    await assert.rejects(() => invoke({ 'metadata-dir': 'fixture.zip' }), {
      message: t('asyncJobMissing'),
    });
  });

  for (const json of [false, true]) {
    it('renders skipped tests locally without consulting the native cache or advertising a missing JUnit file, json=' + json, async () => {
      const { state, invoke, logs, org } = fixture(undefined, 'validate');
      const connection = org.getConnection();
      org.getConnection = () => ({ ...connection, getApiVersion: () => '66.0' });
      Object.assign(state.report.details, { componentSuccesses: [], componentFailures: [],
        runTestResult: { numTestsRun: 0, numFailures: 0, totalTime: 0 } });
      let cacheReads = 0;
      state.readCache = () => { cacheReads++; return state.cache; };
      let response;
      await assert.doesNotReject(async () => {
        response = await invoke({ 'metadata-dir': 'fixture.zip', junit: true, 'results-dir': 'results', json });
      });
      assert.equal(process.exitCode, 0);
      assert.equal(cacheReads, 0);
      assert.equal(logs.some(line => line.includes('no tests ran')), !json);
      if (json) {
        assert.equal(response.outputstring.result.id, id);
        assert.match(response.outputstring.warnings[0], /no tests ran/);
      } else {
        assert.doesNotMatch(JSON.parse(response.outputstring.stdout).stdout, /junit.xml/);
      }
    });
  }

  for (const coverage of [false, true]) {
    it('warns about plugin formatter failure only for requested coverage, coverage=' + coverage, async () => {
      const { org, invoke, logs, events } = fixture();
      const connection = org.getConnection();
      org.getConnection = () => ({ ...connection, getApiVersion: () => { throw new Error('fixture API unavailable'); } });
      await invoke({ junit: true, 'results-dir': 'results', ...(coverage ? { 'coverage-formatters': ['json'] } : {}) });
      assert.equal(logs.some(line => line.includes('fixture API unavailable')), coverage);
      assert.equal(events[0].coverageExpected, false);
      assert.equal(process.exitCode, 0);
    });
  }

  it('keeps human failure output free of JSON fields', async () => {
    const { state, invoke } = fixture();
    Object.assign(state.report, { success: false, status: 'Failed' });
    state.rendered.stdout = 'Deployment failed';
    assert.deepEqual(Object.keys(await invoke()), ['outputstring']);
  });

  for (const command of [Start, Validate]) {
    it(command.name + ' advertises both async exclusions in flag metadata', () => {
      assert.deepEqual([...command.flags.async.exclusive].sort(), ['resume', 'wait']);
    });
  }

  it('supplies a job-specific results directory for coverage alone', async () => {
    const { org, invoke, calls } = fixture();
    Object.assign(org, { getOrgId: () => 'synthetic-org' });
    await invoke({ 'coverage-formatters': ['json'] });
    assert.deepEqual(calls[1].slice(-4, -1), ['--coverage-formatters', 'json', '--results-dir']);
    assert.match(calls[1].at(-1)!, /[a-f0-9]{64}$/);
  });

  it('keeps the local terminal snapshot out of native validation and metadata deployment', async () => {
    for (const operation of ['validate', 'start'] as const) {
      const { state, invoke } = fixture(undefined, operation);
      let finished = false;
      state.beforeFinish = report => {
        finished = true;
        assert.equal('terminal' in report, false);
      };
      await invoke(operation === 'start' ? { 'metadata-dir': 'fixture.zip' } : {});
      assert.ok(finished);
    }
  });

  it('returns pending without a metadata read at the exact wait deadline', async () => {
    await withClock(async clock => {
      const { org, invoke } = fixture(() => { clock.now = 60000; });
      let reads = 0;
      const connection = org.getConnection();
      org.getConnection = () => { reads++; return connection; };
      const response = await invoke({ wait: 1 });
      assert.equal(reads, 0);
      assert.equal(process.exitCode, 69);
      assert.match(response.outputstring, /InProgress/);
    });
  });

  it('returns the compile diagnostic and a failed exit code without rejecting for a single SOAP failure', async () => {
    const { state, invoke } = fixture();
    Object.assign(state.report, { success: false, status: 'Failed' });
    state.rendered.stdout = JSON.stringify({ status: 1, result: { id, details: {
      componentFailures: { success: false, componentType: 'ApexClass', fullName: 'Example', problem: 'Compile error', problemType: 'Error' },
    } } });
    const available = AiProvider.isAiAvailable;
    AiProvider.isAiAvailable = async () => false;
    const deployment = invoke().finally(() => { AiProvider.isAiAvailable = available; });
    await assert.doesNotReject(deployment);
    const response = await deployment;
    assert.equal(process.exitCode, 1);
    assert.match(response.outputstring, /Compile error/);
    assert.doesNotMatch(response.outputstring, /"componentFailures":\{/);
  });

  it('preserves malformed diagnostic text containing componentFailures', async () => {
    const { state, invoke } = fixture();
    Object.assign(state.report, { success: false, status: 'Failed' });
    state.rendered.stdout = 'broken "componentFailures": {';
    assert.match((await invoke()).outputstring, /componentFailures/);
  });

  for (const operation of ['start', 'validate'] as const) {
    for (const async of [false, true]) {
      it(`rejects standalone --results-dir before reserving ${operation} (async=${async})`, async () => {
        const { invoke, calls, state } = fixture(undefined, operation);
        const original = state.saved;
        await assert.rejects(invoke({ async, 'results-dir': 'my reports' }), /--results-dir.*--junit.*--coverage-formatters/);
        assert.equal(state.saved, original);
        assert.deepEqual(calls, []);
      });
    }
  }

  it('localizes standalone --results-dir errors while keeping JSON errors stable', async () => {
    const language = process.env.SFDX_HARDIS_LANG;
    const english = '--results-dir requires --junit or --coverage-formatters';
    const { invoke, logs, calls, state } = fixture();
    const original = state.saved;
    try {
      for (const locale of SUPPORTED_LOCALES) {
        process.env.SFDX_HARDIS_LANG = locale;
        reinitI18n();
        const message = t('asyncDeployResultsDirRequiresFormatter');
        assert.deepEqual(message.match(/--[a-z-]+/g), ['--results-dir', '--junit', '--coverage-formatters']);
        if (locale === 'en') assert.equal(message, english);
        else assert.notEqual(message, english);
        await assert.rejects(invoke({ 'results-dir': 'reports' }), { message });
        await assert.rejects(invoke({ 'results-dir': 'reports', json: true }), { message: english });
      }
      assert.equal(state.saved, original);
      assert.deepEqual(calls, []);
      assert.deepEqual(logs, []);
    } finally {
      if (language === undefined) delete process.env.SFDX_HARDIS_LANG;
      else process.env.SFDX_HARDIS_LANG = language;
      reinitI18n();
    }
  });

  it('accepts a results directory with coverage alone', async () => {
    const { invoke, calls } = fixture();
    await invoke({ 'coverage-formatters': ['json'], 'results-dir': 'my reports' });
    assert.deepEqual(calls[1].slice(-4), ['--coverage-formatters', 'json', '--results-dir', 'my reports']);
  });

  it('uses the submitted ID for foreground completion and prints recovery and human output once', async () => {
    const { invoke, calls, logs, events } = fixture();
    await invoke({ junit: true, 'results-dir': 'my reports' });
    assert.deepEqual(calls[1], ['report', '--job-id', id, '--target-org', username, '--junit', '--results-dir', 'my reports']);
    assert.equal(events[0].coverageExpected, false);
    assert.equal(logs.filter((line) => line.includes('formatted deployment')).length, 1);
    assert.ok(
      logs.some((line) => line.includes(id + ' Queued (sf hardis:project:deploy:start --resume --job-id ' + id + ')'))
    );
  });

  it('restores source tracking on resume and reports final status without stale failures', async () => {
    const { state, invoke, calls, logs } = fixture();
    state.tracking = true;
    state.cache[id] = { 'target-org': username };
    state.report.details = { componentFailures: [{ problem: 'obsolete' }] };
    const result = await invoke({ resume: true, 'job-id': id });
    assert.equal(result.details, undefined);
    assert.deepEqual(calls, [['resume', '--job-id', id]]);
    assert.ok(logs.some((line) => line.endsWith(id + ' Succeeded')));
  });

  for (const target of ['other@example.invalid', 'alias', undefined]) {
    it('blocks a cached report target of ' + target + ' before invoking the formatter', async () => {
      const { state, invoke, calls, events } = fixture();
      state.cache[id] = { 'target-org': target };
      await assert.rejects(invoke(), { message: t('asyncJobMissing') });
      assert.deepEqual(calls.map(args => args[0]), ['start']);
      assert.deepEqual(events, []);
    });
  }

  it('allows an explicit report when only another long ID shares the prefix', async () => {
    const { state, invoke, calls } = fixture();
    state.cache[id.slice(0, 15) + 'BBB'] = { 'target-org': 'other@example.invalid' };
    await invoke();
    assert.deepEqual(calls[1], ['report', '--job-id', id, '--target-org', username]);
  });

  it('resumes an exact short job ID alongside unrelated cached deployments', async () => {
    const shortId = id.slice(0, 15);
    const { state, invoke, calls } = fixture(undefined, 'start', shortId);
    state.tracking = true;
    state.cache[shortId] = { 'target-org': username };
    state.cache['0Af000000000002AAA'] = { 'target-org': 'other@example.invalid' };
    await assert.doesNotReject(() => invoke({ resume: true, 'job-id': shortId }));
    assert.deepEqual(calls, [['resume', '--job-id', shortId]]);
  });

  it('refuses a short job ID that the CLI could expand to another org', async () => {
    const { state, invoke, calls } = fixture(undefined, 'start', id.slice(0, 15));
    state.cache[id] = { 'target-org': 'other@example.invalid' };
    state.cache[state.report.id] = { 'target-org': username };
    await assert.rejects(invoke(), { message: t('asyncJobMissing') });
    assert.deepEqual(calls.map(args => args[0]), ['start']);
  });

  it('requires the exact job, resolved username and real deploy mode for source tracking', async () => {
    const { state, invoke, calls } = fixture();
    state.tracking = true;
    state.cache[id.slice(0, 15)] = { 'target-org': username };
    for (const entry of [undefined, { 'target-org': 'other@example.invalid' }, { 'target-org': username, 'dry-run': true },
      { 'target-org': username, isMdapi: true }]) {
      if (entry) state.cache[id] = entry;
      await assert.rejects(invoke({ resume: true, 'job-id': id }), { message: t('asyncJobMissing') });
    }
    assert.deepEqual(calls, []);
  });

  it('rejects a different job returned by native resume or report', async () => {
    for (const tracking of [true, false]) {
      const { state, invoke } = fixture();
      state.tracking = tracking;
      state.saved.junit = true;
      state.saved.resultsDir = 'fixture';
      state.cache[id] = { 'target-org': username };
      state.submit = async () => ({ id: id.slice(0, 15) });
      await assert.rejects(invoke({ resume: true, 'job-id': id }), { message: t('asyncJobMissing') });
    }
  });

  it('does not acknowledge a failed source tracking child', async () => {
    const { state, invoke, events } = fixture();
    state.tracking = true;
    state.cache[id] = { 'target-org': username };
    state.rendered.status = 1;
    await assert.rejects(invoke(), { message: t('asyncJobMissing') });
    assert.deepEqual(events, []);
  });

  for (const resume of [false, true]) {
    for (const replaceAt of [2, 3]) {
      it('rejects cache replacement on read ' + replaceAt + ' with resume=' + resume, async () => {
        const { state, invoke, calls, events } = fixture();
        state.tracking = true;
        let reads = 0;
        state.readCache = () => ({ [id]: { 'target-org': ++reads < replaceAt ? username : 'other@example.invalid' } });
        await assert.rejects(invoke(resume ? { resume, 'job-id': id } : {}), { message: t('asyncJobMissing') });
        assert.equal(calls.filter(args => args[0] === 'resume').length, replaceAt === 2 ? 0 : 1);
        assert.deepEqual(events, []);
      });
    }
  }

  for (const json of [true, false]) {
    it('handles empty source tracking results with json=' + json, async () => {
      const { state, invoke, logs } = fixture();
      state.submit = async () => ({ status: 'Nothing to deploy', files: [] });
      const { outputstring } = await invoke({ json });
      assert.equal(outputstring.status, 0);
      assert.equal(logs.length, json ? 0 : 1);
      if (!json) assert.ok(logs[0].endsWith(JSON.parse(outputstring.stdout).stdout));
    });
  }

  it('prints the local failure for a missing manifest', async () => {
    const { invoke, logs } = fixture();
    const { outputstring } = await invoke({ manifest: 'nonexistent-contract-folder/package.xml' }, true);
    assert.match(outputstring, /ENOENT/);
    assert.ok(logs.some((line) => line.endsWith(outputstring)));
  });

  it('preserves the native exit code and prints a rejected submission', async () => {
    const { state, invoke, logs } = fixture();
    state.submit = (args) =>
      runDeployJson(args, [], async () => ({
        status: 7,
        stdout: JSON.stringify({ status: 7, message: 'submission refused' }),
        stderr: '',
      }));
    const { outputstring } = await invoke();
    assert.equal(process.exitCode, 7);
    assert.ok(outputstring.includes(JSON.stringify({ message: 'submission refused' })));
    assert.doesNotMatch(outputstring, /^undefined/);
    assert.ok(logs.some((line) => line.endsWith(outputstring)));
  });

  it('returns a nonzero formatter exit after successful deployment and prints its diagnostic once', async () => {
    const { state, invoke, logs } = fixture();
    state.rendered = { status: 9, stdout: '', stderr: 'formatter unavailable' };
    const { outputstring } = await invoke();
    assert.equal(process.exitCode, 9);
    assert.equal(outputstring.split('formatter unavailable').length, 2);
    assert.ok(logs.some((line) => line.endsWith(outputstring)));
  });

  it('preserves a successful formatter diagnostic for a failed deployment', async () => {
    const { state, invoke } = fixture();
    state.report.status = 'Failed';
    state.report.success = false;
    state.rendered.stdout = 'metadata failure details';
    const { outputstring } = await invoke();
    assert.equal(process.exitCode, 1);
    assert.equal(outputstring.trim(), 'metadata failure details');
  });

  it('keeps an expired foreground wait resumable when the wall clock moves backwards', async () => {
    const original = Date.now;
    const { invoke, logs, org } = fixture(() => {
      Date.now = () => original() - 60000;
    });
    org.getConnection = () => assert.fail('An expired wait must not query metadata');
    try {
      const { outputstring } = await invoke({ wait: 0 });
      assert.equal(process.exitCode, 69);
      assert.ok(logs.some((line) => line.endsWith(outputstring) && line.includes('--resume --job-id ' + id)));
    } finally {
      Date.now = original;
    }
  });

  for (const result of [
    { status: 1, result: { id } },
    { status: 0, result: { id: 'another' } },
  ]) {
    it('rejects inconsistent JSON report ' + JSON.stringify(result), async () => {
      const { state, invoke } = fixture();
      state.rendered.stdout = JSON.stringify(result);
      await assert.rejects(invoke({ json: true }), { message: t('asyncJobMissing') });
    });
  }

  for (const stderr of ['formatter warning', '  ']) {
    it('keeps JSON off the console and forwards only nonblank stderr ' + JSON.stringify(stderr), async () => {
      const { state, invoke, logs } = fixture();
      state.rendered = { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr };
      const { outputstring } = await invoke({ json: true });
      assert.equal(Object.hasOwn(outputstring, 'warnings'), false);
      assert.equal(logs.length, stderr.trim() ? 2 : 1);
      if (stderr.trim()) assert.ok(logs[1].endsWith(stderr));
    });
  }

  it('yields to the event loop before polling a pending deployment again', async () => {
    const { invoke, org, state } = fixture();
    let reads = 0;
    let yielded = false;
    org.getConnection = () => ({
      metadata: {
        checkDeployStatus: async () => {
          if (++reads === 1) {
            setTimeout(() => {
              yielded = true;
            }, 0);
            return { ...state.report, status: 'InProgress', done: false, success: false };
          }
          assert.ok(yielded);
          return state.report;
        },
      },
    });
    await invoke({}, false, 10);
    assert.ok(reads >= 2);
  });

  for (const tracking of [false, true]) {
    for (const json of [false, true]) {
      const command = tracking ? 'resume' : 'report';
      it('preserves forced colour only for human ' + command + ' output with json=' + json, async () => {
        const { invoke, state } = fixture();
        state.tracking = tracking;
        if (tracking) state.cache[id] = { 'target-org': username };
        const original = child.spawn;
        const previousColor = process.env.FORCE_COLOR;
        const calls: Array<{ args: string; color?: string }> = [];
        try {
          process.env.FORCE_COLOR = '2';
          child.spawn = ((file: string, args: string[], options: child.SpawnOptions) => {
            calls.push({ args: [file, ...args].join(' ').replaceAll('"', ''), color: options.env?.FORCE_COLOR });
            const proc = Object.assign(new EventEmitter(), { stdout: new PassThrough() });
            queueMicrotask(() => {
              proc.stdout.end(JSON.stringify({ status: 0, result: { id } }));
              proc.emit('close', 0);
            });
            return proc;
          }) as unknown as typeof child.spawn;
          syncBuiltinESMExports();
          const { outputstring } = await invoke({ json }, true);
          const sf = process.platform === 'win32' ? 'sf.cmd' : 'sf';
          const target = tracking ? '' : ' --target-org ' + username;
          assert.deepEqual(calls.map(call => call.args.trim()), [
            sf + ' project deploy start --async --target-org ' + username + ' --json',
            sf + ' project deploy ' + command + ' --job-id ' + id + target + (json ? ' --json' : ''),
          ]);
          assert.equal(calls[0].color, '0');
          assert.equal(calls[1].color, json ? '0' : '2');
          assert.equal(process.env.FORCE_COLOR, '2');
          if (json) assert.equal(outputstring.result.id, id);
        } finally {
          child.spawn = original;
          syncBuiltinESMExports();
          if (previousColor === undefined) delete process.env.FORCE_COLOR;
          else process.env.FORCE_COLOR = previousColor;
        }
      });
    }
  }

  it('bounds foreground reads at the terminal summary and details', async () => {
    const { org, state, invoke } = fixture();
    let reads = 0;
    org.getConnection = () => ({
      metadata: {
        checkDeployStatus: async () => {
          assert.ok(++reads <= 2, 'polled again after terminal details');
          return state.report;
        },
      },
    });
    await invoke({ wait: 1 }, false, 1);
    assert.equal(reads, 2);
  });
});
