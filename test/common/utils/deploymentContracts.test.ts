import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentSmartStep, smartSteps } from '../../../src/common/utils/asyncSmartSteps.js';
import { readDeployStatus } from '../../../src/common/utils/asyncDeployPoll.js';
import { Parser } from '@oclif/core';
import { checkWaitForOnce } from '../../../src/common/utils/waitForUtils.js';
import {
  runSmartCheck,
  formatSmartCoverage,
  smartArgs,
  smartCoverage,
  assertSmartFlags,
} from '../../../src/common/utils/asyncSmartDeploy.js';
import { finishSmartQuickDeploy, foregroundQuickDeploy } from '../../../src/common/utils/deployUtils.js';
import Smart from '../../../src/commands/hardis/project/deploy/smart.js';
import { t } from '../../../src/common/utils/i18n.js';
import Start from '../../../src/commands/hardis/project/deploy/start.js';
import Validate from '../../../src/commands/hardis/project/deploy/validate.js';
import { runDeployJson } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob, NoSubmission } from '../../../src/common/utils/asyncJob.js';

describe('deployment transport and recovery contracts', () => {
  for (const Command of [Start, Validate]) {
    it(Command.name + ' rejects incompatible waits and unbound job IDs', async () => {
      const flags = { ...Command.flags };
      delete flags['target-org'];
      for (const args of [
        ['--resume', '--wait', '2'],
        ['--async', '--wait', '2'],
        ['--job-id', '0Af000000000001AAA'],
      ]) {
        await assert.rejects(Parser.parse(args, { flags, strict: true }));
      }
    });
  }

  it('requires success from both the child and the JSON envelope', async () => {
    for (const status of [0, 1]) {
      await assert.rejects(
        runDeployJson(['start'], [], async () => ({
          status,
          stderr: '',
          stdout: JSON.stringify({ status: 1 - status, result: { id: 'unexpected' } }),
        }))
      );
    }
  });

  it('invokes the platform CLI and passes the selection without shell expansion', async () => {
    let captured: unknown;
    await runDeployJson(['validate', '--manifest', 'a b.xml'], [], async (command, args) => {
      captured = [command, args];
      return { status: 0, stdout: JSON.stringify({ status: 0, result: {} }), stderr: '' };
    });
    assert.deepEqual(captured, [
      process.platform === 'win32' ? 'sf.cmd' : 'sf',
      ['project', 'deploy', 'validate', '--manifest', 'a b.xml', '--json'],
    ]);
  });

  it('keeps ambiguous diagnostics distinct from proof of no submission', async () => {
    const manifest = 'Parsing --manifest No file found at missing.xml';
    const missing = 'The specified manifest file could not be found';
    for (const [args, status, name, message] of [
      [['report', '--manifest', 'missing.xml'], 2, 'Error', manifest],
      [['start'], 2, 'InvalidApiVersionError', 'Connection lost after upload'],
      [['start'], 2, 'Error', manifest],
      [['start', '--manifest', 'missing.xml'], 2, 'Error', 'Upload interrupted'],
      [['start'], 1, 'SfError', missing],
      [['start', '--manifest', 'missing.xml'], 1, 'Error', missing],
    ] as const) {
      await assert.rejects(
        runDeployJson([...args], [], async () => ({
          status,
          stderr: '',
          stdout: JSON.stringify({ status, name, message }),
        })),
        (error) => error instanceof Error && !(error instanceof NoSubmission)
      );
    }
  });
});

describe('Smart split deployment receipts', () => {
  const first = '0Af000000000001AAA';
  const next = '0Af000000000002AAA';
  let root: string;
  let manifest: string;
  let steps: ReturnType<typeof smartSteps>;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'split-contract-'));
    manifest = join(root, 'package.xml');
    writeFileSync(manifest, 'original');
    steps = smartSteps([manifest]);
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    if (steps) rmSync(join(tmpdir(), 'hardis-smart-plan-' + steps.token), { recursive: true, force: true });
  });

  it('claims the next step before upload and restores staging after an uncertain response', async () => {
    const step = currentSmartStep(steps, first);
    const events: string[] = [];
    await assert.rejects(
      step.advance(
        {},
        async () => () => events.push('restore'),
        async () => {
          events.push('submit');
          assert.throws(() => currentSmartStep(steps, first));
          throw new Error('upload interrupted');
        }
      ),
      { message: t('asyncSmartStepUnknown', { step: 2, candidate: t('choiceNo') }) + ' ' + t('asyncJobUnknown') }
    );
    assert.deepEqual(events, ['submit', 'restore']);
    assert.throws(() => currentSmartStep(steps, first));
  });

  it('refuses a manifest changed during staging before calling the transport', async () => {
    const events: string[] = [];
    await assert.rejects(
      currentSmartStep(steps, first).advance(
        {},
        async (file) => {
          writeFileSync(file, 'changed');
          return () => events.push('restore');
        },
        async () => {
          events.push('submit');
          return next;
        }
      )
    );
    assert.deepEqual(events, ['restore']);
  });

  it('checks the saved parent, counts and job identity before resuming', async () => {
    const step = currentSmartStep(steps, first);
    await step.advance(
      { numberComponentsDeployed: 2, numberComponentsTotal: 4, numberTestsCompleted: 3, numberTestsTotal: 5 },
      async () => () => {},
      async () => next
    );
    const resumed = currentSmartStep(steps, first);
    assert.equal(resumed.id, next);
    const totals = resumed.previous[0];
    assert.deepEqual(
      [totals.componentsDeployed, totals.componentsTotal, totals.testsRun, totals.testsTotal],
      [2, 4, 3, 5]
    );
    const path = join(step.dir, '1');
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    for (const change of [
      { parent: next },
      { id: first },
      { id: 'bad' },
      { totals: { ...totals, testsRun: -1 } },
      { totals: { ...totals, testsRun: 1.5 } },
    ]) {
      writeFileSync(path, JSON.stringify({ ...saved, ...change }));
      assert.throws(() => currentSmartStep(steps, first));
    }
  });
});

describe('deployment polling response validation', () => {
  const id = '0Af000000000001AAA';
  const report = { id, checkOnly: true, status: 'Succeeded', success: true, done: true };
  it('rejects malformed and inconsistent status before accepting a result', async () => {
    for (const change of [
      { id: 'unexpected' },
      { checkOnly: false },
      { done: 1 },
      { status: 'Unknown' },
      { status: null },
      { success: 'true' },
    ]) {
      const org: any = {
        getConnection: () => ({ metadata: { checkDeployStatus: async () => ({ ...report, ...change }) } }),
      };
      await assert.rejects(readDeployStatus(org, id, performance.now() + 1000, 0, true));
    }
  });

  it('does not retry an expired session even when the gateway reports a transient status', async () => {
    let attempts = 0;
    const expired = Object.assign(new Error('expired'), { statusCode: 503, errorCode: 'INVALID_SESSION_ID' });
    const org: any = {
      getConnection: () => ({
        metadata: {
          checkDeployStatus: async () => {
            attempts++;
            throw expired;
          },
        },
      }),
    };
    await assert.rejects(readDeployStatus(org, id, performance.now() + 1000, 1, true), expired);
    assert.equal(attempts, 1);
  });
});

describe('deployment command entry points', () => {
  for (const Command of [Start, Validate]) {
    it(Command.name + ' dispatches to the reservation for the parsed target', async () => {
      const previous = process.env.SKIP_TECHNICAL_ORG;
      const stop = new Error('stop before acquiring a deployment slot');
      const target = {
        getConnection: () => undefined,
        getOrgId: () => {
          throw stop;
        },
      };
      try {
        process.env.SKIP_TECHNICAL_ORG = 'true';
        const command = { parse: async () => ({ flags: { 'target-org': target } }) };
        await assert.rejects(Command.prototype.run.call(command as any), (error) => error === stop);
      } finally {
        if (previous === undefined) delete process.env.SKIP_TECHNICAL_ORG;
        else process.env.SKIP_TECHNICAL_ORG = previous;
      }
    });
  }

  it('rejects changed Smart resume input before computing deployment mode', async () => {
    const flags = {
      resume: true,
      delta: true,
      get agent() {
        throw new Error('read mode before validation');
      },
    };
    await assert.rejects(Smart.prototype.run.call({ parse: async () => ({ flags }) } as any), {
      message: t('asyncSmartResumeFlags'),
    });
  });
});

describe('resuming deployment waits', () => {
  it('queries exactly at the scheduled deadline, never early or after it', async () => {
    const original = Date.now;
    let now = 1000000;
    let reads = 0;
    const conn: any = {
      query: async () => {
        reads++;
        return { done: true, records: [], totalSize: 0 };
      },
    };
    const condition = { soql: 'SELECT Id FROM Account', until: 'no-rows' as const, waitTimeoutMinutes: 1 };
    const progress = { startedAt: now - 60000, nextPollAt: now };
    try {
      Date.now = () => now;
      now--;
      assert.equal(await checkWaitForOnce(condition, conn, progress), null);
      assert.equal(reads, 0);
      now++;
      assert.equal((await checkWaitForOnce(condition, conn, progress))?.met, true);
      assert.equal(reads, 1);
      now++;
      assert.equal((await checkWaitForOnce(condition, conn, progress))?.met, false);
      assert.equal(reads, 1);
    } finally {
      Date.now = original;
    }
  });
});

describe('Smart deployment inputs and coverage', () => {
  it('omits deferred destructive manifests and test names for NoTestRun', () => {
    const args = smartArgs('package.xml', 'NoTestRun', {
      targetUsername: 'target',
      testClasses: 'A B',
      postDestructiveChanges: 'post.xml',
      destructiveChangesAfterDeployment: true,
    });
    assert.ok(!args.includes('--tests'));
    assert.ok(!args.includes('--post-destructive-changes'));
    assert.throws(() => assertSmartFlags({ resume: true, packagexml: 'replacement.xml' }));
  });

  it('requires integral location and uncovered counts independently', () => {
    assert.throws(() => smartCoverage([{ numLocations: 4.5, numLocationsNotCovered: 2 }]));
    assert.throws(() => smartCoverage([{ numLocations: 4, numLocationsNotCovered: 2.5 }]));
  });

  it('checks both target and mode for short cache keys, then cleans up each isolated report', async () => {
    const root = mkdtempSync(join(tmpdir(), 'smart-coverage-contract-'));
    const id = '0Af000000000001AAA';
    const report = { id, done: true, checkOnly: true, status: 'Succeeded' };
    let calls = 0;
    let pct = 0;
    const run = async (exe: string, args: string[]) => {
      calls++;
      assert.equal(exe, process.platform === 'win32' ? 'sf.cmd' : 'sf');
      assert.deepEqual(args.slice(-2), ['--coverage-formatters', 'json-summary']);
      const dir = join(args[args.indexOf('--results-dir') + 1], 'coverage');
      mkdirSync(dir);
      writeFileSync(join(dir, 'coverage.json'), '{}');
      writeFileSync(join(dir, 'coverage-summary.json'), JSON.stringify({ total: { lines: { pct } } }));
      return { status: 0, stdout: JSON.stringify({ result: report }), stderr: '' };
    };
    const format = (target: string, dryRun: boolean) =>
      formatSmartCoverage(report, 'target', root, true, run, {
        [id.slice(0, 15)]: { 'target-org': target, 'dry-run': dryRun },
      });
    try {
      await format('other', true);
      await format('target', false);
      assert.equal(calls, 0);
      for (const value of [0, 100, -1, 101]) {
        pct = value;
        assert.equal(await format('target', true), value < 0 || value > 100 ? undefined : value.toFixed(2));
        assert.ok(!readdirSync(root).some((name) => name.startsWith('.smart-')));
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Smart submission ambiguity', () => {
  it('retains its slot when the transport and empty-deployment diagnosis disagree', async () => {
    const empty = { status: 1, name: 'NothingToDeploy', message: 'No local changes' };
    const id = '0Af000000000001AAA';
    const org: any = { getOrgId: () => '00D000000000001', getUsername: () => 'target' };
    for (const [status, body] of [
      [2, empty],
      [1, { ...empty, name: 'UnexpectedError' }],
      [1, { ...empty, message: null }],
      [1, { ...empty, result: { id } }],
      [1, { ...empty, id }],
      [0, { status: 1, result: { id } }],
      [1, { status: 0, result: { id } }],
    ] as const) {
      const root = mkdtempSync(join(tmpdir(), 'smart-ambiguous-'));
      try {
        let calls = 0;
        const job = new AsyncJob<any>('target', 'smart', (value) => value === id, root);
        const submit = () =>
          runSmartCheck(
            org,
            { async: true, check: true },
            async (plan) => {
              plan.args = ['start'];
              plan.context = { testClasses: '', testlevel: 'RunLocalTests', label: 'check', delta: false, started: 1 };
            },
            async () => {},
            job,
            async () => {
              calls++;
              return { status, stdout: JSON.stringify(body), stderr: '' };
            }
          );
        await assert.rejects(submit());
        await assert.rejects(submit());
        assert.equal(calls, 1);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
});

describe('Smart Quick Deploy recovery', () => {
  it('binds the validation, transport mode and Quick Deploy marker to the saved revision', async () => {
    const root = mkdtempSync(join(tmpdir(), 'quick-contract-'));
    const previous = process.env.SF_ORG_METADATA_REST_DEPLOY;
    const id = '0Af000000000001AAA';
    const validation = '0Af000000000002AAA';
    const requests: unknown[] = [];
    const completions: unknown[] = [];
    const metadata = {
      deployRecentValidation: async (request: unknown) => {
        requests.push(request);
        return id;
      },
      checkDeployStatus: async (requested: string) => ({
        id: requested,
        completedDate: new Date().toISOString(),
        done: true,
        success: true,
        status: 'Succeeded',
        checkOnly: requested === validation,
        details: {},
      }),
    };
    const org: any = {
      getUsername: () => 'target',
      getOrgId: () => '00D000000000001',
      getConnection: () => ({ metadata }),
    };
    const job = new AsyncJob<any>('target', 'smart', (value) => value === id, root);
    let revision = 'a'.repeat(40);
    const invoke = (flags: Record<string, unknown>) =>
      runSmartCheck(
        org,
        flags,
        async (plan) => {
          plan.quickValidation = validation;
          plan.context = {
            real: true,
            label: 'package',
            testClasses: '',
            testlevel: 'NoTestRun',
            delta: false,
            started: 1,
          };
        },
        async (_, saved) => {
          completions.push(saved.quick);
        },
        job,
        async () => {
          throw Error('unexpected fallback');
        },
        undefined,
        1,
        undefined,
        async () => revision
      );
    try {
      process.env.SF_ORG_METADATA_REST_DEPLOY = 'true';
      assert.equal((await invoke({ async: true })).done, false);
      assert.deepEqual(requests, [{ id: validation, rest: true }]);
      revision = 'b'.repeat(40);
      await assert.rejects(invoke({ resume: true, 'job-id': id }));
      revision = 'a'.repeat(40);
      assert.equal((await invoke({ resume: true, 'job-id': id })).success, true);
      assert.deepEqual(completions, [true]);
      assert.equal(requests.length, 1);
    } finally {
      if (previous === undefined) delete process.env.SF_ORG_METADATA_REST_DEPLOY;
      else process.env.SF_ORG_METADATA_REST_DEPLOY = previous;
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Quick Deploy diagnostics', () => {
  it('preserves the validation reason when permitting a fallback before submission', async () => {
    const root = mkdtempSync(join(tmpdir(), 'validation-contract-'));
    const validation = '0Af000000000001AAA';
    const metadata = {
      checkDeployStatus: async () => ({
        id: validation,
        checkOnly: true,
        done: true,
        success: false,
        status: 'Canceled',
      }),
    };
    const org: any = {
      getUsername: () => 'target',
      getOrgId: () => '00D000000000001',
      getConnection: () => ({ metadata }),
    };
    try {
      const result = await foregroundQuickDeploy(
        org,
        validation,
        { real: true, label: 'package', testClasses: '', testlevel: 'NoTestRun', delta: false, started: 1 },
        new AsyncJob<any>('target', 'smart', () => false, root)
      );
      assert.equal(result.status, 1);
      assert.equal(result.errorMessage, t('asyncQuickRefused', { validation, reason: t('asyncQuickCanceled') }));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('preserves a diagnostic and otherwise returns the terminal status', () => {
    const report = { success: true, status: 'Succeeded' };
    assert.equal(finishSmartQuickDeploy(report).errorMessage, 'Succeeded');
    assert.equal(finishSmartQuickDeploy({ ...report, errorMessage: 'warning' }).errorMessage, 'warning');
  });
});
