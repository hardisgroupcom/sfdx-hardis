import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { finishSmartCheck, smartDeploy } from '../../../src/common/utils/deployUtils.js';
import { reserveSmartSources } from '../../../src/common/utils/asyncSmartDeploy.js';
import {
  getDeploymentComponentsReportState,
  resetDeploymentComponentsReport,
} from '../../../src/common/utils/deploymentComponentsReport.js';
import type { SmartPlan, SmartContext } from '../../../src/common/utils/asyncSmartDeploy.js';
import { getPullRequestData } from '../../../src/common/utils/gitUtils.js';
import { t } from '../../../src/common/utils/i18n.js';

describe('Smart dispatch and completion contracts', () => {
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

  it('preserves the destructive manifest, selected tests and delta context until validation completes', async () => {
    configure({ skipCodeCoverage: true });
    manifest('delete.xml', ['Obsolete']);
    const prepared = await prepare(true, { postDestructiveChanges: 'delete.xml' }).catch((error: Error) => error);
    assert.equal(prepared instanceof Error ? prepared.message : 'prepared', 'prepared');
    const result = prepared as Exclude<typeof prepared, Error>;
    assert.equal(plan.destructive, true);
    assert.equal(plan.context?.testClasses, 'First Second');
    assert.equal(plan.context?.delta, true);
    assert.equal(plan.context?.real, false);
    assert.deepEqual(plan.args?.slice(-6), [
      '--tests',
      'First',
      '--tests',
      'Second',
      '--post-destructive-changes',
      'delete.xml',
    ]);
    assert.deepEqual(events, []);
    assert.equal(typeof plan.restore, 'function');
    await plan.restore!();
    plan.restore = undefined;
    const release = await reserveSmartSources(process.cwd(), 0).catch(() => null);
    assert.ok(release, 'submitted validation must release the checkout');
    release();
    assert.equal(typeof plan.finish, 'function', 'a prepared validation keeps its completion');
    assert.match(await plan.finish!(report), /Successfully checked deployment of .*DELTA Deployment/);
    assert.deepEqual(events, [['comment', true]]);
    assert.equal(result.deploymentMetrics.deployId, id);
  });

  it('binds a real delta to the previous validation without staging another ZIP', async () => {
    assert.equal(await prepare(false).then(() => 'settled', (error: Error) => error.message), 'settled');
    assert.equal(plan.quickValidation, id);
    assert.equal(plan.context?.quick, true);
    assert.equal(plan.context?.delta, true);
    assert.equal(plan.args, undefined);
    assert.equal(plan.restore, undefined);
    assert.deepEqual(events, []);
  });

  for (const extra of [{ destructiveChangesAfterDeployment: true }, { extraCommands: [{ command: 'unused' }] }]) {
    it('rejects asynchronous ' + Object.keys(extra)[0] + ' before submission', async () => {
      await assert.rejects(prepare(false, extra), { message: t('asyncSmartUnsupported') });
      assert.deepEqual(plan, {});
    });
  }

  it('drops the empty main package without reusing a validation for the original split', async () => {
    manifest('split.xml', ['Demo', 'Other']);
    configure({ deploymentPlan: { packages: [{ packageXmlFile: 'split.xml', label: 'split', order: 1 }] } });
    const result = await prepare(false);
    assert.equal(result.deployXmlCount, 1);
    assert.equal(plan.quickValidation, undefined);
    assert.equal(plan.context?.steps, undefined);
    assert.ok(plan.args?.some((arg) => arg.endsWith('split.xml')));
  });

  for (const real of [true, false]) {
    it(
      'publishes cumulative ' + (real ? 'deployment' : 'validation') + ' metrics and waits only for real changes',
      async () => {
        configure({ deploymentWaitFor: [{ soql: 'SELECT Id FROM Account', until: 'no-rows' }] });
        const conn = {
          query: async () => {
            events.push('query');
            return { done: true, totalSize: 0, records: [] };
          },
        };
        const event = real ? 'sfdx-hardis:deployment-done' : 'sfdx-hardis:validation-done';
        const command = {
          config: {
            plugins: new Map([['listener', { hooks: { [event]: ['hook'] } }]]),
            runHook: async (name: string, payload: any) => {
              events.push([name, payload.data.status, payload.data.checkOnly]);
              return { successes: [], failures: [] };
            },
          },
        };
        const context: SmartContext = {
          real,
          testlevel: 'NoTestRun',
          testClasses: '',
          delta: true,
          label: 'last',
          started: Date.now(),
          preActions: [{ statusCode: 'failed', allowFailure: true }],
          previous: [
            {
              componentsDeployed: 2,
              componentsTotal: 2,
              componentsCreated: 2,
              componentsUpdated: 0,
              componentsUnchanged: 0,
              componentsDeleted: 0,
              componentsChangeTotal: 2,
              testsRun: 3,
              testsTotal: 3,
            },
          ],
        };
        const metrics = await finishSmartCheck(
          {
            ...report,
            checkOnly: !real,
            numberComponentsDeployed: 1,
            numberComponentsTotal: 1,
            numberTestsCompleted: 4,
            numberTestsTotal: 4,
            details: {
              componentSuccesses: [{ fullName: 'Demo', componentType: 'ApexClass', changed: true, success: true }],
            },
          },
          context,
          command,
          'target',
          conn
        );
        assert.deepEqual(events, [[event, 'success', !real], ...(real ? ['query'] : []), ['comment', !real]]);
        assert.deepEqual([metrics.deployId, metrics.deployStatus, metrics.success], [id, 'Succeeded', true]);
        assert.deepEqual(
          [metrics.componentsDeployed, metrics.componentsTotal, metrics.componentsCreated, metrics.componentsUpdated],
          [3, 3, 2, 1]
        );
        assert.deepEqual(
          [metrics.testsRun, metrics.testsTotal, metrics.testsFailed, metrics.componentsFailed],
          [7, 7, 0, 0]
        );
        const data = getPullRequestData();
        assert.equal(globalThis.pullRequestDeploymentId, id);
        assert.deepEqual(
          [...getDeploymentComponentsReportState().changes.values()].map((row) => row.name),
          ['Demo']
        );
        assert.equal(data.preDeployActions?.commands[0].result.statusCode, 'failed');
        assert.equal(data.deploymentMode, 'delta');
        assert.equal(data.checkTestLevel, real ? undefined : 'NoTestRun');
        assert.equal(data.testsNotRunReason, 'smart-tests');
        assert.match(data.codeCoverageMarkdownBody, /useSmartDeploymentTests/);
      }
    );
  }

  for (const item of [
    { retry: 2 },
    { waitBefore: 1 },
    { waitAfter: 1 },
    { dataPath: 'records' },
    { destructive: true },
  ]) {
    it('refuses a split plan with ' + Object.keys(item)[0] + ' before selecting a validation', async () => {
      manifest('split.xml', ['Demo']);
      const destructive = 'destructive' in item;
      configure({
        deploymentPlan: {
          packages: [{ packageXmlFile: 'split.xml', label: 'split', order: 1, ...(destructive ? {} : item) }],
        },
      });
      await assert.rejects(prepare(false, destructive ? { preDestructiveChanges: 'split.xml' } : {}), {
        message: t('asyncSmartUnsupported'),
      });
      assert.deepEqual(plan, {});
    });
  }

  it('rejects an unbound foreground target before starting a validation', async () => {
    const org: any = { getUsername: () => undefined };
    await assert.rejects(
      smartDeploy('package.xml', true, 'NoTestRun', false, null, { ...options, smartTarget: { org } }),
      { message: t('asyncJobMissing') }
    );
  });

  function resumeContext(): SmartContext {
    return { testlevel: 'RunLocalTests', testClasses: '', delta: false, label: 'resume', started: Date.now() };
  }

  for (const skipCodeCoverage of [true, false]) {
    it(
      'distinguishes skipped coverage from an empty Apex report with skipCodeCoverage=' + skipCodeCoverage,
      async () => {
        configure({ skipCodeCoverage });
        const organizationId = '00D000000000001AAA';
        // Without a checkOnly marker the formatter cannot safely query a cached job.
        await finishSmartCheck(
          { ...report, checkOnly: undefined },
          resumeContext(),
          {},
          'target',
          { userInfo: { organizationId } },
          true
        );
        assert.deepEqual(events, []);
        assert.equal(existsSync(join('hardis-report', organizationId.slice(0, 15), id)), !skipCodeCoverage);
        assert.equal(getPullRequestData().testsNotRunReason, skipCodeCoverage ? 'coverage-skipped' : 'no-apex');
        assert.match(getPullRequestData().codeCoverageMarkdownBody, skipCodeCoverage ? /skipped/ : /No code coverage/);
      }
    );
  }

  for (const missed of [1, 4]) {
    it('applies the coverage threshold to the resumed job with ' + missed + ' uncovered lines', async () => {
      configure({ skipCodeCoverage: true });
      const result = finishSmartCheck(
        {
          ...report,
          details: {
            runTestResult: {
              codeCoverage: [{ numLocations: 10, numLocationsNotCovered: missed }],
            },
          },
        },
        resumeContext(),
        {},
        'target',
        {}
      );
      if (missed === 1) assert.equal((await result).codeCoveragePercent, 90);
      else await assert.rejects(result, /60% should be greater than 75%/);
      assert.deepEqual(events, [['comment', true]]);
    });
  }
});
