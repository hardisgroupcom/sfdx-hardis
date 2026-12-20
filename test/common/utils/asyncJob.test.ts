import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from '../../../src/common/utils/i18n.js';
import { AsyncJob, definitiveCompletionFailure, NoSubmission } from '../../../src/common/utils/asyncJob.js';

describe('resource reservations across CLI processes', () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'async-job-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function worker(resource: string, mode: string, directory = '', run = '1') {
    const script = fileURLToPath(new URL('./asyncJobWorker.ts', import.meta.url));
    return new Promise<number>((resolve, reject) => {
      const env = run ? { ...process.env, GITHUB_REPOSITORY_ID: 'fixture', GITHUB_RUN_ID: run, GITHUB_REF: 'refs/heads/main' } : process.env;
      execFile(process.execPath, ['--import', 'tsx/esm', script, root, resource, mode, directory], { env }, (error, stdout) => {
        if (error && (error.signal || error.killed || typeof error.code !== 'number')) {
          reject(new Error('Reservation worker did not exit normally'));
          return;
        }
        const code = Number(error?.code ?? 0);
        if (mode === 'contend') {
          const implementation = createHash('sha256').update(AsyncJob.toString()).digest('hex');
          const receipts = stdout.split(/\r?\n/).filter(line => line.startsWith('reservation:'));
          const expected = `reservation:${resource}:${implementation}:${code === 0 ? 'submitted' : 'reserved'}`;
          if (receipts.length !== 1 || receipts[0] !== expected) {
            reject(new Error('Missing or inconsistent reservation worker evidence'));
            return;
          }
        }
        resolve(code);
      });
    });
  }
  const events = () => readFileSync(join(root, 'events'), 'utf8').trim().split('\n');

  describe('completion contention', () => {
    const noop = async () => {};
    const report = async (id: string) => ({ id, status: 'Succeeded', success: true, done: true });
    const client = () => new AsyncJob('a', 'start', id => id === 'job' || id === 'next', root);

    const title = 'preserves a masked hook failure without replay when the uncertain marker cannot be linked';
    it(title, () => checkLinkFailure({ code: 'ENOSPC' }, 'ENOSPC'));
    it(title + ' (missing storage code)', () => checkLinkFailure({}, 'EUNKNOWN'));

    async function checkLinkFailure(fault: { code?: string }, expectedCode: string) {
      let submits = 0;
      let reports = 0;
      let effects = 0;
      let faults = 0;
      const start = () => client().start({}, noop, async () => { submits++; return 'job'; });
      await start();
      const pending = join(root, readdirSync(root)[0]);
      const { token } = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8'));
      const dir = join(pending, token);
      const secret = 'fixture-hook-' + root.slice(-6);
      const failure = new Error('hook failed token=' + secret);
      const resume = (key?: string) => client().resume(key, async id => {
        reports++;
        return report(id);
      }, async () => { effects++; throw failure; });
      const link = fs.linkSync;
      const secrets = globalThis.sfdxHardisRegisteredSecrets;
      assert.ok(secrets);
      secrets.add(secret);
      try {
        fs.linkSync = (source, destination) => {
          if (destination === join(dir, 'uncertain')) {
            faults++;
            throw Object.assign(new Error('private storage detail'), fault);
          }
          link(source, destination);
        };
        syncBuiltinESMExports();
        await assert.rejects(resume('job'), (error: Error) => {
          assert.ok(error.cause === failure, 'expected the original hook error as cause');
          assert.equal(error.message, `hook failed token=***\n${expectedCode}\nstart job ` + t('asyncJobReconcile', { pending, token }));
          return true;
        });
      } finally {
        fs.linkSync = link;
        syncBuiltinESMExports();
        secrets.delete(secret);
      }
      assert.equal(faults, 1);
      assert.ok(readdirSync(dir).includes('completing'));
      assert.ok(!readdirSync(dir).includes('uncertain'));
      const reserved = { message: t('asyncJobPending') };
      await assert.rejects(resume(), reserved);
      await assert.rejects(resume('job'), reserved);
      await assert.rejects(start(), reserved);
      assert.deepEqual([submits, reports, effects], [1, 1, 1]);
    }

    it('identifies a finished callback across processes without touching the next generation', async () => {
      const job = new AsyncJob('a', 'test', id => id === 'job', root);
      await job.start({}, noop, async () => 'job');
      let repeats = 0;
      await assert.rejects(job.resume('job', async id => {
        assert.equal(await worker('a', 'resume', '', ''), 0);
        await job.start({}, noop, async () => 'job');
        return report(id);
      }, async () => { repeats++; }), /job Succeeded.*Completion already ended/);
      assert.equal(repeats, 0);
      assert.deepEqual(events(), ['a complete']);
      await assert.doesNotReject(job.resume('job', report, noop));
    });

    it('recognizes a returned callback without treating a nonzero CLI exit as success', async () => {
      const job = client();
      await job.start({}, noop, async () => 'job');
      const previous = process.exitCode;
      try {
        await assert.rejects(job.resume('job', async id => {
          await client().resume(id, report, async () => { process.exitCode = 1; });
          return report(id);
        }, async () => assert.fail()), /job Succeeded.*Completion already ended/);
        assert.equal(process.exitCode, 1);
      } finally {
        process.exitCode = previous;
      }
    });

    for (const mode of ['uncertain', 'rejected', 'missing', 'skipped', 'conflicting']) {
      it('does not certify ' + mode + ' completion', async () => {
        const job = client();
        await job.start({}, noop, async () => 'job');
        let repeats = 0;
        await assert.rejects(job.resume('job', async id => {
          if (mode === 'missing') {
            rmSync(join(root, readdirSync(root)[0]), { recursive: true });
          } else if (mode === 'skipped') {
            const previous = process.cwd();
            try {
              process.chdir(root);
              await assert.rejects(client().resume(id, report, async () => assert.fail()), /skipped/);
            } finally { process.chdir(previous); }
          } else if (mode === 'conflicting') {
            await client().resume(id, async () => ({ id, status: 'Failed', success: false, done: true }), noop);
          } else {
            await assert.rejects(client().resume(id, report, async () => {
              if (mode === 'rejected') throw definitiveCompletionFailure(new Error('gate'));
              throw new Error('hook');
            }), mode === 'rejected' ? /gate/ : /reconcile/);
          }
          return report(id);
        }, async () => { repeats++; }), mode === 'uncertain' ? /reconcile/ : /job Succeeded.*cannot be verified/);
        assert.equal(repeats, 0);
        if (mode === 'uncertain') await assert.rejects(client().resume('job', report, noop), /reconcile/);
      });
    }

    it('does not certify the same status with a conflicting success flag', async () => {
      const job = client();
      await job.start({}, noop, async () => 'job');
      let completions = 0;
      await assert.rejects(job.resume('job', async id => {
        await client().resume(id, async () => ({ ...await report(id), success: false }), noop);
        return report(id);
      }, async () => { completions++; }), /job Succeeded.*cannot be verified/);
      assert.equal(completions, 0);
    });

    it('closes the completion handle when a report fails', async () => {
      const job = client();
      await job.start({}, noop, async () => 'job');
      const open = fs.openSync;
      let witness: number | undefined;
      try {
        fs.openSync = (path, flags, mode) => {
          const fd = open(path, flags, mode);
          if (flags === 'a+' && String(path).endsWith('completion')) witness = fd;
          return fd;
        };
        await assert.rejects(job.resume('job', async () => { throw new Error('offline'); }, noop), /offline/);
        assert.ok(witness !== undefined);
        assert.throws(() => fs.fstatSync(witness!), { code: 'EBADF' });
      } finally {
        fs.openSync = open;
      }
    });

    it('reports a claim still held by a running callback', async () => {
      const job = client();
      await job.start({}, noop, async () => 'job');
      let resume!: () => void;
      const waiting = new Promise<void>(resolve => { resume = resolve; });
      let ready!: () => void;
      const started = new Promise<void>(resolve => { ready = resolve; });
      const loser = job.resume('job', async id => { ready(); await waiting; return report(id); }, async () => assert.fail());
      await started;
      await client().resume('job', report, async () => {
        resume();
        await loser.catch(() => undefined);
      });
      // Assert outside the callback so hook error handling cannot wrap the assertion.
      await assert.rejects(loser, /job Succeeded.*another runner/);
    });
  });

  for (const file of ['preparing', 'state.json']) {
    it(`removes unpublished staging when writing ${file} fails`, async () => {
      const job = new AsyncJob('a', 'test', () => true, root);
      const failure = new Error('write failed');
      const originalWrite = fs.writeFileSync;
      try {
        fs.writeFileSync = (path, data, options) => {
          if (String(path).endsWith(file)) throw failure;
          originalWrite(path, data, options);
        };
        syncBuiltinESMExports();
        await assert.rejects(job.start({}, async () => {}, async () => assert.fail()), failure);
      } finally {
        fs.writeFileSync = originalWrite;
        syncBuiltinESMExports();
      }
      assert.deepEqual(readdirSync(root), []);
    });
  }

  it('honours a linked completion when removing its temporary name fails', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    await job.start({}, async () => {}, async () => 'job');
    let calls = 0;
    let faults = 0;
    const remove = fs.rmSync;
    try {
      fs.rmSync = (path, options) => {
        if (String(path).includes('completing.')) {
          faults++;
          throw new Error('unlink failed');
        }
        remove(path, options);
      };
      syncBuiltinESMExports();
      await job.resume(undefined, async id => ({ id, status: 'Succeeded', done: true, success: true }), async () => { calls++; });
    } finally {
      fs.rmSync = remove;
      syncBuiltinESMExports();
    }
    assert.equal(faults, 1);
    assert.equal(calls, 1);
    assert.deepEqual(readdirSync(root), []);
  });

  it('reports only the localized warning if both detached cleanup attempts fail', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    await job.start({}, async () => {}, async () => 'first');
    const remove = fs.promises.rm;
    const attempts: string[] = [];
    let completions = 0;
    try {
      fs.promises.rm = async path => {
        attempts.push(String(path));
        throw Object.assign(new Error('private fixture ' + String(path)), { path });
      };
      await assert.rejects(
        job.resume(undefined, async id => ({ id, status: 'Succeeded', done: true, success: true }), async () => { completions++; }),
        (error: Error) => error.message === t('asyncJobCleanupFailed') && !('cause' in error) && !('path' in error)
      );
    } finally {
      fs.promises.rm = remove;
    }
    assert.equal(completions, 1);
    assert.equal(attempts.length, 2);
    assert.match(attempts[0], /\.released\./);
    assert.equal(attempts[0], attempts[1]);
  });

  it('retries only the detached directory even if another job starts during cleanup', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    await job.start({}, async () => {}, async () => 'first');
    const next = new AsyncJob('a', 'test', () => true, root);
    const remove = fs.promises.rm;
    const attempts: string[] = [];
    try {
      fs.promises.rm = async (path, options) => {
        attempts.push(String(path));
        if (attempts.length === 1) {
          await next.start({}, async () => {}, async () => 'second');
          throw new Error('busy');
        }
        await remove(path, options);
      };
      await job.resume(undefined, async id => ({ id, status: 'Succeeded', done: true, success: true }), async () => {});
    } finally {
      fs.promises.rm = remove;
    }
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0], attempts[1]);
    await next.resume('second', async id => ({ id, status: 'Succeeded', done: true, success: true }), async () => {});
    assert.deepEqual(readdirSync(root), []);
  });

  it('rejects a malformed reservation token even when its directory exists', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    const noop = async () => {};
    await job.start({}, noop, async () => 'job');
    const pending = join(root, readdirSync(root)[0]);
    const file = join(pending, 'state.json');
    const state = JSON.parse(readFileSync(file, 'utf8'));
    fs.renameSync(join(pending, state.token), join(pending, 'invalid'));
    writeFileSync(file, JSON.stringify({ ...state, token: 'invalid' }));
    await assert.rejects(job.resume('job', async id => ({ id, status: 'Succeeded', done: true, success: true }), noop),
      /No matching job/);
    assert.equal(fs.existsSync(join(pending, 'invalid', 'job')), true);
  });

  for (const claim of ['completing', 'releasing']) {
    it(`preserves a competing ${claim} claim acquired after inspection`, async () => {
      const job = new AsyncJob('a', 'test', () => true, root);
      await job.start({}, async () => {}, async () => 'job');
      const pending = join(root, readdirSync(root)[0]);
      const state = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8'));
      const file = join(pending, state.token, claim);
      const other = JSON.stringify({ ...state, pid: state.pid + 1 });
      let completions = 0;
      await assert.rejects(job.resume('job', async id => {
        if (claim === 'completing') writeFileSync(file, other, { flag: 'wx' });
        return { id, status: 'Succeeded', done: true, success: true };
      }, async () => {
        completions++;
        if (claim === 'releasing') writeFileSync(file, other, { flag: 'wx' });
      }), claim === 'completing' ? /another runner/ : /already reserved/);
      assert.equal(completions, claim === 'completing' ? 0 : 1);
      assert.equal(readFileSync(file, 'utf8'), other);
    });
  }

  it('admits one writer per org and one completion, with no background worker', async () => {
    const results = await Promise.all([worker('a', 'contend'), worker('a', 'contend'), worker('b', 'contend')]);
    assert.deepEqual(results.slice(0, 2).sort(), [0, 1]);
    assert.equal(results[2], 0);
    assert.deepEqual(events().sort(), ['a prepare', 'a submit', 'b prepare', 'b submit']);
    assert.deepEqual((await Promise.all([worker('a', 'resume'), worker('a', 'resume')])).sort(), [0, 1]);
    assert.equal(events().filter((line) => line === 'a complete').length, 1);
    assert.equal(await worker('a', 'start'), 0);
    assert.equal(await worker('b', 'start'), 1);
  });

  it('allows a clean checkout at another CI path only in the same run and revision', async () => {
    const first = join(root, 'first');
    const second = join(root, 'second');
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'pipe' });
    git('init', '-b', 'main', first);
    git('-C', first, 'commit', '--allow-empty', '-m', 'first');
    git('clone', first, second);
    assert.equal(await worker('a', 'start', first), 0);
    assert.equal(await worker('a', 'resume', second, '2'), 1);
    writeFileSync(join(second, 'untrusted'), '');
    assert.equal(await worker('a', 'resume', second), 1);
    rmSync(join(second, 'untrusted'));
    git('-C', first, 'commit', '--allow-empty', '-m', 'second');
    assert.equal(await worker('a', 'resume', first), 1);
    assert.equal(await worker('a', 'resume', second), 0);
  });

  for (const mode of ['exit-pre', 'exit-empty']) {
    it('blocks fresh start and exact resume after ' + mode + ' during preparation', async () => {
      assert.equal(await worker('a', mode), 5);
      assert.equal(await worker('a', 'start'), 1);
      assert.equal(await worker('a', 'resume'), 1);
      assert.equal(await worker('a', 'start'), 1);
      assert.deepEqual(events(), ['a prepare', 'a pre', ...(mode === 'exit-empty' ? ['a post'] : []),
        'a reconcile', 'a reconcile', 'a reconcile']);
    });
  }

  it('reclaims a dead preparer only once across racing starts', async () => {
    assert.equal(await worker('a', 'exit-prepare'), 4);
    assert.deepEqual((await Promise.all([worker('a', 'start'), worker('a', 'start')])).sort(), [0, 1]);
    assert.deepEqual(events(), ['a prepare', 'a prepare', 'a submit']);
    assert.equal(await worker('a', 'resume'), 0);
  });

  it('clears dead preparation on resume without submitting', async () => {
    assert.equal(await worker('a', 'exit-prepare'), 4);
    assert.equal(await worker('a', 'resume'), 1);
    assert.equal(await worker('a', 'start'), 0);
    assert.deepEqual(events(), ['a prepare', 'a prepare', 'a submit']);
  });

  it('requires reconciliation after a crash during completion, even on start', async () => {
    assert.equal(await worker('a', 'start'), 0);
    assert.equal(await worker('a', 'exit-complete'), 3);
    assert.equal(await worker('a', 'resume'), 1);
    assert.equal(await worker('a', 'start'), 1);
    assert.deepEqual(events(), ['a prepare', 'a submit', 'a complete', 'a reconcile', 'a reconcile']);
  });

  it('does not displace a live preparer', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    await job.start({}, async () => {
      assert.equal(await worker('a', 'start'), 1);
    }, async () => 'job');
  });

  it('blocks other processes during live submission and completion', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    const blocked = async () => {
      assert.equal(await worker('a', 'start', '', ''), 1);
      assert.equal(await worker('a', 'resume', '', ''), 1);
      assert.equal(fs.existsSync(join(root, 'events')), false);
    };
    await job.start({}, async () => {}, async () => {
      await blocked();
      return 'job';
    });
    await job.resume(undefined, async id => ({ id, status: 'Succeeded', done: true, success: true }), blocked);
  });

  it('does not infer death from an old timestamp or a different CI PID namespace', async () => {
    assert.equal(await worker('a', 'exit-prepare'), 4);
    const reservation = readdirSync(root).find(name => name !== 'events')!;
    const file = join(root, reservation, 'state.json');
    const state = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...state, scope: 'other-runner', started: 1 }));
    assert.equal(await worker('a', 'resume'), 1);
    assert.equal(await worker('a', 'start'), 1);
    assert.deepEqual(events(), ['a prepare', 'a reconcile', 'a reconcile']);
  });

  it('treats EPERM as a live owner', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    await job.start({}, async () => {
      const kill = process.kill;
      try {
        process.kill = () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); };
        await assert.rejects(job.start({}, async () => {}, async () => 'job'), (error: Error) =>
          !error.message.includes('denied') && !error.message.includes('reconcile'));
      } finally {
        process.kill = kill;
      }
    }, async () => 'job');
  });

  for (const permanent of [false, true]) {
    it(`handles ${permanent ? 'persistent' : 'transient'} Windows release errors without repeating completion`, async () => {
      const job = new AsyncJob('a', 'test', () => true, root);
      await job.start({}, async () => {}, async () => 'job');
      let calls = 0;
      let attempts = 0;
      const resume = () => job.resume(undefined, async id => ({ id, status: 'Succeeded', done: true, success: true }),
        async () => { calls++; });
      const rename = fs.renameSync;
      try {
        fs.renameSync = (from, to) => {
          if (++attempts === 1 || permanent) throw Object.assign(new Error('busy'), { code: 'EPERM' });
          rename(from, to);
        };
        if (permanent) await assert.rejects(resume(), /reconcile/);
        else await resume();
      } finally {
        fs.renameSync = rename;
      }
      assert.ok(attempts > 1);
      if (permanent) await assert.rejects(resume(), /already ended/);
      assert.equal(calls, 1);
      assert.deepEqual(readdirSync(root), []);
    });
  }

  it('holds after process exit between submission and receiving an ID', async () => {
    assert.equal(await worker('a', 'interrupt'), 2);
    assert.equal(await worker('a', 'start'), 1);
    assert.equal(await worker('a', 'resume'), 1);
    assert.equal(await worker('a', 'start'), 1);
    assert.deepEqual(events(), ['a prepare', 'a submit', 'a reconcile']);
  });

  it('holds an accepted job when completion throws and blocks all subsequent effects', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    const start = () => job.start({}, async () => {}, async () => 'job');
    await start();
    let calls = 0;
    const resume = () => job.resume(undefined, async id => {
      calls++;
      return { id, status: 'Active', done: true, success: true };
    }, async () => { throw new Error('private'); });
    await assert.rejects(resume(), /reconcile/);
    await assert.rejects(resume(), /reconcile/);
    await assert.rejects(start(), /reconcile/);
    assert.equal(calls, 1);
  });

  it('releases explicit non-submission and a confirmed terminal rejection, preserving both errors', async () => {
    const job = new AsyncJob('a', 'test', () => true, root);
    const noop = async () => {};
    const rejected = new NoSubmission('rejected');
    await assert.rejects(job.start({}, noop, async () => { throw rejected; }), error => error === rejected);
    await job.start({}, noop, async () => 'job');
    const failure = new Error('signup rejected');
    await assert.rejects(job.resume(undefined, async id => ({ id, status: 'Error', done: true, success: false }),
      async () => { throw failure; }), error => error === failure);
    assert.deepEqual(readdirSync(root), []);
  });

  function unknownSubmission(error: Error) {
    if (!(error instanceof Error) || error.constructor !== Error || error.message !== t('asyncJobUnknown')) throw error;
    return true;
  }

  function reservationPresent(resource: string, siblings: string[] = []) {
    const digest = (key: string) => createHash('sha256').update(key).digest('hex');
    const expected = digest(resource);
    const entries = readdirSync(root);
    assert.deepEqual(entries.filter(name => name !== expected).sort(), siblings.map(digest).sort());
    return entries.includes(expected);
  }

  it('releases preparation failures and blocks ambiguous submissions', async () => {
    const job = new AsyncJob('a', 'deploy', id => id === 'job', root);
    const prepare = async () => {};
    const submit = async () => 'job';
    await assert.rejects(job.start({}, async () => { throw new Error('prepare'); }, submit), /prepare/);
    await assert.rejects(job.start({}, prepare, async () => { throw new Error('secret'); }), (e: Error) => unknownSubmission(e) && !e.message.includes('secret'));
    assert.ok(reservationPresent('a'));
    const pending = join(root, readdirSync(root)[0]);
    const { token } = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8'));
    assert.equal(readFileSync(join(pending, token, 'unknown'), 'utf8'), '');
    await assert.rejects(job.start({}, prepare, submit));
    const other = new AsyncJob('a', 'install', () => true, root);
    await assert.rejects(other.start({}, prepare, submit));
    const report = async (id: string) => ({ id, status: 'Running', success: false, done: false });
    await assert.rejects(other.resume('job', report, prepare));
    await assert.rejects(job.resume(undefined, report, prepare));
    await assert.rejects(job.resume('job', report, prepare), /reconcile/);
  });

  it('never adopts a previous success or an unrelated candidate after losing the next receipt', async () => {
    const job = () => new AsyncJob('a', 'validate', id => ['prior', 'other'].includes(id), root);
    const noop = async () => {};
    let reads = 0;
    let completions = 0;
    const resume = (key: string) => job().resume(key, async id => {
      reads++;
      return { id, status: 'Succeeded', done: true, success: true };
    }, async () => { completions++; });
    await job().start({}, noop, async () => 'prior');
    await resume('prior');
    await assert.rejects(job().start({}, noop, async () => { throw new Error('lost'); }), unknownSubmission);
    assert.ok(reservationPresent('a'));
    const pending = join(root, readdirSync(root)[0]);
    const { token } = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8'));
    writeFileSync(join(pending, token, 'candidate'), 'other');
    for (const key of ['prior', 'other']) await assert.rejects(resume(key), /reconcile/);
    assert.equal(reads, 1);
    assert.equal(completions, 1);
    assert.deepEqual(readdirSync(join(pending, token)).sort(), ['candidate', 'options.json', 'unknown']);
    await assert.rejects(job().start({}, noop, async () => 'other'));
  });

  it('keeps the saved receipt through failed reports', async () => {
    const job = new AsyncJob('a', 'deploy', () => true, root);
    const prepare = async () => {};
    const report = async (id: string) => ({ id, status: 'Running', success: false, done: false });
    await job.start({}, prepare, async () => 'job');
    const missing = { message: t('asyncJobMissing') };
    const calls: string[] = [];
    await assert.rejects(job.resume('job', id => {
      calls.push(id);
      return report('another');
    }, prepare), missing);
    assert.deepEqual(calls, ['job']);
    assert.equal((await job.resume('job', report, prepare)).done, false);
    calls.length = 0;
    const mismatch = job.resume('another', id => {
      calls.push(id);
      return report(id);
    }, prepare);
    await mismatch.then(result => {
      assert.deepEqual(result, { id: 'job', status: 'Running', done: false, success: false });
    }, error => {
      if (!(error instanceof Error) || error.message !== missing.message || calls.length !== 0) throw error;
    });
    assert.deepEqual(calls, []);
    await assert.rejects(mismatch, missing);
    assert.deepEqual(calls, []);
    await assert.rejects(job.resume(undefined, async () => { throw new Error('offline'); }, prepare));
    assert.equal((await job.resume(undefined, report, prepare)).id, 'job');
  });

  it('persists the final prepared options before submission even when the response is lost', async () => {
    const options = { tests: ['initial'] };
    const job = new AsyncJob<typeof options>('a', 'check', id => id === 'job', root);
    await assert.rejects(job.start(options, async () => {
      options.tests = ['selected'];
    }, async () => {
      options.tests = ['changed'];
      throw new Error('response lost');
    }), unknownSubmission);
    assert.ok(reservationPresent('a'));
    const pending = join(root, readdirSync(root)[0]);
    const { token } = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8'));
    assert.deepEqual(JSON.parse(readFileSync(join(pending, token, 'options.json'), 'utf8')), { tests: ['selected'] });
  });

  it('releases a settled local gate failure without replaying it or replacing the cause', async () => {
    const job = new AsyncJob('a', 'validate', () => true, root);
    const noop = async () => {};
    const failure = definitiveCompletionFailure(new Error('coverage'));
    const start = () => job.start({}, noop, async () => 'job');
    let completed = 0;
    const resume = () => job.resume('job', async id => ({ id, status: 'Succeeded', done: true, success: true }),
      async () => { completed++; throw failure; });
    await start();
    await assert.rejects(resume(), error => error === failure);
    await assert.rejects(resume());
    assert.equal(completed, 1);
    await start();
  });

  it('keeps an unmarked hook error and its job reserved even when it mentions coverage', async () => {
    const job = new AsyncJob('a', 'smart', () => true, root);
    const noop = async () => {};
    const failure = new Error('coverage');
    const start = () => job.start({}, noop, async () => 'job');
    await start();
    await assert.rejects(job.resume('job', async id => ({ id, status: 'Succeeded', done: true, success: true }),
      async () => { throw failure; }), (error: Error) => verifySmartHookFailure(error, failure));
    await assert.rejects(start(), /reconcile/);
  });

  it('reconciles only the exact terminal deploy after project drift and never invokes changed hooks', async () => {
    const operationUser = 'resume-identity-sentinel';
    const operation = JSON.stringify(['deploy', 'validate', `${operationUser}@example.invalid`]);
    const createJob = () => new AsyncJob('a', operation, () => true, root);
    const job = createJob();
    const noop = async () => {};
    const start = () => job.start({}, noop, async () => 'job');
    await start();
    const previous = process.cwd();
    let calls = 0;
    let completed = 0;
    const resume = (requested?: string, status = 'Succeeded') => createJob().resume(requested, async id => {
      calls++;
      return { id, status, done: status !== 'InProgress', success: status === 'Succeeded' };
    }, async () => { completed++; });
    try {
      process.chdir(root);
      await assert.rejects(job.resume('job', async () => assert.fail('implicit reconciliation'), noop), /reconcile/);
      await assert.rejects(start(), (error: Error) => /validate --resume --job-id job/.test(error.message) && !error.message.includes(operationUser));
      const observed = await resume();
      assert.equal(observed.done, false);
      assert.equal(observed.status, 'Succeeded');
      assert.equal(observed.success, false);
      assert.ok('recoveryCommand' in observed);
      assert.equal(observed.recoveryCommand, 'sf hardis:project:deploy:validate --resume --job-id job');
      const wrong = resume('wrong');
      await assert.rejects(wrong, (error: Error) => {
        if (!(error instanceof Error)) throw error;
        if (calls === 1 && error.message === t('asyncJobMissing')) return true;
        if (calls === 2 && completed === 0 &&
            error.message === 'job Succeeded - ' + t('asyncJobSkipped') + ' ' + t('asyncJobReleased')) return true;
        throw error;
      });
      assert.equal(calls, 1);
      await assert.rejects(wrong, { message: t('asyncJobMissing') });
      assert.equal((await resume('job', 'InProgress')).done, false);
      await assert.rejects(resume('job', 'Unknown'), /reconcile/);
      await assert.rejects(resume('job'), /job Succeeded.*released/);
      await assert.rejects(resume('job'));
      assert.equal(calls, 4);
      assert.equal(completed, 0);
      await start();
    } finally { process.chdir(previous); }
  });

  it('keeps the receipt and skips hooks when the checkout changes during a Smart wait', async () => {
    const job = new AsyncJob('a', JSON.stringify(['deploy:smart']), () => true, root);
    const previous = process.cwd();
    const noop = async () => {};
    await job.start({}, noop, async () => 'job');
    let completions = 0;
    try {
      await assert.rejects(job.resume('job', async id => {
        process.chdir(root);
        return { id, status: 'Succeeded', done: true, success: true };
      }, async () => { completions++; }), /reconcile/);
    } finally { process.chdir(previous); }
    assert.equal(completions, 0);
    const pending = await job.resume('job', async id =>
      ({ id, status: 'Running', done: false, success: false }), noop);
    assert.equal(pending.id, 'job');
  });

  it('does not execute hooks or release if the checkout changes during a wait', async () => {
    const job = new AsyncJob('a', 'start', () => true, root);
    const previous = process.cwd();
    const start = () => job.start({}, async () => {}, async () => 'job');
    await start();
    let completions = 0;
    try {
      await assert.rejects(job.resume('job', async id => {
        process.chdir(root);
        return { id, status: 'Succeeded', done: true, success: true };
      }, async () => { completions++; }), /reconcile/);
    } finally { process.chdir(previous); }
    assert.equal(completions, 0);
    const saved = await job.resume('job', async id =>
      ({ id, status: 'Running', done: false, success: false }), async () => { completions++; });
    assert.equal(saved.id, 'job');
    assert.equal(saved.done, false);
    assert.equal(completions, 0);
    // Keep the throwing hook case separate so its error cannot satisfy the zero-call check.
    try {
      await assert.rejects(job.resume('job', async id => {
        process.chdir(root);
        return { id, status: 'Succeeded', done: true, success: true };
      }, async () => assert.fail('changed hook')), /reconcile/);
    } finally { process.chdir(previous); }
    await assert.rejects(start(), /already reserved/);
  });

  it('never enters an action-bearing report or adopts a missing ID outside the submitting project', async () => {
    const noop = async () => {};
    const previous = process.cwd();
    for (const operation of ['smart', 'org-init-foreground', 'validate']) {
      const job = new AsyncJob(operation, operation, () => true, root);
      const start = () => job.start({}, noop, async () => {
        if (operation === 'validate') throw new Error('unknown');
        return 'job';
      });
      if (operation === 'validate') {
        await assert.rejects(start(), unknownSubmission);
        assert.ok(reservationPresent(operation, ['smart', 'org-init-foreground']));
      }
      else await start();
      let called = false;
      try {
        process.chdir(root);
        await assert.rejects(job.resume('job', async () => { called = true; throw new Error(); }, noop), /reconcile/);
        await assert.rejects(start(), /reconcile/);
        assert.equal(called, false);
      } finally { process.chdir(previous); }
    }
  });

  it('never lets a late response complete or release a newer job', async () => {
    const job = new AsyncJob('a', 'deploy', () => true, root);
    const noop = async () => {};
    const terminal = async (id: string) => ({ id, status: 'Failed', done: true, success: false });
    await job.start({}, noop, async () => 'first');
    let complete = 0;
    await assert.rejects(job.resume(undefined, async id => {
      await job.resume(id, terminal, async () => { complete++; });
      await job.start({}, noop, async () => 'second');
      return terminal(id);
    }, async () => { complete++; }));
    assert.equal(complete, 1);
    assert.equal((await job.resume(undefined, terminal, noop)).id, 'second');
  });
});

function verifySmartHookFailure(error: Error, failure: Error): true {
  if (!(error instanceof Error) || !/^(?:coverage\n)?smart job .*reconcile/s.test(error.message)) throw error;
  if (error.cause !== failure && (error.cause !== undefined || !error.message.startsWith('coverage\n'))) throw error;
  assert.ok(error.cause === failure, 'expected original Smart hook cause');
  assert.match(error.message, /coverage.*smart job.*reconcile/s);
  return true;
}
