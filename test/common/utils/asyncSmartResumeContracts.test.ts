import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, type SmartContext, type SmartPlan } from '../../../src/common/utils/asyncSmartDeploy.js';
import { t } from '../../../src/common/utils/i18n.js';

describe('Smart resume configuration contracts', () => {
  const id = '0Af000000000001AAA';
  const orgId = '00D000000000001';

  async function saved(real: boolean, resolver: boolean, exercise: (resume: (
    config?: string, revision?: string
  ) => ReturnType<typeof runSmartCheck>, events: unknown[][]) => Promise<void>) {
    const root = mkdtempSync(join(tmpdir(), 'smart-resume-'));
    try {
      const events: unknown[][] = [];
      const job = () => new AsyncJob<{ context?: SmartContext }>('resource', 'smart', value => value === id, root);
      const org: any = {
        getOrgId: () => orgId,
        getUsername: () => 'target',
        getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string, details: boolean) => {
          events.push(['status', requested, details]);
          return { id, checkOnly: !real, done: true, success: true, status: 'Succeeded', details: {} };
        } } }),
      };
      const prepare = async (plan: SmartPlan) => {
        plan.context = { real, testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: false, started: 1 };
        plan.args = ['start'];
      };
      const submit = async () => ({ status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' });
      const complete = async (report: any, context: SmartContext) => {
        events.push(['complete', report.id, report.success, context.real]);
      };
      const started = await runSmartCheck(org, { async: true, check: !real, smartConfig: 'saved' },
        prepare, complete, job(), submit, undefined, 0, undefined, async () => 'original');
      assert.equal(started.deployId, id);
      assert.deepEqual(events, []);

      const unused = async () => assert.fail('resume must not prepare or submit');
      const resume = (config = 'saved', revision = 'original') => {
        const binding = resolver ? {
          smartConfig: 'stale',
          resolveSmartConfig: async (checkOnly: boolean) => {
            events.push(['resolve', checkOnly]);
            return config;
          },
        } : { smartConfig: config };
        return runSmartCheck(org, { resume: true, 'job-id': id, ...binding }, unused, complete, job(), unused,
          undefined, 0, undefined, async (clean) => {
            events.push(['revision', clean]);
            return revision;
          });
      };
      await exercise(resume, events);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  for (const resolver of [false, true]) {
    const mode = resolver ? 'with a resolver' : 'without a resolver';
    // Only classify the missing-job guard and an attempted call to an absent resolver.
    // Other rejections propagate unchanged.
    const unexpectedRefusal = (error: unknown) =>
      (error instanceof Error && error.constructor === Error && error.message === t('asyncJobMissing')) ||
      (!resolver && error instanceof TypeError && error.message === 'flags.resolveSmartConfig is not a function');
    for (const real of [false, true]) {
      const kind = real ? 'revision-bound deployment' : 'validation';
      const resolution = resolver ? [['resolve', !real]] : [];
      const revision = real ? [['revision', false]] : [];

      it('completes a matching ' + kind + ' ' + mode, async () => {
        await saved(real, resolver, async (resume, events) => {
          const operation = resume();
          await assert.doesNotReject(operation, unexpectedRefusal);
          const result = await operation;
          assert.equal(result.deployId, id);
          assert.equal(result.done, true);
          assert.equal(result.success, true);
          assert.deepEqual(events, [...resolution, ...revision, ['status', id, true], ['complete', id, true, real]]);
        });
      });

      for (const mismatch of real ? ['configuration', 'revision'] : ['configuration']) {
        it('refuses a changed ' + mismatch + ' for a ' + kind + ' ' + mode, async () => {
          await saved(real, resolver, async (resume, events) => {
            const changed = mismatch === 'revision' ? resume('saved', 'other') : resume('changed');
            await assert.rejects(changed, { name: 'Error', message: t('asyncJobMissing') });
            assert.deepEqual(events, [...resolution, ...(mismatch === 'revision' ? revision : [])]);
            events.length = 0;
            const restored = resume();
            await assert.doesNotReject(restored, unexpectedRefusal);
            assert.equal((await restored).success, true);
            assert.deepEqual(events, [...resolution, ...revision, ['status', id, true], ['complete', id, true, real]]);
          });
        });
      }
    }
  }
});

describe('Smart validation without a saved configuration fingerprint', () => {
  it('reads pending status and releases the final result without running completion', async () => {
    const root = mkdtempSync(join(tmpdir(), 'smart-validation-'));
    try {
      const id = '0Af000000000001AAA';
      const job = new AsyncJob<{ context?: SmartContext }>('resource', 'smart', value => value === id, root);
      const context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: false, started: 1 };
      await job.start({ context }, async () => {}, async () => id);
      const reads: unknown[][] = [];
      let done = false;
      const org: any = {
        getOrgId: () => '00D000000000001',
        getUsername: () => 'target',
        getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string, details: boolean) => {
          reads.push([requested, details]);
          return { id, checkOnly: true, done, success: done, status: done ? 'Succeeded' : 'InProgress', details: {} };
        } } }),
      };
      const unused = async () => assert.fail('legacy resume must only read status');
      const resume = () => runSmartCheck(org, { resume: true, 'job-id': id, smartConfig: 'current' },
        unused, unused, job, unused, undefined, 0, undefined, unused);
      const pending = resume();
      await assert.doesNotReject(pending, (error: unknown) =>
        error instanceof Error && error.constructor === Error && error.message === t('asyncJobMissing'));
      const result = await pending;
      assert.deepEqual([result.deployId, result.done, result.success], [id, false, null]);
      done = true;
      await assert.rejects(resume(), { message: id + ' Succeeded - ' + t('asyncJobSkipped') + ' ' + t('asyncJobReleased') });
      await assert.rejects(resume(), { message: t('asyncJobMissing') });
      assert.deepEqual(reads, [[id, true], [id, true]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
