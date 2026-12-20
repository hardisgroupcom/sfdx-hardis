import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { finishSmartCheck, smartDeploy, foregroundQuickDeploy } from '../../../src/common/utils/deployUtils.js';
import { resetDeploymentComponentsReport } from '../../../src/common/utils/deploymentComponentsReport.js';
import type { SmartPlan, SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';
import { createHash } from 'node:crypto';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { isCI } from '../../../src/common/utils/envUtils.js';
import { t } from '../../../src/common/utils/i18n.js';

describe('Smart deployment safeguards', () => {
  const id = '0Af000000000001AAA';
  const report = { id, done: true, status: 'Succeeded', success: true, checkOnly: true };
  const options = {
    targetUsername: 'target',
    conn: {},
    testClasses: 'First Second',
    delta: true,
    replacementRules: false as const,
  };
  let restore: () => void;
  let plan: SmartPlan;
  let events: unknown[];
  function manifest(file: string, members: string[]) {
    writeFileSync(
      file,
      '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types>' +
        members.map((name) => '<members>' + name + '</members>').join('') +
        '<name>ApexClass</name></types><version>65.0</version></Package>'
    );
  }
  function configure(config: object) {
    writeFileSync('config/.sfdx-hardis.yml', JSON.stringify(config));
  }
  beforeEach(() => {
    const cwd = process.cwd(),
      env = process.env,
      data = globalThis.pullRequestData;
    const priorId = globalThis.pullRequestDeploymentId;
    const comment = GitProvider.managePostPullRequestComment,
      lookup = GitProvider.getDeploymentCheckId;
    const root = mkdtempSync(join(tmpdir(), 'smart-contract-'));
    restore = () => {
      GitProvider.managePostPullRequestComment = comment;
      GitProvider.getDeploymentCheckId = lookup;
      globalThis.pullRequestData = data;
      globalThis.pullRequestDeploymentId = priorId;
      resetDeploymentComponentsReport();
      process.chdir(cwd);
      process.env = env;
      rmSync(root, { recursive: true, force: true });
    };
    process.chdir(root);
    process.env = {
      ...env,
      TMPDIR: root,
      TMP: root,
      TEMP: root,
      APEX_TESTS_MIN_COVERAGE_ORG_WIDE: '75',
      CI_COMMIT_REF_NAME: 'smart-contract',
      SFDX_HARDIS_QUICK_DEPLOY: 'true',
      SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES: 'false',
      SFDX_HARDIS_DISABLE_PLUGIN_EVENTS: 'false',
      CI_DEPLOY_QUICK_ACTIONS_DUMMY: 'false',
      COVERAGE_FORMATTER_JSON: 'false',
    };
    globalThis.pullRequestData = {};
    globalThis.pullRequestDeploymentId = undefined;
    resetDeploymentComponentsReport();
    events = [];
    plan = {};
    GitProvider.managePostPullRequestComment = async (check) => {
      events.push(['comment', check]);
    };
    GitProvider.getDeploymentCheckId = async () => id;
    mkdirSync('config');
    manifest('package.xml', ['Demo', 'Other']);
  });
  afterEach(async () => {
    try {
      await plan.restore?.();
    } finally {
      restore();
    }
  });

  function prepare(check: boolean, extra = {}) {
    return smartDeploy('package.xml', check, 'RunSpecifiedTests', false, null, {
      ...options,
      asyncPlan: plan,
      ...extra,
    });
  }

  let lines: string[];
  beforeEach(() => {
    const log = console.log,
      guard = GitProvider.assertGitRepositoryNotRefused,
      cleanup = restore;
    lines = [];
    console.log = (...args) => {
      lines.push(args.join(' '));
    };
    GitProvider.assertGitRepositoryNotRefused = async () => {
      events.push('repository');
    };
    restore = () => {
      console.log = log;
      GitProvider.assertGitRepositoryNotRefused = guard;
      cleanup();
    };
    configure({ skipCodeCoverage: true });
    delete process.env.SFDX_DEPLOY_DEV_DEBUG;
  });
  function marker() {
    const dir = 'hardis-smart-' + createHash('sha256').update(process.cwd()).digest('hex');
    return readdirSync(join(tmpdir(), dir))[0];
  }
  it('forgets prior actions, closes both timers and performs post-actions before commenting', async () => {
    globalThis.pullRequestData = { preDeployActions: { commands: [] } } as any;
    await prepare(true);
    assert.equal(plan.context?.preActions, undefined);
    assert.match(lines.join('\n'), /deploy calculated-package-xml/);
    assert.match(lines.join('\n'), /all deployments/);
    events = [];
    await plan.finish!(report);
    assert.deepEqual(events, ['repository', ['comment', true]]);
  });
  it('keeps a destructive-only manifest in a single submission', async () => {
    manifest('package.xml', []);
    manifest('delete.xml', ['Obsolete']);
    await prepare(true, { preDestructiveChanges: 'delete.xml' });
    assert.equal(plan.destructive, true);
  });
  it('does not resolve a direct target for a reserved plan', async () => {
    process.env.JENKINS_URL = 'https://example.invalid';
    const calls: string[] = [];
    await prepare(true, {
      conn: {
        getUsername() {
          calls.push('resolve');
        },
      },
    });
    assert.deepEqual(calls, []);
  });
  it('leaves a clean reservation after evaluating empty replacement rules', async () => {
    await prepare(true, { replacementRules: { targetBranch: null } });
    assert.match(marker(), /\.clean$/);
    const release = plan.restore!;
    plan.restore = undefined;
    await assert.doesNotReject(async () => {
      await release();
    });
  });
  it('marks dummy actions dirty and consumes the backup on restoration', async () => {
    process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY = 'true';
    mkdirSync('force-app/main/default/quickActions', { recursive: true });
    const file = 'force-app/main/default/quickActions/Thing__c.Edit.quickAction-meta.xml';
    writeFileSync(file, 'original');
    const log = console.log;
    let beforeWrite: string | undefined;
    console.log = (...args) => {
      log(...args);
      if (args.join(' ').includes(t('replacingQuickactionsContentWithDummyContentThat'))) beforeWrite = marker();
    };
    await prepare(true);
    assert.match(beforeWrite ?? '', /\.staging$/);
    assert.match(marker(), /\.staging$/);
    assert.ok(lines.some((line) => line.includes(t('replacingQuickactionsContentWithDummyContentThat'))));
    assert.match(readFileSync(file, 'utf8'), /NoQuickAction/);
    const release = plan.restore!;
    await release();
    plan.restore = undefined;
    assert.equal(readFileSync(file, 'utf8'), 'original');
    writeFileSync(file, 'next');
    await release();
    assert.equal(readFileSync(file, 'utf8'), 'next');
  });
  const context: SmartContext = {
    testlevel: 'RunLocalTests',
    testClasses: '',
    label: 'resume',
    delta: true,
    started: Date.now() - 12000,
  };
  it('retains elapsed time and reports zero prior changes without claiming detail', async () => {
    const prior = {
      componentsDeployed: 0,
      componentsTotal: 0,
      componentsCreated: 0,
      componentsUpdated: 0,
      componentsDeleted: 0,
      componentsUnchanged: 0,
      componentsChangeTotal: 0,
      testsRun: 0,
      testsTotal: 0,
    };
    const now = Date.now;
    const started = now();
    GitProvider.managePostPullRequestComment = async (check) => {
      events.push(['comment', check]);
      Date.now = () => started + 12000;
    };
    const metrics = await finishSmartCheck(
      report,
      { ...context, started, previous: [prior] },
      {},
      'target',
      {}
    ).finally(() => {
      Date.now = now;
    });
    assert.equal(metrics.componentsChangeDetail, false);
    assert.ok(metrics.durationSeconds >= 12);
    assert.deepEqual(events, ['repository', ['comment', true]]);
    assert.ok(lines.some((line) => line.includes(t('deployResultSummaryMode', { mode: 'DELTA' }))));
    assert.ok(
      lines.some((line) => line.includes('Successfully checked deployment') && !line.includes('using Quick Deploy'))
    );
    assert.ok(!lines.some((line) => line.includes('passing by design')));
    assert.equal(existsSync(join('hardis-report', id)), false);
  });
  it('does not publish another job’s coverage to plugins or replace its artifact', async () => {
    mkdirSync('hardis-report/coverage', { recursive: true });
    writeFileSync('hardis-report/coverage/coverage.json', '{}');
    const shared = 'hardis-report/apex-coverage-results.json';
    writeFileSync(shared, 'prior');
    const event = 'sfdx-hardis:validation-done';
    const command = {
      config: {
        plugins: new Map([['listener', { hooks: { [event]: ['hook'] } }]]),
        runHook: async (_name: string, payload: any) => {
          events.push(payload.data.coverageFile);
          return { successes: [], failures: [] };
        },
      },
    };
    await finishSmartCheck(report, context, command, 'target', {});
    assert.equal(readFileSync(shared, 'utf8'), 'prior');
    assert.equal(events[0], null);
  });
  for (const [status, warnings] of [
    ['Failed', []],
    ['Canceled', [{ message: 'coverage' }]],
    ['Failed', [{ message: 'coverage' }]],
  ] as const) {
    it('applies nonblocking coverage only to Failed with warnings: ' + status + ' ' + warnings.length, async () => {
      configure({ skipCodeCoverage: true, testCoverageNotBlocking: true });
      const result = finishSmartCheck(
        {
          ...report,
          status,
          success: false,
          details: { componentFailures: [], runTestResult: { codeCoverageWarnings: warnings } },
        },
        context,
        {},
        'target',
        {}
      );
      if (status === 'Failed' && warnings.length) {
        await result;
        assert.ok(lines.some((line) => line.includes('passing by design')));
      } else await assert.rejects(result, /Deployment failure/);
    });
  }
  it('retains earlier failure across a successful step', async () => {
    const { deploymentMetrics } = await prepare(true);
    deploymentMetrics.success = false;
    await plan.finish!(report);
    assert.equal(deploymentMetrics.success, false);
  });
  it('keeps a completed no-test check out of the formatter', async () => {
    configure({ skipCodeCoverage: false });
    await finishSmartCheck(report, { ...context, testlevel: 'NoTestRun' }, {}, 'target', {});
    assert.equal(existsSync(join('hardis-report', id)), false);
  });
  it('removes CLI exit handlers after a blocking coverage error', async () => {
    const listener = Object.assign(() => {}, { toString: () => 'function onExit () {}' });
    GitProvider.managePostPullRequestComment = async () => {
      process.on('exit', listener);
    };
    try {
      await assert.rejects(
        finishSmartCheck(
          {
            ...report,
            details: { runTestResult: { codeCoverage: [{ numLocations: 10, numLocationsNotCovered: 4 }] } },
          },
          context,
          {},
          'target',
          {}
        ),
        /60% should be greater than 75%/
      );
      assert.equal(process.listeners('exit').includes(listener), false);
    } finally {
      process.removeListener('exit', listener);
    }
  });
  it('honors a zero minute Quick Deploy polling budget', async () => {
    process.env.SFDX_DEPLOY_WAIT_MINUTES = '0';
    const deployment = '0Af000000000002AAA';
    const reads: string[] = [];
    const metadata = {
      checkDeployStatus: async (requested: string) => {
        reads.push(requested);
        return {
          ...report,
          id: requested,
          checkOnly: requested === id,
          completedDate: new Date().toISOString(),
          details: { componentFailures: [], componentSuccesses: [] },
          numberComponentErrors: 0,
          numberTestErrors: 0,
        };
      },
      deployRecentValidation: async () => deployment,
    };
    const org: any = {
      getUsername: () => 'target',
      getOrgId: () => '00D000000000001',
      getConnection: () => ({ metadata }),
    };
    await assert.rejects(
      foregroundQuickDeploy(
        org,
        id,
        { ...context, real: true },
        new AsyncJob(org.getOrgId(), 'smart', (value) => value === deployment, process.cwd())
      )
    );
    assert.deepEqual(reads, [id]);
  });
  for (const jenkins of [true, false]) {
    it('selects direct validation only in CI or Jenkins with Jenkins=' + jenkins, async () => {
      delete process.env.JENKINS_HOME;
      delete process.env.JENKINS_URL;
      if (jenkins) process.env.JENKINS_URL = 'https://example.invalid';
      let calls = 0;
      const conn = {
        getUsername() {
          calls++;
          return undefined;
        },
      };
      const opts = { ...options, conn };
      GitProvider.assertGitRepositoryNotRefused = async () => {
        Object.defineProperty(opts, 'replacementRules', {
          get() {
            throw Error('stop before staging');
          },
        });
      };
      await assert.rejects(smartDeploy('package.xml', true, 'NoTestRun', false, {}, opts), /stop before staging/);
      assert.equal(calls, Number(isCI || jenkins));
    });
  }
  for (const debug of [true, false]) {
    it('keeps a foreground target during validation with debug=' + debug, async () => {
      if (debug) process.env.SFDX_DEPLOY_DEV_DEBUG = 'true';
      const org: any = { getUsername: () => undefined };
      const opts = { ...options, smartTarget: { org } };
      GitProvider.assertGitRepositoryNotRefused = async () => {
        Object.defineProperty(opts, 'replacementRules', {
          get() {
            throw Error('unexpected staging');
          },
        });
      };
      await assert.rejects(smartDeploy('package.xml', true, 'NoTestRun', false, null, opts), {
        message: t('asyncJobMissing'),
      });
    });
  }
  it('does not select a direct target for a debug deployment', async () => {
    process.env.SFDX_DEPLOY_DEV_DEBUG = 'true';
    const opts = { ...options };
    GitProvider.assertGitRepositoryNotRefused = async () => {
      Object.defineProperties(opts, {
        smartTarget: {
          get() {
            throw Error('unexpected direct target');
          },
        },
        replacementRules: {
          get() {
            throw Error('blocking deployment');
          },
        },
      });
    };
    await assert.rejects(smartDeploy('package.xml', false, 'NoTestRun', false, {}, opts), /blocking deployment/);
  });
  it('checks report identity before formatting and tolerates an unreadable check marker', async () => {
    configure({ skipCodeCoverage: false });
    // A non-enumerable marker keeps JSON serialization independent of the formatter.
    const unreadable = Object.defineProperty({ ...report, checkOnly: undefined }, 'checkOnly', {
      enumerable: false,
      get() {
        throw Error('missing check marker');
      },
    });
    const metrics = await finishSmartCheck(unreadable, context, {}, 'target', {});
    assert.equal(metrics.success, true);
    assert.ok(lines.some((line) => line.includes(t('errorWhileGeneratingApexCoverageOutputFile', { message: id }))));
  });
});
