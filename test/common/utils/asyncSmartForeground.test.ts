import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, type SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';
import { retainSmartForeground, runSmartForeground } from '../../../src/common/utils/asyncSmartForeground.js';
import { t } from '../../../src/common/utils/i18n.js';

const resource = '00D000000000001';
const id = '0Af000000000001AAA';
const validation = '0Af000000000002AAA';

async function workflow(root: string, split = false, stop = false) {
  const record = (event: string) => appendFileSync(join(root, 'events'), event + '\n');
  const org: any = {
    getOrgId: () => resource,
    getUsername: () => 'target',
    getConnection: () => ({ metadata: {
      checkDeployStatus: async (requested: string) => ({
        id: requested, checkOnly: requested === validation, done: true, success: true,
        status: 'Succeeded', details: {}, completedDate: new Date().toISOString(),
      }),
      deployRecentValidation: async () => { record('quick'); return id; },
    } }),
  };
  return runSmartForeground(resource, async () => {
    for (const quick of split ? [true, false] : [false]) {
      const job = new AsyncJob<{ context?: SmartContext }>(resource, 'smart', value => value === id, root);
      await runSmartCheck(org, {}, async plan => {
        plan.context = { real: true, testlevel: 'NoTestRun', testClasses: '', delta: false, label: 'step', started: 1 };
        if (quick) plan.quickValidation = validation;
        else plan.args = ['start'];
      }, async () => record('report'), job, async () => {
        record('submit');
        return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
      }, undefined, 0);
    }
    record('post');
    if (stop) process.exit(73);
    record('complete');
  }, root);
}

if (process.env.SMART_FOREGROUND_STOP === '1') {
  await workflow(process.cwd(), false, true);
} else {
  describe('Smart foreground workflow', () => {
    it('requires reconciliation after death in a post-action before another deployment can start', async function () {
      this.timeout(60000);
      const root = mkdtempSync(join(tmpdir(), 'smart-stopped-'));
      try {
        const child = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx/esm'), fileURLToPath(import.meta.url)], {
          cwd: root, timeout: 45000, encoding: 'utf8',
          env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, CI: 'true', NO_OPEN: 'true',
            SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true', SMART_FOREGROUND_STOP: '1' },
        });
        assert.ifError(child.error);
        assert.equal(child.status, 73, child.stderr);
        const entry = readdirSync(root).find(name => name.endsWith('.foreground'));
        assert.ok(entry);
        const pending = join(root, entry);
        const { token } = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8'));
        await assert.rejects(workflow(root), { message: 'smart ' + id + ' ' + t('asyncJobReconcile', { pending, token }) });
        assert.equal(readFileSync(join(root, 'events'), 'utf8'), 'submit\nreport\npost\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('allows Quick and metadata steps in one workflow and releases only after successful completion', async () => {
      const root = mkdtempSync(join(tmpdir(), 'smart-split-'));
      try {
        await workflow(root, true);
        await workflow(root);
        assert.equal(readFileSync(join(root, 'events'), 'utf8'),
          'quick\nreport\nsubmit\nreport\npost\ncomplete\nsubmit\nreport\npost\ncomplete\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    async function refuseRelease(change: 'owner' | 'id') {
      const root = mkdtempSync(join(tmpdir(), 'smart-release-'));
      try {
        const replacement = '11111111-1111-4111-8111-111111111111';
        const pending = join(root, createHash('sha256').update(resource).digest('hex') + '.foreground');
        const file = join(pending, 'state.json');
        let saved = '';
        const operation = runSmartForeground(resource, async () => {
          retainSmartForeground(resource, id);
          const state = JSON.parse(readFileSync(file, 'utf8'));
          assert.equal(state.id, id);
          assert.match(state.token, /^[a-f0-9-]{36}$/);
          assert.notEqual(state.token, replacement);
          // Change only one field. A foreign owner would mask a malformed ID.
          if (change === 'owner') state.token = replacement;
          else state.id = 'invalid';
          saved = JSON.stringify(state);
          writeFileSync(file, saved);
        }, root);
        const expected = change === 'owner'
          ? 'smart ' + id + ' ' + t('asyncJobReconcile', { pending, token: replacement })
          : t('asyncJobReconcile', { pending, token: '?' });
        await assert.rejects(operation, { name: 'Error', message: expected });
        assert.equal(readFileSync(file, 'utf8'), saved);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }

    it('refuses release and preserves the receipt when another owner replaces the token', async () => {
      await refuseRelease('owner');
    });

    it('refuses release and preserves an invalid job ID with the original owner token', async () => {
      await refuseRelease('id');
    });

    it('refuses a competing receipt acquired after entry and before preparation', async () => {
      const root = mkdtempSync(join(tmpdir(), 'smart-race-'));
      try {
        const pending = join(root, createHash('sha256').update(resource).digest('hex') + '.foreground');
        const token = '22222222-2222-4222-8222-222222222222';
        const file = join(pending, 'state.json');
        const saved = JSON.stringify({ token, id });
        const events: string[] = [];
        const job = new AsyncJob<{ context?: SmartContext }>(resource, 'smart', value => value === id, root);
        const start = job.start.bind(job);
        job.start = (options, prepare, submit) => start(options, async claim => {
          // The real job now owns its slot. Introduce the other receipt before Smart prepares.
          mkdirSync(pending);
          writeFileSync(file, saved, { flag: 'wx' });
          events.push('competing receipt');
          await prepare(claim);
        }, submit);
        const org: any = { getOrgId: () => resource, getUsername: () => 'target' };
        const unexpected = (event: string) => async (): Promise<never> => {
          events.push(event);
          throw new Error(event);
        };
        const result = await runSmartForeground(resource, () => runSmartCheck(org, {},
          unexpected('prepare'), unexpected('complete'), job, unexpected('submit')), root).catch(error => error);
        assert.deepEqual(events, ['competing receipt']);
        assert.ok(result instanceof Error);
        assert.equal(result.message, 'smart ' + id + ' ' + t('asyncJobReconcile', { pending, token }));
        assert.equal(readFileSync(file, 'utf8'), saved);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
}
