import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runSmartCheck, type SmartContext, type SmartPlan } from '../../../src/common/utils/asyncSmartDeploy.js';
import { createHash } from 'node:crypto';

describe('Smart persisted fingerprints', () => {
  const id = '0Af000000000001AAA';
  const orgId = '00D000000000001';

  const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

  async function snapshot(real: boolean): Promise<SmartContext> {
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

      // Resolve the active generation from the published state, not the in-memory plan.
      const slots = readdirSync(root).filter(name => !name.includes('.released.'));
      assert.equal(slots.length, 1);
      const slot = join(root, slots[0]);
      const { token } = JSON.parse(readFileSync(join(slot, 'state.json'), 'utf8'));
      assert.match(token, /^[a-f0-9-]{36}$/);
      const generation = join(slot, token);
      assert.equal(readFileSync(join(generation, 'job'), 'utf8'), id);
      const options = JSON.parse(readFileSync(join(generation, 'options.json'), 'utf8'));
      assert.equal(options.context.real, real);
      return options.context;
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it('persists the validation configuration fingerprint', async () => {
    const context = await snapshot(false);
    assert.equal(context.config, fingerprint('saved'));
    assert.equal(context.binding, undefined);
  });

  it('persists the deployment configuration and revision binding', async () => {
    const context = await snapshot(true);
    const config = fingerprint('saved');
    assert.equal(context.config, config);
    const expected = {
      real: true, testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: false, started: 1,
      config, revision: 'original', quick: false,
    };
    assert.equal(context.binding, fingerprint([orgId, 'target', 'saved', expected]));
  });
});
