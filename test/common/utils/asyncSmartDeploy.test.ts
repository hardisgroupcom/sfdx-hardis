import assert from 'node:assert/strict';
import { commandSignal } from '../../../src/common/utils/commandSignal.js';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { t } from '../../../src/common/utils/i18n.js';
import { directSmartCheckTarget, formatSmartCoverage, reserveSmartSources, smartActionFacts, smartActionSummary } from '../../../src/common/utils/asyncSmartDeploy.js';
import { extractOrgCoverageFromLog, smartDeploy } from '../../../src/common/utils/deployUtils.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Parser } from '@oclif/core';
import Smart from '../../../src/commands/hardis/project/deploy/smart.js';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { AsyncJob, definitiveCompletionFailure, NoSubmission } from '../../../src/common/utils/asyncJob.js';
import { smartSteps } from '../../../src/common/utils/asyncSmartSteps.js';
import { assertSmartFlags, runSmartCheck, smartArgs, smartCoverage, SmartContext, SmartPlan } from '../../../src/common/utils/asyncSmartDeploy.js';

describe('async Smart validation', () => {
  const id = '0Af000000000001AAA';
  const context = { testlevel: 'RunSpecifiedTests', testClasses: 'A B', label: 'check', delta: true, started: 1 };
  let root: string;
  let job: AsyncJob<{ context?: SmartContext }>;
  let events: string[];
  let report: any;
  const org: any = {
    getOrgId: () => '00D000000000001',
    getUsername: () => 'target',
    getConnection: () => ({ metadata: { checkDeployStatus: async (requested: string, details: boolean) => {
      if (requested === '0Af000000000002AAA') {
        events.push('validation');
        return { id: requested, checkOnly: true, done: true, success: true, status: 'Succeeded', completedDate: new Date().toISOString() };
      }
      assert.equal(requested, id);
      events.push(details ? 'report' : 'summary');
      return details ? report : { ...report, details: undefined };
    } } }),
  };
  const prepare = async (plan: SmartPlan) => {
    events.push('prepare');
    plan.args = ['start'];
    plan.context = context;
    plan.restore = () => events.push('restore');
  };
  const submit = async () => {
    events.push('submit');
    return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
  };
  const complete = async (result: any, saved: SmartContext) => {
    assert.deepEqual(saved, context);
    events.push(result.success ? 'success' : 'failure');
  };
  const marker = () => join(root, 'simulation.json');
  const tracking = () => ({ file: marker(), readCache: () => ({ [id]: { 'target-org': 'target', 'dry-run': true } }) });
  const start = () => runSmartCheck(org, { async: true, check: true }, prepare, complete, job, submit, tracking());
  const resume = (requested?: string) => runSmartCheck(org, { resume: true, 'job-id': requested }, prepare, complete, job, submit, tracking());

  it('waits by default, releases staging before polling and allows another org to finish', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let ready!: () => void;
    const polling = new Promise<void>(resolve => { ready = resolve; });
    const slow = { ...org, getConnection: () => ({ metadata: { checkDeployStatus: async () => {
      ready();
      await gate;
      return report;
    } } }) };
    const stage = async (plan: SmartPlan) => {
      plan.claimActions!();
      await prepare(plan);
      const releaseSources = await reserveSmartSources(root, 0, root);
      plan.restore = async () => {
        await Promise.resolve();
        releaseSources();
        events.push('restore');
      };
    };
    let settled = false;
    const waiting = runSmartCheck(slow, { check: true }, stage, complete, job, submit, tracking(), 1)
      .then(result => ({ result }), error => ({ error }))
      .finally(() => { settled = true; });
    try {
      assert.equal(await Promise.race([polling.then(() => 'polling'), waiting]), 'polling');
      assert.deepEqual(events, ['prepare', 'submit', 'restore']);
      assert.ok(existsSync(marker()));
      await assert.rejects(start());
      Object.assign(report, { done: true, success: true, status: 'Succeeded' });
      const other = new AsyncJob<{ context?: SmartContext }>('other', 'smart', value => value === id, root);
      assert.equal((await runSmartCheck({ ...org, getOrgId: () => '00D000000000002' }, { check: true }, stage, complete, other, submit)).done, true);
      assert.equal(settled, false, 'the first org must still be waiting for its poll');
    } finally {
      Object.assign(report, { done: true, success: true, status: 'Succeeded' });
      release();
      await waiting;
    }
    const outcome = await waiting;
    assert.ok('result' in outcome && outcome.result.success);
    assert.equal(events.filter(e => e === 'success').length, 2);
    assert.ok(!existsSync(marker()));
  });

  it('times out without replay and recovers the exact simulation', async () => {
    await assert.rejects(runSmartCheck(org, { check: true, wait: 0 }, prepare, complete, job, submit, tracking()), {
      name: 'DeploymentStillRunning',
      message: 'Smart Deploy is still running. For plans with steps or a saved revision, use the same clean checkout and CI run. ' +
        'Resume with sf hardis:project:deploy:smart --resume --job-id ' + id,
      data: { deployId: id },
    });
    assert.ok(existsSync(marker()));
    await assert.rejects(start());
    Object.assign(report, { done: true, status: 'Canceled' });
    assert.equal((await resume(id)).success, false);
    assert.deepEqual(events, ['prepare', 'submit', 'restore', 'report', 'failure']);
  });

  it('restores the original QuickAction bytes before checking the accepted ZIP', async () => {
    const cwd = process.cwd();
    const dummy = process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY;
    const dir = join(root, 'force-app', 'main', 'default', 'quickActions');
    const action = join(dir, 'Object__c.Action.quickAction-meta.xml');
    const manifest = join(root, 'package.xml');
    mkdirSync(dir, { recursive: true });
    writeFileSync(action, 'original\r\n');
    writeFileSync(manifest, '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types>' +
      '<members>Object__c.Action</members><name>QuickAction</name></types><version>65.0</version></Package>');
    const target = { ...org, getConnection: () => ({ metadata: { checkDeployStatus: async () => {
      assert.equal(readFileSync(action, 'utf8'), 'original\r\n');
      return { ...report, done: true, status: 'Succeeded', success: true };
    } } }) };
    try {
      process.chdir(root);
      process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY = 'true';
      let staged: SmartPlan;
      const result = await runSmartCheck(target, { check: true }, plan => {
        staged = plan;
        return smartDeploy(manifest, true, 'NoTestRun', false, null, {
          asyncPlan: plan, targetUsername: 'target', conn: {}, testClasses: '', replacementRules: false,
        });
      }, async accepted => {
        assert.match(await staged.finish!(accepted), /Successfully checked deployment/);
        events.push('complete');
      }, job, async (_exe, args) => {
        assert.ok(args.includes('--dry-run') && args.includes('--async'));
        assert.match(readFileSync(action, 'utf8'), /NoQuickAction/);
        return submit();
      });
      assert.equal(result.deployId, id);
      assert.equal(result.deployStatus, 'Succeeded');
      assert.deepEqual(events, ['submit', 'complete']);
    } finally {
      process.chdir(cwd);
      if (dummy === undefined) delete process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY;
      else process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY = dummy;
    }
  });

  it('polls a real step until terminal before submitting the next and never creates a simulation marker', async () => {
    Object.assign(report, { checkOnly: false });
    let polls = 0;
    const real = { ...org, getConnection: () => ({ metadata: {
      checkDeployStatus: async (requested: string, details: boolean) => {
        assert.equal(requested, id);
        events.push(details ? 'report' : 'summary');
        if (++polls > 1) Object.assign(report, { status: 'Succeeded', done: true, success: true });
        return details ? report : { ...report, details: undefined };
      },
    } }) };
    const step = () => runSmartCheck(real, {}, async plan => {
      plan.args = smartArgs('manifest', context.testlevel, { targetUsername: 'target', testClasses: '' }, false);
      assert.ok(!plan.args.includes('--dry-run'));
      assert.ok(plan.args.includes('--async'));
      plan.context = { ...context, real: true };
    }, async () => { events.push('complete'); }, job, submit, tracking(), 1);
    const terminal = { orgId: org.getOrgId(), deployId: id, deployStatus: 'Succeeded', done: true, success: true };
    const runStep = () => step().catch(error => ({ error }));
    assert.deepEqual(await runStep(), terminal);
    assert.deepEqual(await runStep(), terminal);
    assert.deepEqual(events, ['submit', 'summary', 'summary', 'report', 'complete', 'submit', 'summary', 'report', 'complete']);
    assert.ok(!existsSync(marker()));
  });

  it('quick deploy uses the selected connection and waits for the new deployment ID', async () => {
    const validation = '0Af000000000002AAA';
    Object.assign(report, { checkOnly: false, done: true, status: 'Succeeded', success: true });
    const real = { ...org, getConnection: () => ({ metadata: {
      ...org.getConnection().metadata,
      deployRecentValidation: async (options: { id: string }) => {
        assert.equal(options.id, validation);
        events.push('quick');
        return id;
      },
    } }) };
    await runSmartCheck(real, {}, async plan => {
      plan.quickValidation = validation;
      plan.context = { ...context, real: true };
    }, async () => { events.push('complete'); }, job, submit, tracking());
    assert.deepEqual(events, ['validation', 'quick', 'summary', 'report', 'complete']);
    assert.ok(!existsSync(marker()));
  });

  let previousBranch: string | undefined;
  beforeEach(() => {
    // isGitRepo can be cached from the suite's checkout. The temporary projects have no Git branch.
    previousBranch = process.env.CI_COMMIT_REF_NAME;
    process.env.CI_COMMIT_REF_NAME = 'smart-test';
    root = mkdtempSync(join(tmpdir(), 'smart-check-'));
    events = [];
    job = new AsyncJob(org.getOrgId(), 'smart', value => value === id, root);
    report = { id, status: 'InProgress', done: false, success: false, checkOnly: true, details: {} };
  });
  afterEach(() => {
    if (previousBranch === undefined) delete process.env.CI_COMMIT_REF_NAME;
    else process.env.CI_COMMIT_REF_NAME = previousBranch;
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps only display facts even if a saved action contains executable fields', () => {
    const unsafe = { command: 'secret', label: 'secret', parameters: { token: 'secret' }, allowFailure: true,
      result: { statusCode: 'failed', output: 'secret', outputs: { key: 'secret' } } };
    const facts = smartActionFacts({ commands: [unsafe] } as any);
    assert.deepEqual(facts, [{ statusCode: 'failed', allowFailure: true }]);
    const summary = smartActionSummary([{ ...unsafe, ...facts![0] }]);
    assert.equal(summary?.commands[0].result?.statusCode, 'failed');
    assert.equal(summary?.commands[0].allowFailure, true);
    assert.ok(!JSON.stringify(summary).includes('secret'));
  });

  it('tracks the accepted simulation through pending and clears on terminal failure', async () => {
    await start();
    const saved = JSON.parse(readFileSync(marker(), 'utf8'));
    assert.equal(saved.jobId, id);
    assert.equal(saved.orgId, org.getOrgId());
    assert.equal(saved.targetUsername, 'target');
    assert.equal(saved.dryRun, true);
    await resume();
    assert.ok(existsSync(marker()));
    Object.assign(report, { done: true, status: 'Failed' });
    await resume();
    assert.ok(!existsSync(marker()));
  });

  it('leaves another target’s cancellation marker untouched', async () => {
    const other = JSON.stringify({ jobId: id, dryRun: true, targetUsername: 'other' });
    writeFileSync(marker(), other);
    await start();
    Object.assign(report, { done: true, status: 'Canceled' });
    await resume();
    assert.equal(readFileSync(marker(), 'utf8'), other);
  });

  it('tracks only the accepted direct CI check on a matching connection until terminal', async () => {
    const conn = { ...org.getConnection(), getUsername: org.getUsername, getAuthInfoFields: () => ({ orgId: org.getOrgId() }) };
    assert.equal(directSmartCheckTarget(conn, 'other'), undefined);
    assert.equal(directSmartCheckTarget({ ...conn, getAuthInfoFields: undefined }, 'target'), undefined);
    const target = directSmartCheckTarget(conn, 'target')!;
    conn.metadata.checkDeployStatus = async () => {
      assert.equal(JSON.parse(readFileSync(marker(), 'utf8')).jobId, id);
      return { ...report, done: true, success: true, status: 'Succeeded' };
    };
    await runSmartCheck(target, { check: true }, prepare, complete, job, submit, tracking());
    assert.deepEqual(events, ['prepare', 'submit', 'restore', 'success']);
    assert.ok(!existsSync(marker()));
  });

  it('never tracks a missing, conflicting or non-simulation cache entry', async () => {
    for (const cache of [{}, { [id]: { 'target-org': 'other', 'dry-run': true } },
      { [id]: { 'target-org': 'target', 'dry-run': false } }]) {
      await runSmartCheck(org, { async: true, check: true }, prepare, complete, job, submit,
        { file: marker(), readCache: () => cache });
      assert.ok(!existsSync(marker()));
      Object.assign(report, { done: true, status: 'Failed' });
      await resume();
    }
  });

  it('requests plain JSON for Smart submission', async () => {
    let color: string | undefined;
    await runSmartCheck(org, { async: true, check: true }, prepare, complete, job, async (_exe, _args, options) => {
      color = options?.env?.FORCE_COLOR;
      return submit();
    }, tracking());
    assert.equal(color, '0');
  });

  it('accepts only fresh artifacts for the exact failed validation and target', async () => {
    Object.assign(report, { done: true, status: 'Failed' });
    const file = join(root, 'apex-coverage-results.json');
    let calls = 0;
    let returned = { ...report, id: 'other' };
    const run = async (_exe: string, args: string[], options?: { env?: NodeJS.ProcessEnv }) => {
      calls++;
      assert.equal(options?.env?.FORCE_COLOR, '0');
      assert.deepEqual(args.slice(0, 7), ['project', 'deploy', 'report', '--job-id', id, '--target-org', 'target']);
      const dir = join(args[args.indexOf('--results-dir') + 1], 'coverage');
      mkdirSync(dir);
      writeFileSync(join(dir, 'coverage.json'), '{"new":true}');
      writeFileSync(join(dir, 'coverage-summary.json'), '{"total":{"lines":{"pct":75}}}');
      return { status: 1, stdout: JSON.stringify({ result: returned }), stderr: '' };
    };
    await formatSmartCoverage({ ...report, done: false }, 'target', root, true, run, {});
    await formatSmartCoverage(report, 'target', root, true, run, { [id]: { 'target-org': 'other' } });
    assert.equal(calls, 0);
    await formatSmartCoverage(report, 'target', root, true, run, {});
    assert.ok(!existsSync(file));
    returned = report;
    assert.equal(await formatSmartCoverage(report, 'target', root, true, run, {}), '75.00');
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { new: true });
    assert.ok(existsSync(join(root, 'coverage', 'coverage-summary.json')));
  });

  it('keeps synchronous defaults and rejects incompatible flags before preparation', async () => {
    const flags = { ...Smart.flags };
    delete flags['target-org'];
    const parse = (argv: string[]) => Parser.parse(argv, { flags, strict: true });
    assert.equal((await parse([])).flags.async, undefined);
    await assert.rejects(parse(['--job-id', id]));
    await assert.rejects(parse(['--resume', '--async']));
    for (const mode of ['--check', '--agent', '--major-branch-check']) {
      assertSmartFlags((await parse(['--async', mode])).flags);
    }
    assertSmartFlags((await parse(['--async'])).flags);
    assert.throws(() => assertSmartFlags({ resume: true, delta: true }));
    for (const key of ['pre-deploy-actions-only', 'post-deploy-actions-only', 'skip-pre-deploy-actions', 'skip-post-deploy-actions']) {
      assert.throws(() => assertSmartFlags({ async: true, check: true, [key]: true }));
    }
  });

  it('uses only dry-run submission with selected tests and destructive manifests', () => {
    assert.deepEqual(smartArgs('my manifest', context.testlevel, {
      targetUsername: 'target', testClasses: 'A B', preDestructiveChanges: 'pre', postDestructiveChanges: 'post',
    }), ['project', 'deploy', 'start', '--async', '--dry-run', '--json', '--ignore-warnings', '--ignore-conflicts',
      '--target-org', 'target', '--manifest', 'my manifest', '--test-level', context.testlevel, '--tests', 'A', '--tests', 'B',
      '--pre-destructive-changes', 'pre', '--post-destructive-changes', 'post']);
  });

  it('reserves before hooks, restores after submission and completes exactly once', async () => {
    assert.equal((await start()).done, false);
    await assert.rejects(start());
    assert.equal((await resume()).success, null);
    assert.deepEqual(events, ['prepare', 'submit', 'restore', 'report']);
    Object.assign(report, { status: 'Succeeded', done: true, success: true });
    assert.equal((await resume()).success, true);
    await assert.rejects(resume());
    assert.deepEqual(events.slice(4), ['report', 'success']);
  });

  it('rejects unrelated and real jobs and handles a failed validation once', async () => {
    await start();
    await assert.rejects(resume('wrong'));
    Object.assign(report, { done: true, status: 'Failed', checkOnly: false });
    await assert.rejects(resume());
    report.checkOnly = true;
    assert.equal((await resume()).success, false);
    assert.deepEqual(events.slice(3), ['report', 'report', 'failure']);
  });

  it('keeps an interrupted submission reserved and rejects a supplied ID without a saved receipt', async () => {
    const unknown = { message: t('asyncJobUnknown') };
    await assert.rejects(runSmartCheck(org, { async: true, check: true }, prepare, complete, job, async () => {
      events.push('submit');
      throw new Error('lost response');
    }), unknown);
    const pending = join(root, readdirSync(root)[0]);
    const state = join(pending, 'state.json');
    const { token } = JSON.parse(readFileSync(state, 'utf8'));
    const reconcile = { message: 'smart ' + t('asyncJobReconcile', { pending, token }) };
    Object.assign(report, { status: 'Succeeded', done: true, success: true });
    await assert.rejects(start(), unknown);
    await assert.rejects(resume(), reconcile);
    await assert.rejects(resume(id), reconcile);
    await assert.rejects(resume(), reconcile);
    await assert.rejects(start(), unknown);
    assert.equal(JSON.parse(readFileSync(state, 'utf8')).token, token);
    assert.ok(!existsSync(join(pending, token, 'job')));
    assert.deepEqual(events, ['prepare', 'submit', 'restore']);
  });

  it('resumes a matching saved ID and completes once without replaying hooks', async () => {
    await start();
    assert.equal((await resume(id)).success, null);
    Object.assign(report, { status: 'Succeeded', done: true, success: true });
    assert.equal((await resume()).success, true);
    await assert.rejects(resume(id));
    assert.deepEqual(events, ['prepare', 'submit', 'restore', 'report', 'report', 'success']);
  });

  it('releases a no-op reservation and preserves its completed response', async () => {
    const result = await runSmartCheck(org, { async: true, check: true }, async plan => {
      plan.claimActions!();
      return { deployId: null };
    }, complete, job, submit);
    assert.deepEqual(result, { deployId: null, done: true, success: true });
    assert.deepEqual(events, []);
    await start();
  });

  it('releases a Git refusal before any command or comment in an empty project', async () => {
    const cwd = process.cwd();
    const guard = GitProvider.assertGitRepositoryNotRefused;
    try {
      process.chdir(root);
      GitProvider.assertGitRepositoryNotRefused = async () => {
        events.push('git-check');
        throw new Error('fixture refusal');
      };
      await assert.rejects(runSmartCheck(org, { check: true }, plan =>
        smartDeploy(join(root, 'missing.xml'), true, 'NoTestRun', false, null, {
          asyncPlan: plan, targetUsername: 'target', conn: {}, testClasses: '', replacementRules: false,
        }), complete, job, submit), { message: 'fixture refusal' });
      assert.deepEqual(events, ['git-check']);
    } finally {
      GitProvider.assertGitRepositoryNotRefused = guard;
      process.chdir(cwd);
    }
    await start();
    assert.deepEqual(events, ['git-check', 'prepare', 'submit', 'restore']);
  });

  it('claims before a draft-file comment and retains a failed comment for reconciliation', async () => {
    const cwd = process.cwd();
    const post = GitProvider.managePostPullRequestComment;
    const info = GitProvider.getPullRequestInfo;
    const data = globalThis.pullRequestData;
    try {
      process.chdir(root);
      mkdirSync(join(root, 'scripts', 'actions'), { recursive: true });
      writeFileSync(join(root, 'scripts', 'actions', '.sfdx-hardis.draft.yml'), '');
      GitProvider.getPullRequestInfo = async () => null;
      GitProvider.managePostPullRequestComment = async () => {
        events.push('comment');
        throw new Error('comment interrupted');
      };
      await assert.rejects(runSmartCheck(org, { check: true }, plan => {
        const claim = plan.claimActions!;
        plan.claimActions = () => { claim(); events.push('claimed'); };
        return smartDeploy(join(root, 'missing.xml'), true, 'NoTestRun', false, null, {
          asyncPlan: plan, targetUsername: 'target', conn: {}, testClasses: '', replacementRules: false,
        });
      }, complete, job, submit), /reconcile/);
      await assert.rejects(start(), /reconcile/);
      assert.deepEqual(events, ['claimed', 'comment']);
    } finally {
      GitProvider.managePostPullRequestComment = post;
      GitProvider.getPullRequestInfo = info;
      globalThis.pullRequestData = data;
      process.chdir(cwd);
    }
  });

  for (const empty of [true, false]) {
    it('retains the action claim on interrupted ' + (empty ? 'empty' : 'metadata') + ' preparation', async () => {
      const cwd = process.cwd();
      const manifest = join(root, 'package.xml');
      if (!empty) writeFileSync(manifest, '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types>' +
        '<members>Demo</members><name>ApexClass</name></types><version>65.0</version></Package>');
      try {
        process.chdir(root);
        await assert.rejects(runSmartCheck(org, { check: true }, async plan => {
          const claim = plan.claimActions!;
          plan.claimActions = () => {
            claim();
            events.push('claimed');
            throw new Error('interrupted');
          };
          return smartDeploy(manifest, true, 'NoTestRun', false, null, {
            extraCommands: empty ? [] : [{ preOrPost: "commandsPreDeploy", id: "guard", runOnlyOnceByOrg: false, label: "guard", type: "command", command: "true", context: "check-deployment-only" }],
            asyncPlan: plan, targetUsername: 'target', conn: {}, testClasses: '', replacementRules: false,
          });
        }, complete, job, async () => assert.fail("unexpected submission")), /reconcile/);
        await assert.rejects(start(), /reconcile/);
        await assert.rejects(resume(id), /reconcile/);
        assert.deepEqual(events, ['claimed']);
      } finally {
        process.chdir(cwd);
      }
    });
  }

  it('releases a failed preparation without submitting and never repeats a failed terminal hook', async () => {
    await assert.rejects(runSmartCheck(org, { async: true, check: true }, async () => {
      throw new Error('preflight');
    }, complete, job, submit), /preflight/);
    assert.deepEqual(events, []);
    await start();
    Object.assign(report, { status: 'Succeeded', done: true, success: true });
    await assert.rejects(runSmartCheck(org, { resume: true }, prepare, async () => {
      events.push('hook');
      throw new Error('coverage');
    }, job, submit), /reconcile/);
    await assert.rejects(resume(), /reconcile/);
    assert.deepEqual(events, ['prepare', 'submit', 'restore', 'report', 'hook']);
  });

  it('uses the same gate for the org coverage log and the matching job rows', async () => {
    const rows = [{ numLocations: 6, numLocationsNotCovered: 0 }, { numLocations: 2, numLocationsNotCovered: 2 }];
    assert.equal(await extractOrgCoverageFromLog('Org Wide Coverage 75%'), smartCoverage(rows));
  });

  it('releases only a proven empty submission and does not retry the child', async () => {
    await assert.rejects(runSmartCheck(org, { check: true }, prepare, complete, job, async () => ({
      status: 1, stdout: JSON.stringify({ status: 1, name: 'NothingToDeploy', message: 'No local changes to deploy' }), stderr: '',
    })), NoSubmission);
    assert.deepEqual(await start().catch(error => ({ error })), {
      orgId: org.getOrgId(), deployId: id, deployStatus: 'Queued', done: false, success: null,
    });
    assert.deepEqual(events, ['prepare', 'restore', 'prepare', 'submit', 'restore']);
  });

  it('recovers a real step without replaying the remaining plan or reporting overall success', async () => {
    await assert.rejects(runSmartCheck(org, { wait: 0 }, async plan => {
      plan.context = { ...context, real: true };
      plan.args = ['start', '--async'];
    }, complete, job, submit), /--resume --job-id/);
    Object.assign(report, { checkOnly: false, done: true, status: 'Succeeded', success: true });
    await assert.rejects(resume(id), { message: id + ' Succeeded - ' + t('asyncSmartStepReleased') });
    await assert.rejects(resume(id));
    assert.deepEqual(events, ['submit', 'report']);
  });

  it('reports only the saved foreground validation step and never replays completion', async () => {
    await job.start({ context: { ...context, stepOnly: true } }, async () => {}, async () => id);
    await assert.rejects(resume('wrong'), { message: t('asyncJobMissing') });
    assert.equal((await resume(id)).done, false);
    Object.assign(report, { done: true, status: 'Succeeded', success: true });
    await assert.rejects(resume(id), { message: id + ' Succeeded - ' + t('asyncSmartStepReleased') });
    await assert.rejects(resume(id));
    assert.deepEqual(events, ['report', 'report']);
  });

  it('restores staging before completing a proven destructive-only no-op', async () => {
    const result = await runSmartCheck(org, { check: true }, async plan => {
      await prepare(plan);
      plan.destructive = true;
    }, complete, job, async () => ({
      status: 1, stdout: JSON.stringify({ status: 1, name: 'NothingToDeploy', message: 'No local changes to deploy' }), stderr: '',
    }));
    assert.equal(result.deployId, null);
    assert.deepEqual(events, ['prepare', 'restore', 'success']);
  });

  it('keeps the configured tests when an expired validation falls back before foreground submission', async () => {
    const cwd = process.cwd();
    const lookup = GitProvider.getDeploymentCheckId;
    const start = AsyncJob.prototype.start;
    const quick = process.env.SFDX_HARDIS_QUICK_DEPLOY;
    const manifest = join(root, 'package.xml');
    writeFileSync(manifest, '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types>' +
      '<members>Demo</members><name>ApexClass</name></types><version>65.0</version></Package>');
    const stop = new Error('stop before submitting metadata');
    try {
      process.chdir(root);
      process.env.SFDX_HARDIS_QUICK_DEPLOY = 'true';
      GitProvider.getDeploymentCheckId = async () => id;
      Object.assign(report, { done: true, success: true, status: 'Succeeded', completedDate: '2000-01-01T00:00:00Z' });
      AsyncJob.prototype.start = async (options: any, prepare) => {
        await prepare();
        assert.equal(options.context.testlevel, context.testlevel);
        assert.equal(options.context.testClasses, context.testClasses);
        throw stop;
      };
      await assert.rejects(smartDeploy(manifest, false, context.testlevel, false, null, {
        smartTarget: { org }, targetUsername: 'target', testClasses: context.testClasses, replacementRules: false,
        conn: {
          getUsername: () => 'other',
          getAuthInfoFields: () => ({ orgId: '00D000000000002' }),
          metadata: { checkDeployStatus: async () => assert.fail('read from the wrong org') },
        },
      }), error => error === stop);
      assert.deepEqual(events, ['report']);
    } finally {
      AsyncJob.prototype.start = start;
      GitProvider.getDeploymentCheckId = lookup;
      process.chdir(cwd);
      if (quick === undefined) delete process.env.SFDX_HARDIS_QUICK_DEPLOY;
      else process.env.SFDX_HARDIS_QUICK_DEPLOY = quick;
    }
  });

  it('prepares real Smart metadata and Quick Deploy without invoking the blocking child or completing hooks', async () => {
    const cwd = process.cwd();
    const lookup = GitProvider.getDeploymentCheckId;
    const quick = process.env.SFDX_HARDIS_QUICK_DEPLOY;
    const manifest = join(root, 'package.xml');
    writeFileSync(manifest, '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types>' +
      '<members>Demo</members><name>ApexClass</name></types><version>65.0</version></Package>');
    try {
      process.chdir(root);
      process.env.SFDX_HARDIS_QUICK_DEPLOY = 'true';
      for (const validation of [null, '0Af000000000002AAA']) {
        GitProvider.getDeploymentCheckId = async () => validation;
        const plan: SmartPlan = {};
        try {
          const result = await smartDeploy(manifest, false, 'NoTestRun', false, null, {
            asyncPlan: plan, targetUsername: 'target', conn: {}, testClasses: '', replacementRules: false,
          });
          assert.equal(result.quickDeploy, !!validation);
          assert.equal(plan.context?.real, true);
          if (validation) {
            assert.equal(plan.quickValidation, validation);
            assert.equal(plan.args, undefined);
          } else {
            assert.ok(plan.args);
            assert.ok(plan.args.includes('--async'));
            assert.ok(!plan.args.includes('--dry-run'));
          }
        } finally {
          await plan.restore?.();
        }
      }
    } finally {
      process.chdir(cwd);
      GitProvider.getDeploymentCheckId = lookup;
      if (quick === undefined) delete process.env.SFDX_HARDIS_QUICK_DEPLOY;
      else process.env.SFDX_HARDIS_QUICK_DEPLOY = quick;
    }
  });

  it('submits real metadata once, restores sources, requires the exact ID and commits hooks only on completion', async () => {
    const real = async (plan: SmartPlan) => {
      await prepare(plan);
      plan.context = { ...context, real: true };
      plan.args = smartArgs('manifest', context.testlevel, { targetUsername: 'target', testClasses: 'A B' }, false);
    };
    const finish = async (result: any) => { events.push(result.success ? 'success' : 'failure'); };
    const invoke = (flags: any, sha = 'revision') => runSmartCheck(org, flags, real, finish, job,
      async (_exe, args) => {
        assert.ok(args.includes('--async') && !args.includes('--dry-run'));
        return submit();
      }, tracking(), 0, undefined, async () => sha);
    assert.equal((await invoke({ async: true })).deployId, id);
    assert.deepEqual(events, ['prepare', 'submit', 'restore']);
    await assert.rejects(invoke({ resume: true }));
    const flags = { resume: true, 'job-id': id };
    await assert.rejects(invoke(flags, 'other'));
    await assert.rejects(invoke({ ...flags, smartConfig: 'changed' }));
    await assert.rejects(invoke({ ...flags, 'job-id': 'other' }));
    report.checkOnly = false;
    assert.equal((await invoke(flags)).done, false);
    Object.assign(report, { done: true, status: 'Succeeded', success: true });
    assert.equal((await invoke(flags)).success, true);
    await assert.rejects(invoke(flags));
    assert.deepEqual(events, ['prepare', 'submit', 'restore', 'report', 'report', 'success']);
    assert.ok(!existsSync(marker()));
  });

  it('never falls back after a failed Quick Deploy or an uncertain submission', async () => {
    const target = { ...org, getConnection: () => ({ metadata: {
      ...org.getConnection().metadata,
      deployRecentValidation: async () => {
        events.push('quick');
        if (events.length > 3) throw Error();
        return id;
      },
    } }) };
    const invoke = (flags: any) => runSmartCheck(target, flags, async plan => {
      plan.context = { ...context, real: true };
      plan.quickValidation = '0Af000000000002AAA';
    }, async (result, saved) => {
      assert.equal(saved.quick, true);
      events.push(result.status);
    }, job, submit);
    assert.equal((await invoke({ async: true })).done, false);
    Object.assign(report, { checkOnly: false, done: true, status: 'Failed' });
    assert.equal((await invoke({ resume: true, 'job-id': id })).success, false);
    await assert.rejects(invoke({ async: true }));
    await assert.rejects(invoke({ async: true }));
    await assert.rejects(invoke({ resume: true, 'job-id': id }));
    assert.deepEqual(events, ['validation', 'quick', 'report', 'Failed', 'validation', 'quick']);
  });

  for (const failure of ['definitive', 'uncertain', 'release'] as const) {
    it('cleans a split plan only after release on completion failure - ' + failure, async () => {
      const manifest = join(root, 'next.xml');
      writeFileSync(manifest, 'next');
      const steps = smartSteps([manifest]);
      const dir = join(tmpdir(), 'hardis-smart-plan-' + steps.token);
      const error = new Error('completion failed');
      if (failure !== 'uncertain') definitiveCompletionFailure(error);
      const invoke = (flags: any) => runSmartCheck(org, flags, async plan => {
        plan.args = ['first'];
        plan.context = { ...context, real: true, steps };
      }, async () => {
        events.push('complete');
        throw error;
      }, job, submit, tracking(), 0, async () => () => assert.fail(), async () => 'revision');
      try {
        await invoke({ async: true });
        Object.assign(report, { done: true, status: 'Failed', checkOnly: false });
        if (failure === 'release') Object.assign(job, { release: async () => { throw new Error('release failed'); } });
        const flags = { resume: true, 'job-id': id };
        await assert.rejects(invoke(flags), reason => failure === 'definitive' ? reason === error :
          reason instanceof Error && (failure === 'release' ? reason.message === 'release failed' : reason.cause === error));
        assert.equal(existsSync(dir), failure !== 'definitive');
        assert.ok(existsSync(manifest));
        await assert.rejects(invoke(flags));
        assert.deepEqual(events, ['submit', 'report', 'complete']);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  for (const phase of ['stage', 'submit']) {
    it('owns the split transition through restoration when interrupted during ' + phase, async () => {
      const next = '0Af000000000002AAA';
      const manifest = join(root, 'next.xml');
      const source = join(root, 'source');
      writeFileSync(manifest, 'next');
      writeFileSync(source, 'original');
      const target = { ...org, getConnection: () => ({ metadata: {
        checkDeployStatus: async (requested: string) => ({ ...report, id: requested, checkOnly: false }),
      } }) };
      const controller = new AbortController();
      let launches = 0;
      let restorations = 0;
      let settled = false;
      let settledDuringPause = false;
      let settledBeforeRestore = false;
      const pause = async (at: string) => {
        if (phase !== at || controller.signal.aborted) return;
        controller.abort();
        // Drain the interrupt race before allowing the paused operation to finish.
        await new Promise<void>(resolve => setImmediate(resolve));
        settledDuringPause = settled;
      };
      const invoke = (flags: any) => runSmartCheck(target, flags, async plan => {
        plan.args = ['first'];
        plan.context = { ...context, real: true, steps: smartSteps([manifest]) };
      }, async () => { events.push('complete'); }, job, async (_exe, args) => {
        if (args[0] === 'first') return submit();
        launches++;
        await pause('submit');
        return { status: 0, stdout: JSON.stringify({ status: 0, result: { id: next } }), stderr: '' };
      }, tracking(), 0, async () => {
        writeFileSync(source, 'staged');
        await pause('stage');
        return async () => {
          await new Promise<void>(resolve => setImmediate(resolve));
          if (!restorations) settledBeforeRestore = settled;
          writeFileSync(source, 'original');
          restorations++;
        };
      }, async () => 'revision');
      const first = { resume: true, 'job-id': id };
      await invoke({ async: true });
      Object.assign(report, { done: true, success: true, status: 'Succeeded' });
      // The interrupt race may settle before the report finishes writing its receipt.
      // Observe the original promise without changing which branch wins the race.
      const reports: Promise<unknown>[] = [];
      const resume = job.resume.bind(job);
      job.resume = (requested, poll, ...rest) => resume(requested, (...args) => {
        const work = poll(...args);
        reports.push(work);
        return work;
      }, ...rest);
      const pending = commandSignal.run(controller.signal, () => invoke(first)).finally(() => { settled = true; });
      const [outcome] = await Promise.allSettled([pending]);
      const completed = await Promise.allSettled(reports);
      job.resume = resume;
      const failures = new Set<unknown>();
      for (const result of [...completed, outcome]) {
        if (result.status === 'rejected' &&
          !(controller.signal.aborted && result.reason === controller.signal.reason)) failures.add(result.reason);
      }
      if (failures.size > 1) throw new AggregateError([...failures], 'Split command and report failed');
      if (failures.size) throw failures.values().next().value;
      assert.equal(completed.length, 1);
      if (phase === 'submit' && completed[0].status === 'rejected') throw completed[0].reason;
      if (phase === 'submit' && outcome.status === 'rejected' && !settledBeforeRestore) throw outcome.reason;
      assert.equal(settledBeforeRestore, false, 'Command settled before split restoration');
      assert.equal(settledDuringPause, false, 'Command settled while split work was paused');
      if (phase === 'stage') {
        assert.equal(outcome.status, 'rejected');
        assert.equal(completed[0].status, 'rejected');
      } else {
        assert.equal(outcome.status, 'fulfilled');
        assert.equal(outcome.value.deployId, next);
      }
      assert.equal(controller.signal.aborted, true);
      assert.equal(restorations, 1);
      assert.equal(readFileSync(source, 'utf8'), 'original');
      assert.equal(launches, phase === 'stage' ? 0 : 1);
      if (!launches) assert.equal((await invoke(first)).deployId, next);
      await assert.rejects(invoke(first));
      assert.equal((await invoke({ resume: true, 'job-id': next })).success, true);
      assert.equal(launches, 1);
      assert.equal(readFileSync(source, 'utf8'), 'original');
      assert.deepEqual(events, ['submit', 'complete']);
    });
  }

  it('advances a split plan once in order and refuses a changed manifest or stale ID', async () => {
    const next = '0Af000000000002AAA';
    const manifest = join(root, 'next.xml');
    writeFileSync(manifest, 'next');
    const target = { ...org, getConnection: () => ({ metadata: {
      checkDeployStatus: async (requested: string) => ({ ...report, id: requested, checkOnly: false }),
    } }) };
    const invoke = (flags: any) => runSmartCheck(target, flags, async plan => {
      plan.args = ['first'];
      plan.context = { ...context, real: true, steps: smartSteps([manifest]) };
    }, async (result, saved) => {
      assert.equal(saved.previous?.[0].componentsDeployed, 3);
      events.push('complete ' + result.id);
    }, job, async (_exe, args) => {
      if (args[0] === 'first') return submit();
      assert.ok(args.includes(manifest) && !args.includes('--dry-run'));
      events.push('second');
      return { status: 0, stdout: JSON.stringify({ status: 0, result: { id: next } }), stderr: '' };
    }, tracking(), 0, async () => {
      events.push('stage');
      return () => events.push('restore');
    }, async () => 'revision');
    const first = { resume: true, 'job-id': id };
    await invoke({ async: true });
    assert.equal((await invoke(first)).done, false);
    Object.assign(report, { done: true, success: true, status: 'Succeeded', numberComponentsDeployed: 3 });
    writeFileSync(manifest, 'changed');
    await assert.rejects(invoke(first));
    writeFileSync(manifest, 'next');
    assert.equal((await invoke(first)).deployId, next);
    await assert.rejects(invoke(first));
    assert.deepEqual(events, ['submit', 'stage', 'second', 'restore']);
    assert.equal((await invoke({ resume: true, 'job-id': next })).success, true);
    assert.equal(events.at(-1), 'complete ' + next);
  });

  it('includes fully covered classes and applies the gate even at zero coverage', () => {
    const none = { numLocations: 2, numLocationsNotCovered: 2 };
    assert.equal(smartCoverage([none]), '0.00');
    assert.equal(smartCoverage([none, { numLocations: 6, numLocationsNotCovered: 0 }]), '75.00');
    assert.throws(() => smartCoverage([{ numLocations: 2, numLocationsNotCovered: 3 }]));
  });

  it('keeps the first action claim across repeated calls', async () => {
    await assert.doesNotReject(job.start({}, async claim => {
      claim!();
      claim!();
      events.push('effect');
    }, async () => { events.push('submit'); return id; }));
    assert.deepEqual(events, ['effect', 'submit']);
    await job.resume(id, async () => ({ id, done: true, success: true, status: 'Succeeded' }), async () => {});
  });

  it('honours interruption immediately before claiming actions', async () => {
    const controller = new AbortController();
    const operation = commandSignal.run(controller.signal, () => job.start({}, async claim => {
      controller.abort();
      claim!();
      events.push('effect');
    }, async () => { events.push('submit'); return id; }));
    const reason = await operation.then(() => undefined, error => error);
    assert.deepEqual(events, []);
    assert.equal(reason, controller.signal.reason);
    await start();
    assert.deepEqual(events, ['prepare', 'submit', 'restore']);
  });

  it('blocks replay after the claiming worker exits', async () => {
    const { spawnSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const worker = fileURLToPath(new URL('./asyncJobWorker.ts', import.meta.url));
    const child = spawnSync(process.execPath, ['--import', 'tsx/esm', worker, root, 'a', 'exit-pre'], {
      timeout: 30000, stdio: 'ignore', env: { ...process.env },
    });
    assert.equal(child.error, undefined);
    assert.equal(child.signal, null);
    assert.equal(child.status, 5);
    assert.equal(readFileSync(join(root, 'events'), 'utf8'), 'a prepare\na pre\n');
    const retry = new AsyncJob('a', 'test', value => value === 'job', root);
    await assert.rejects(retry.start({}, async () => { events.push('replay'); }, async () => 'job'), /reconcile/);
    assert.deepEqual(events, []);
    await assert.rejects(retry.resume('job', async () => assert.fail(), async () => assert.fail()), /reconcile/);
  });

  it('retains ownership when a claimed action throws', async () => {
    const failure = new Error('action interrupted');
    await assert.rejects(job.start({}, async claim => {
      claim!();
      events.push('effect');
      throw failure;
    }, async () => assert.fail()), /reconcile/);
    await assert.rejects(start(), /reconcile/);
    await assert.rejects(resume(id), /reconcile/);
    assert.deepEqual(events, ['effect']);
  });

  it('recognises a claimed empty plan as completed', async () => {
    const result = runSmartCheck(org, { async: true, check: true }, async plan => {
      plan.claimActions!();
      return { deployId: null };
    }, complete, job, submit);
    await assert.doesNotReject(result);
    assert.deepEqual(await result, { deployId: null, done: true, success: true });
    assert.deepEqual(events, []);
    await start();
    assert.deepEqual(events, ['prepare', 'submit', 'restore']);
  });

  async function effectsBeforeClaim(mode: 'command' | 'draft' | 'empty') {
    const { ActionsProvider } = await import('../../../src/common/actionsProvider/actionsProvider.js');
    const original = ActionsProvider.prototype.runWithWaitFor;
    const post = GitProvider.managePostPullRequestComment;
    const info = GitProvider.getPullRequestInfo;
    const guard = GitProvider.assertGitRepositoryNotRefused;
    const data = globalThis.pullRequestData;
    const cwd = process.cwd();
    try {
      process.chdir(root);
      const file = join(root, 'package.xml');
      if (mode === 'command') writeFileSync(file, '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types><members>Demo</members><name>ApexClass</name></types><version>65.0</version></Package>');
      if (mode === 'draft') {
        mkdirSync(join(root, 'scripts', 'actions'), { recursive: true });
        writeFileSync(join(root, 'scripts', 'actions', '.sfdx-hardis.draft.yml'), '');
      }
      GitProvider.assertGitRepositoryNotRefused = async () => {};
      GitProvider.getPullRequestInfo = async () => null;
      GitProvider.managePostPullRequestComment = async () => { events.push('comment'); throw new Error('mock comment'); };
      ActionsProvider.prototype.runWithWaitFor = async () => {
        events.push('command');
        return { statusCode: 'failed', output: 'mock action' };
      };
      const operation = runSmartCheck(org, { check: true }, plan => {
        const claim = plan.claimActions!;
        plan.claimActions = () => { claim(); events.push('claim'); throw new Error('stop before effect'); };
        return smartDeploy(file, true, 'NoTestRun', false, null, {
          extraCommands: mode === 'command' ? [{ preOrPost: 'commandsPreDeploy', id: 'guard', runOnlyOnceByOrg: false,
            label: 'guard', type: 'command', command: 'true', context: 'check-deployment-only' }] : [],
          asyncPlan: plan, targetUsername: 'target', conn: {}, testClasses: '', replacementRules: false,
        });
      }, complete, job, async () => assert.fail('unexpected submission'));
      const failure = await operation.then(() => undefined, error => error);
      return { effects: [...events], failure };
    } finally {
      ActionsProvider.prototype.runWithWaitFor = original;
      GitProvider.managePostPullRequestComment = post;
      GitProvider.getPullRequestInfo = info;
      GitProvider.assertGitRepositoryNotRefused = guard;
      globalThis.pullRequestData = data;
      process.chdir(cwd);
    }
  }

  it('claims before the first metadata command', async () => {
    const observed = await effectsBeforeClaim('command');
    assert.deepEqual(observed.effects, ['claim']);
    assert.match(observed.failure.message, /reconcile/);
  });

  it('claims before the draft comment', async () => {
    const observed = await effectsBeforeClaim('draft');
    assert.deepEqual(observed.effects, ['claim']);
    assert.match(observed.failure.message, /reconcile/);
  });

  it('claims before the empty deployment comment', async () => {
    const observed = await effectsBeforeClaim('empty');
    assert.deepEqual(observed.effects, ['claim']);
    assert.match(observed.failure.message, /reconcile/);
  });

  it('claims before propagating a confirmed checkbox', async () => {
    const { buildManualActionCheckboxMarker, upsertActionInState, syncManualActionCheckboxes } =
      await import('../../../src/common/utils/deploymentActionsStateUtils.js');
    const state = (globalThis as any)._deploymentActionsMultiPrState;
    const list = GitProvider.tryListPullRequestCommentsByMarker;
    const update = GitProvider.tryUpdatePullRequestCommentByRef;
    try {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState({ actionId: 'enable-feature', actionLabel: 'Enable', orgBranch: 'uat', when: 'pre-deploy',
        executionOrder: 0, status: 'success', jobId: '1', jobUrl: '', date: '2026-08-14', output: '' }, 483);
      const marker = buildManualActionCheckboxMarker('enable-feature', 'uat', 483, 'pre-deploy');
      GitProvider.tryListPullRequestCommentsByMarker = async () => [{ prNumber: 483, ref: 1, body: '- [ ] ' + marker + ' Enable' }];
      GitProvider.tryUpdatePullRequestCommentByRef = async () => { events.push('update'); };
      const stop = new Error('stop propagation');
      const outcome = await syncManualActionCheckboxes([483], () => { events.push('claim'); throw stop; })
        .then(() => undefined, error => error);
      assert.deepEqual(events, ['claim']);
      assert.equal(outcome, stop);
    } finally {
      GitProvider.tryListPullRequestCommentsByMarker = list;
      GitProvider.tryUpdatePullRequestCommentByRef = update;
      (globalThis as any)._deploymentActionsMultiPrState = state;
    }
  });
});
