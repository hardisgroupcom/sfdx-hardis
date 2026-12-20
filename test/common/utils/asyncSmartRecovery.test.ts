import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, type SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';
import { t } from '../../../src/common/utils/i18n.js';

describe('Smart recovery across CI runs', () => {
  const id = '0Af000000000001AAA';
  const context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: false, started: 1 };
  let root: string;
  let reports: number;
  let completions: number;
  let done: boolean;
  let override: Record<string, unknown>;
  const saved = { ...process.env };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'smart-recovery-'));
    reports = completions = 0;
    done = false;
    override = {};
    Object.assign(process.env, { GITHUB_REPOSITORY_ID: 'fixture', GITHUB_REF: 'refs/heads/main', GITHUB_RUN_ID: '1' });
  });
  afterEach(() => {
    for (const key of ['GITHUB_REPOSITORY_ID', 'GITHUB_REF', 'GITHUB_RUN_ID']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(root, { recursive: true, force: true });
  });
  const job = () => new AsyncJob<{ context?: SmartContext }>('resource', 'smart', value => /^0Af\d{12}AAA$/.test(value), root);
  const org: any = {
    getOrgId: () => '00D000000000001', getUsername: () => 'target',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string) => {
      assert.equal(requested, id);
      reports++;
      return { id, checkOnly: true, done, success: done, status: done ? 'Succeeded' : 'InProgress', details: {}, ...override };
    } } }),
  };
  const resume = (requested?: string) => runSmartCheck(org, { resume: true, 'job-id': requested },
    async () => assert.fail(), async () => { completions++; }, job(), async () => assert.fail());

  it('observes only and requires the saved terminal ID to release without completion', async () => {
    await job().start({ context }, async () => {}, async () => id);
    process.env.GITHUB_RUN_ID = '2';
    await assert.rejects(resume('0Af000000000002AAA'));
    assert.equal(reports, 0);
    assert.equal((await resume(id)).done, false);
    done = true;
    const observed = await resume();
    assert.equal(observed.done, false);
    assert.equal(observed.success, null);
    assert.equal(readdirSync(root).length, 1);
    await assert.rejects(resume(id), error => error instanceof Error && error.message.includes(t('asyncJobSkipped')));
    assert.equal(reports, 3);
    assert.equal(completions, 0);
    assert.deepEqual(readdirSync(root), []);
    await assert.rejects(resume(id));
    assert.equal(reports, 3);
    assert.equal(completions, 0);
  });

  it('retains the receipt until a detailed terminal report matches the job and deployment mode', async () => {
    await job().start({ context }, async () => {}, async () => id);
    process.env.GITHUB_RUN_ID = '2';
    done = true;
    for (const invalid of [{ id: '0Af000000000002AAA' }, { checkOnly: false }, { status: 'InProgress' }, { details: null }]) {
      override = invalid;
      await assert.rejects(resume(id), error => error instanceof Error && error.message.includes(t('asyncJobMissing')));
      assert.equal(readdirSync(root).length, 1);
    }
    override = { status: 'Failed', success: false };
    await assert.rejects(resume(id), error => error instanceof Error && error.message.includes(id + ' Failed') &&
      error.message.includes(t('asyncJobSkipped')) && error.message.includes(t('asyncJobReleased')));
    assert.equal(reports, 5);
    assert.equal(completions, 0);
    assert.deepEqual(readdirSync(root), []);
  });

  for (const extra of [{ steps: { token: 'fixture', hashes: [] } }, { revision: 'fixture' }]) {
    it(`keeps ${Object.keys(extra)[0]} bound to the original run`, async () => {
      await job().start({ context: { ...context, ...extra } }, async () => {}, async () => id);
      process.env.GITHUB_RUN_ID = '2';
      done = true;
      await assert.rejects(resume(id), error => error instanceof Error && error.message.startsWith('smart ' + id + ' '));
      assert.equal(reports, 0);
      assert.equal(completions, 0);
      assert.equal(readdirSync(root).length, 1);
    });
  }

  it('preserves completion for the original run after a later observation', async () => {
    // Submission fingerprints the configuration, here no smartConfig. Only proven plans complete.
    const config = createHash('sha256').update(JSON.stringify(null)).digest('hex');
    await job().start({ context: { ...context, config } }, async () => {}, async () => id);
    done = true;
    process.env.GITHUB_RUN_ID = '2';
    const observed = await resume();
    assert.equal(observed.recoveryCommand, 'sf hardis:project:deploy:smart --resume --job-id ' + id);
    process.env.GITHUB_RUN_ID = '1';
    assert.equal((await resume(id)).success, true);
    assert.equal(completions, 1);
    assert.equal(reports, 2);
    assert.deepEqual(readdirSync(root), []);
  });

  it('rejects a missing receipt before looking up a supplied ID', async () => {
    await assert.rejects(job().start({ context }, async () => {}, async () => { throw new Error('lost'); }));
    process.env.GITHUB_RUN_ID = '2';
    done = true;
    await assert.rejects(resume(id));
    assert.equal(reports, 0);
    assert.equal(completions, 0);
    assert.equal(readdirSync(root).length, 1);
  });

  it('rechecks the run before claiming completion after a long report', async () => {
    await job().start({ context }, async () => {}, async () => id);
    await assert.rejects(job().resume(undefined, async first => {
      process.env.GITHUB_RUN_ID = '2';
      return { id: first, status: 'Succeeded', success: true, done: true };
    }, async () => { completions++; }));
    assert.equal(completions, 0);
    assert.equal(readdirSync(root).length, 1);
  });
});
