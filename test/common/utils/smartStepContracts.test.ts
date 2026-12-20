import assert from 'node:assert/strict';
import child, { execFileSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { checkSmartRevision, currentSmartStep, smartSteps } from '../../../src/common/utils/asyncSmartSteps.js';
import { UncertainReceipt } from '../../../src/common/utils/uncertainReceipt.js';
import { t } from '../../../src/common/utils/i18n.js';

describe('Smart step contracts', () => {
  const [first, second, third] = ['1', '2', '3'].map((n) => '0Af' + n.repeat(12));
  const unsupported = { message: t('asyncSmartUnsupported') };
  const uncertain = { message: t('asyncSmartStepUnknown', { step: 2, candidate: t('choiceNo') }) + ' ' + t('asyncJobUnknown') };
  const conflict = { code: 'EEXIST', message: t('asyncJobPending') };
  let root: string;
  let files: string[];
  let receipts: string[];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'smart-contract-'));
    receipts = [];
    files = ['a.xml', 'b.xml'].map((name) => {
      const path = join(root, name);
      writeFileSync(path, name);
      return path;
    });
  });
  afterEach(() => {
    for (const path of [...receipts, root]) rmSync(path, { recursive: true, force: true });
  });
  function plan(paths: string[]) {
    const steps = smartSteps(paths);
    receipts.push(join(tmpdir(), 'hardis-smart-plan-' + steps.token));
    return steps;
  }

  it('allows the live submitter to finish publishing an empty receipt without replay', async () => {
    const steps = plan(files);
    const jobs = join(root, 'jobs');
    const job = new AsyncJob('fixture', 'smart', value => value === first, jobs);
    const noop = async () => {};
    await job.start({}, noop, async () => first);
    const observe = () => job.resume(first, async id => {
      assert.equal(currentSmartStep(steps, id).id, second);
      return { id, status: 'Queued', done: false, success: false };
    }, noop);
    await currentSmartStep(steps, first).advance({}, async () => noop, async () => {
      await assert.rejects(observe(), error => error instanceof Error && error.message.startsWith(uncertain.message));
      return second;
    });
    assert.equal((await observe()).status, 'Queued');
  });

  it('keeps ordinary Smart report errors retryable and masks a concurrent uncertainty claim', async () => {
    const steps = plan(files);
    const jobs = join(root, 'jobs');
    const job = new AsyncJob('fixture', 'smart', value => value === first, jobs);
    const noop = async () => {};
    await job.start({}, noop, async () => first);
    const pending = join(jobs, fs.readdirSync(jobs)[0]);
    const { token } = JSON.parse(fs.readFileSync(join(pending, 'state.json'), 'utf8'));
    const failure = new Error('status unavailable');
    await assert.rejects(job.resume(first, async () => { throw failure; }, noop), error => error === failure);
    writeFileSync(join(receipts[0], '1'), 'private malformed receipt');
    await assert.rejects(job.resume(first, async () => {
      writeFileSync(join(pending, token, 'uncertain'), '');
      currentSmartStep(steps, first);
      throw failure;
    }, noop), { message: uncertain.message + ' smart ' + first + ' ' + t('asyncJobReconcile', { pending, token }) });
  });

  for (const interrupted of [true, false]) {
    it('reconciles an uncertain Smart step without replay, interrupted = ' + interrupted, async () => {
      const steps = plan(files);
      const jobs = join(root, 'jobs');
      const job = () => new AsyncJob('fixture', 'smart', value => value === first, jobs);
      let submissions = 0;
      let completions = 0;
      let reports = 0;
      const start = () => job().start({}, async () => {}, async () => { submissions++; return first; });
      await start();
      const pending = join(jobs, fs.readdirSync(jobs)[0]);
      const { token } = JSON.parse(fs.readFileSync(join(pending, 'state.json'), 'utf8'));
      const receipt = join(receipts[0], '1');
      if (interrupted) writeFileSync(receipt, '');
      const resume = () => job().resume(first, async id => {
        reports++;
        await currentSmartStep(steps, id).advance({}, async () => () => {}, async () => {
          submissions++;
          const stdout = JSON.stringify({ status: 0, result: { id: second } });
          UncertainReceipt.check({ status: 1, stdout, stderr: '' });
          throw new Error('private transport detail');
        });
        return { id, status: 'Succeeded', done: true, success: true };
      }, async () => { completions++; });
      const reconcile = 'smart ' + first + ' ' + t('asyncJobReconcile', { pending, token });
      const detail = t('asyncSmartStepUnknown', { step: 2, candidate: t(interrupted ? 'choiceNo' : 'choiceYes') });
      await assert.rejects(resume(), { message: detail + ' ' + t('asyncJobUnknown') + ' ' + reconcile });
      await assert.rejects(start(), { message: interrupted ? t('asyncJobPending') + ' smart ' + first : reconcile });
      await assert.rejects(resume(), { message: interrupted ? detail + ' ' + t('asyncJobUnknown') + ' ' + reconcile : reconcile });
      assert.equal(fs.readFileSync(receipt, 'utf8'), '');
      if (!interrupted) assert.equal(fs.readFileSync(receipt + '.candidate', 'utf8'), second);
      assert.equal(submissions, interrupted ? 1 : 2);
      assert.equal(reports, interrupted ? 2 : 1);
      assert.equal(completions, 0);
    });
  }

  for (const whole of [true, false]) {
    it('stops on a missing Smart plan ' + (whole ? 'directory' : 'index') + ' without disclosing paths', () => {
      const steps = plan(files);
      const index = join(receipts[0], 'paths');
      rmSync(whole ? receipts[0] : index, { recursive: true });
      const message = t('asyncSmartPlanMissing', { token: steps.token });
      assert.ok(message.includes(steps.token));
      for (let attempt = 0; attempt < 2; attempt++) {
        assert.throws(() => currentSmartStep(steps, first), (error: Error) => {
          assert.equal(error.message, message);
          assert.equal(JSON.stringify({ ...error, message: error.message }), JSON.stringify({ message }));
          return true;
        });
        assert.equal(fs.existsSync(index), false);
        assert.equal(fs.existsSync(receipts[0]), !whole);
      }
    });
  }

  it('does not classify other plan read errors as missing', () => {
    const steps = plan(files);
    rmSync(receipts[0], { recursive: true });
    writeFileSync(receipts[0], 'blocked');
    assert.throws(() => currentSmartStep(steps, first), { code: 'ENOTDIR' });
  });

  it('requires a clean checkout only when requested and returns the exact revision', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    git('init', '-q');
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgSign=false',
      'commit',
      '-qm',
      'fixture'
    );
    const head = git('rev-parse', 'HEAD');
    const cwd = process.cwd();
    try {
      process.chdir(root);
      await assert.doesNotReject(async () => assert.equal(await checkSmartRevision(true), head));
      writeFileSync(files[0], 'changed');
      await assert.rejects(checkSmartRevision(true), unsupported);
      await assert.doesNotReject(async () => assert.equal(await checkSmartRevision(false), head));
    } finally {
      process.chdir(cwd);
    }
  });

  it('rejects a successful Git response without a usable revision', async () => {
    const spawn = child.spawn;
    try {
      // Return real, successful non-hash output only for the revision query.
      child.spawn = ((cmd: string, args: string[], options: object) =>
        spawn(cmd, cmd === 'git' && args[0] === 'rev-parse' ? ['--version'] : args, options)) as typeof spawn;
      syncBuiltinESMExports();
      await assert.rejects(checkSmartRevision(false), unsupported);
    } finally {
      child.spawn = spawn;
      syncBuiltinESMExports();
    }
  });

  it('rejects empty plans and repeated manifest paths', () => {
    assert.throws(() => plan([]), unsupported);
    assert.throws(() => plan([files[0], files[0]]), unsupported);
  });

  it('recovers each next manifest and ordered totals without replaying completed uploads', async () => {
    const steps = plan(files);
    const resume = () => currentSmartStep(steps, first);
    const events: string[] = [];
    const stage = async (file: string) => {
      events.push('stage ' + file);
      return () => {
        events.push('restore ' + file);
      };
    };
    const submit = async (file: string) => {
      events.push('submit ' + file);
      return file === files[0] ? second : third;
    };
    const start = resume();
    assert.deepEqual([start.id, start.manifest, start.previous], [first, files[0], []]);
    assert.equal(await start.advance({ numberComponentsDeployed: 2 }, stage, submit), second);
    // A recovery pass must progress past each saved receipt, even when more steps remain.
    const read = fs.readFileSync;
    const seen: string[] = [];
    const next = (() => {
      try {
        fs.readFileSync = new Proxy(read, {
          apply(target, receiver, args) {
            if (args[0] === join(start.dir, '1')) {
              seen.push(args[0]);
              assert.equal(seen.length, 1, 'recovery revisited the same transition');
            }
            return Reflect.apply(target, receiver, args);
          },
        });
        syncBuiltinESMExports();
        return resume();
      } finally {
        fs.readFileSync = read;
        syncBuiltinESMExports();
      }
    })();
    assert.deepEqual(seen, [join(start.dir, '1')]);
    assert.deepEqual([next.id, next.manifest, next.previous.map((x) => x.componentsDeployed)], [second, files[1], [2]]);
    assert.equal(await next.advance({ numberComponentsDeployed: 5 }, stage, submit), third);
    assert.deepEqual(
      events,
      files.flatMap((file) => ['stage ', 'submit ', 'restore '].map((action) => action + file))
    );
    const end = resume();
    assert.deepEqual([end.id, end.manifest, end.previous.map((x) => x.componentsDeployed)], [third, undefined, [2, 5]]);
    await assert.rejects(end.advance({}, stage, submit), { message: t('asyncJobMissing') });
    await assert.rejects(start.advance({}, stage, submit), conflict);
    assert.deepEqual(
      events.filter((e) => e.startsWith('submit ')),
      files.map((file) => 'submit ' + file)
    );
    assert.equal(resume().id, third);
  });

  for (const hint of [false, true]) {
    it('identifies step 3 safely on failure and resume with candidate present = ' + hint, async () => {
      const steps = plan(files);
      const resume = () => currentSmartStep(steps, first);
      const stage = async () => () => {};
      await resume().advance({}, stage, async () => second);
      const step = resume();
      const expected = t('asyncSmartStepUnknown', { step: 3, candidate: t(hint ? 'choiceYes' : 'choiceNo') })
        + ' ' + t('asyncJobUnknown');
      const safe = (error: Error) => {
        assert.equal(error.message, expected);
        assert.equal(JSON.stringify({ ...error, message: error.message }), JSON.stringify({ message: expected }));
        assert.equal(error.cause, undefined);
        return true;
      };
      let calls = 0;
      const attempt = () => step.advance({}, stage, async () => {
        calls++;
        if (hint) {
          const stdout = JSON.stringify({ status: 0, result: { id: third } });
          UncertainReceipt.check({ status: 1, stdout, stderr: '' });
        }
        throw new Error('private transport detail ' + files[1]);
      });
      await assert.rejects(attempt(), safe);
      const receipt = join(step.dir, '2');
      assert.equal(fs.readFileSync(receipt, 'utf8'), '');
      assert.equal(fs.existsSync(receipt + '.candidate'), hint);
      if (hint) assert.equal(fs.readFileSync(receipt + '.candidate', 'utf8'), third);
      assert.throws(resume, safe);
      await assert.rejects(attempt(), conflict);
      assert.equal(calls, 1);
      for (const invalid of ['private malformed receipt', 'null', '{}']) {
        writeFileSync(receipt, invalid);
        assert.throws(resume, safe);
      }
    });
  }

  for (const id of ['malformed', first]) {
    it(
      'leaves an uncertain claim after a ' + (id === first ? 'repeated' : 'malformed') + ' response and refuses replay',
      async () => {
        const steps = plan(files);
        const resume = () => currentSmartStep(steps, first);
        const step = resume();
        let restored = 0;
        let uploads = 0;
        const advance = () =>
          step.advance(
            {},
            async () => () => {
              restored++;
            },
            async () => {
              uploads++;
              return id;
            }
          );
        await assert.rejects(advance(), uncertain);
        assert.equal(restored, 1);
        assert.throws(resume, uncertain);
        await assert.rejects(advance(), conflict);
        assert.equal(uploads, 1);
        assert.equal(restored, 2);
      }
    );
  }
});
