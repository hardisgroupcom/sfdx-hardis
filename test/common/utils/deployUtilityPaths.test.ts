import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { resetDeploymentComponentsReport } from '../../../src/common/utils/deploymentComponentsReport.js';

describe('Deployment utility paths', () => {
  const id = '0Af000000000001AAA';
  const validation = '0Af000000000002AAA';
  let ineligible = false;
  class QuickDeployIneligible extends Error {}
  const action = 'force-app/quickActions/Demo__c.Run.quickAction-meta.xml';
  const org = { getUsername: () => 'target', getOrgId: () => '00D000000000001', getConnection: () => ({}) };
  const target = { org, agent: true, major: true };
  const report = {
    id,
    done: true,
    success: true,
    status: 'Succeeded',
    checkOnly: true,
    numberComponentsDeployed: 3,
    details: {},
  };
  let cli: any[],
    events: any[],
    tracked: any[],
    stages: any[],
    logs: any[],
    submissions: any[],
    restored: number,
    released: number;
  let failure: any, config: any, edits: any, warnings: any, result: any;
  let deploy: typeof import('../../../src/common/utils/deployUtils.js');
  let cleanup: () => void;
  const overrides = {
    'utils/orgUtils.js': { isProductionOrg: async () => false },
    'utils/asyncDeployPoll.js': {
      readDeployStatus: async () => ({
        ...report,
        id: validation,
        ...(ineligible ? { success: false, status: 'Failed' } : {}),
      }),
    },
    'utils/index.js': {
      isCI: true,
      uxLog: (level, ...args) => logs.push([level, ...args]),
      execCommand: async (command, context, options) => {
        cli.push({ command, options, action: readFileSync(action, 'utf8') });
        if (failure) throw failure;
        return result;
      },
      execSfdxJson: async (command) => {
        assert.match(command, /^sf org open /);
        return { result: { url: 'mock-status' } };
      },
    },
    'config/index.js': { getConfig: async () => config, getReportDirectory: async () => process.cwd() },
    'utils/asyncSmartDeploy.js': {
      directSmartCheckTarget: (conn) => (cli.length ? conn.boundOrg : undefined),
      QuickDeployIneligible,
      formatSmartCoverage: async () => {
        throw Error('formatter unavailable');
      },
      reserveSmartSources: async () =>
        Object.assign(() => released++, { staging: (value) => stages.push(value), blocked: () => Error('blocked') }),
      runSmartCheck: async (_org, flags, prepare, finish, _job, _exec, tracking) => {
        const plan: any = {};
        try {
          await prepare(plan);
          if (plan.quickValidation && ineligible) throw new QuickDeployIneligible('Failed');
          submissions.push({ flags, plan, tracking, action: readFileSync(action, 'utf8') });
          await finish({ ...report, checkOnly: flags.check });
        } finally {
          await plan.restore?.();
        }
      },
    },
    'utils/pluginEventUtils.js': { emitSalesforceRunEvent: async (_ctx, event) => events.push(event) },
    'utils/deployCancelUtils.js': { trackSimulation: async (...args) => tracked.push(args) },
    'engine/ruleEngine.js': {
      resolveReplacementRulesTargetBranch: async () => null,
      applyReplacementRules: async () => ({
        report: { results: edits, warnings },
        restore: () => {
          restored++;
          return edits.length;
        },
      }),
    },
    'engine/replacementReport.js': { buildReplacementRulesMarkdown: () => '' },
  };
  // Redirect only the isolated module's own imports. Other tests keep the normal module.
  let hooks: ReturnType<typeof registerHooks>;
  before(async () => {
    (globalThis as any).__deployPathFixtures = overrides;
    hooks = registerHooks({
      resolve(specifier, context, next) {
        if (context.parentURL?.includes('deployUtils.') && context.parentURL.includes('utilityPaths')) {
          const key = Object.keys(overrides).find((k) =>
            new URL(specifier, context.parentURL).pathname.endsWith('/' + k)
          );
          if (key) {
            const real = next(specifier, context).url;
            const source =
              'export * from ' +
              JSON.stringify(real) +
              '; export const {' +
              Object.keys(overrides[key]).join(',') +
              '}=globalThis.__deployPathFixtures[' +
              JSON.stringify(key) +
              '];';
            return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
          }
        }
        return next(specifier, context);
      },
    });
    const path = '../../../src/common/utils/deployUtils.js?utilityPaths';
    deploy = await import(path);
  });
  after(() => {
    hooks.deregister();
    delete (globalThis as any).__deployPathFixtures;
  });
  beforeEach(() => {
    const cwd = process.cwd(),
      env = process.env,
      data = globalThis.pullRequestData,
      previous = globalThis.pullRequestDeploymentId;
    const comment = GitProvider.managePostPullRequestComment;
    const lookup = GitProvider.getDeploymentCheckId;
    ineligible = false;
    GitProvider.getDeploymentCheckId = async () => validation;
    const root = mkdtempSync(join(tmpdir(), 'deploy-paths-'));
    cleanup = () => {
      process.chdir(cwd);
      process.env = env;
      globalThis.pullRequestData = data;
      globalThis.pullRequestDeploymentId = previous;
      GitProvider.managePostPullRequestComment = comment;
      GitProvider.getDeploymentCheckId = lookup;
      resetDeploymentComponentsReport();
      rmSync(root, { recursive: true, force: true });
    };
    process.chdir(root);
    process.env = {
      ...env,
      TMPDIR: root,
      TMP: root,
      TEMP: root,
      SFDX_HARDIS_DISPLAY_DEPLOYMENT_LINK: 'false',
      CI_COMMIT_REF_NAME: 'utility-paths',
      SFDX_HARDIS_QUICK_DEPLOY: 'false',
      CI_DEPLOY_QUICK_ACTIONS_DUMMY: 'false',
      COVERAGE_FORMATTER_JSON: 'false',
      SFDX_DEPLOY_WAIT_MINUTES: '17',
    };
    delete process.env.SFDX_DEPLOY_DEV_DEBUG;
    GitProvider.managePostPullRequestComment = async () => {};
    globalThis.pullRequestData = {};
    globalThis.pullRequestDeploymentId = undefined;
    mkdirSync('force-app/quickActions', { recursive: true });
    writeFileSync(action, 'original');
    writeFileSync(
      'package.xml',
      '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types><members>Demo</members><name>ApexClass</name></types><version>65.0</version></Package>'
    );
    writeFileSync('test-result-codecoverage.json', '[1]');
    cli = [];
    events = [];
    tracked = [];
    stages = [];
    logs = [];
    submissions = [];
    restored = released = 0;
    config = {};
    edits = [];
    warnings = [];
    failure = null;
    result = { status: 0, stdout: JSON.stringify({ status: 0, result: report }), stderr: '' };
  });
  afterEach(() => cleanup());
  it('prepares validation arguments without debug switches', async () => {
    await run({ smartTarget: target }, 'RunSpecifiedTests', true, false);
    const args = submissions[0].plan.args;
    assert.ok(Array.isArray(args));
    assert.ok(args.includes('DemoTest'));
    assert.ok(!args.includes('--verbose'));
  });
  function run(extra: any = {}, level = 'RunSpecifiedTests', check = true, debug = true) {
    return deploy.smartDeploy('package.xml', check, level, debug, null, {
      targetUsername: 'target',
      conn: {},
      testClasses: 'DemoTest',
      delta: true,
      replacementRules: false,
      ...extra,
    });
  }
  for (const foreground of [false, true]) {
    it(`restores real actions before the next package (foreground=${foreground})`, async () => {
      process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY = 'true';
      process.env.SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES = 'false';
      const xml = readFileSync('package.xml', 'utf8');
      writeFileSync('later.xml', xml.replace('Demo', 'Later'));
      writeFileSync('package.xml', xml.replace('</members>', '</members><members>Later</members>'));
      config.deploymentPlan = { packages: [{ label: 'later', packageXmlFile: 'later.xml', order: 1 }] };
      await run(foreground ? { smartTarget: target } : {}, 'NoTestRun', false);
      const calls = foreground ? submissions : cli;
      assert.equal(calls.length, 2);
      assert.match(calls[0].action, /NoQuickAction/);
      assert.equal(calls[1].action, 'original');
    });
  }

  it('keeps the serialized CLI envelope when stderr contains a second JSON object', async () => {
    result.stderr = JSON.stringify({ status: 1, message: 'secondary diagnostic' });
    const expected = { ...result };
    await run();
    const file = join('hardis-report', 'deploy-result-calculated-package-xml.json');
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), expected);
  });

  it('retains the deployment artifact when JSON arrives on stderr', async () => {
    result.stderr = result.stdout;
    result.stdout = 'deployment diagnostic'; const expected = { ...result };
    await run();
    const file = join('hardis-report', 'deploy-result-calculated-package-xml.json');
    assert.ok(existsSync(file));
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), expected);
  });
  it('keeps the CLI result artifact and reads org coverage alongside stderr warnings', async () => {
    result.stderr = 'Warning { name: package }\nOrg Wide Coverage 98%';
    const expected = { ...result };
    const response = await run();
    const file = join('hardis-report', 'deploy-result-calculated-package-xml.json');
    assert.ok(existsSync(file));
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), expected);
    assert.equal(response.deploymentMetrics.codeCoveragePercent, 98);
  });
  it('collects blocking validation metrics and coverage', async () => {
    const response = await run({ postDestructiveChanges: 'package.xml' });
    assert.equal(cli.length, 1);
    assert.match(cli[0].command, / --tests DemoTest /);
    assert.match(cli[0].command, / --post-destructive-changes "package.xml"/);
    assert.match(cli[0].command, / --wait 17 /);
    assert.equal(cli[0].options.retry, null);
    assert.equal(response.deploymentMetrics.componentsDeployed, 3);
    assert.equal(events[0].coverageExpected, true);
    assert.equal(restored, 0);
    assert.equal(existsSync('apex-coverage-results.json'), true);
    assert.deepEqual(JSON.parse(readFileSync('apex-coverage-results.json', 'utf8')), [1]);
  });
  for (const [level, skip, force, json, summary] of [
    ['NoTestRun', false, true, false, false],
    ['RunLocalTests', true, true, true, false],
    ['RunLocalTests', true, false, false, false],
    ['RunLocalTests', false, false, true, true],
  ] as const) {
    it(`selects coverage for ${level} skip=${skip} force=${force}`, async () => {
      config.skipCodeCoverage = skip;
      process.env.COVERAGE_FORMATTER_JSON = String(force);
      await run({}, level);
      const command = cli[0].command;
      assert.equal(command.includes(' --coverage-formatters json '), json);
      assert.equal(command.includes(' --coverage-formatters json-summary '), summary);
      assert.equal(command.includes(' --results-dir '), json || summary);
      assert.equal(command.includes(' --tests '), level !== 'NoTestRun');
      assert.equal(command.includes(' --post-destructive-changes '), false);
    });
  }
  it('preserves the foreground submission context and completes even without a coverage formatter', async () => {
    process.env.SFDX_DEPLOY_DEV_DEBUG = '1';
    const response = run({ smartTarget: target, replacementRules: { targetBranch: null } });
    await assert.doesNotReject(response, /blocked/);
    assert.equal(submissions.length, 1);
    const { flags, plan, tracking } = submissions[0];
    assert.equal(flags.wait, '17');
    assert.ok(tracking?.file);
    assert.ok(plan.args?.includes('--verbose'));
    assert.ok(plan.args.includes('--dev-debug'));
    assert.equal(plan.context?.testClasses, 'DemoTest');
    assert.equal(plan.context.delta, true);
    assert.equal(plan.context.stepOnly, false);
    assert.deepEqual(stages, [undefined, false]);
    assert.equal(restored, 1);
    assert.equal(released, 1);
    assert.equal((await response).deploymentMetrics.componentsDeployed, 3);
    assert.ok(logs.some(([level, , message]) => level === 'warning' && message.includes(id)));
  });
  it('does not track a real deployment as a validation', async () => {
    await run({ smartTarget: target }, 'NoTestRun', false);
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0].tracking, undefined);
  });
  for (const [name, changed, warning, staged] of [
    ['unchanged', false, 'other', false],
    ['changed', true, 'other', true],
    ['uncertain', false, 'file-error', true],
  ] as const) {
    it(`reserves and releases ${name} sources`, async () => {
      if (changed) edits = [{ file: 'Demo.cls', status: 'changed' }];
      warnings = [{ kind: warning }];
      const staging = deploy.stageSmartStep('package.xml', null, 'target', {});
      await assert.doesNotReject(staging, /blocked/);
      const restore = await staging;
      assert.deepEqual(stages, [undefined, staged]);
      assert.equal(released, 0);
      assert.equal(restored, 0);
      assert.doesNotThrow(restore, /blocked/);
      assert.equal(restored, 1);
      assert.equal(released, 1);
    });
  }
  it('restores both sets of changes after a blocking validation times out', async () => {
    process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY = 'true';
    failure = { stdout: JSON.stringify({ name: 'ClientTimeoutError', data: { id } }), stderr: '' };
    await assert.rejects(run({ replacementRules: { targetBranch: null } }), { name: 'DeploymentStillRunning' });
    assert.match(cli[0].action, /NoQuickAction/);
    assert.equal(readFileSync(action, 'utf8'), 'original');
    assert.equal(restored, 1);
    assert.ok(existsSync('apex-coverage-results.json'));
    assert.deepEqual(tracked, []);
  });
  it('accepts a no-change CLI error for a destructive-only deployment', async () => {
    failure = { stdout: 'No local changes to deploy', stderr: '' };
    const outcome = await run({ preDestructiveChanges: 'package.xml' }).catch((error: Error) => error);
    assert.equal(outcome instanceof Error ? outcome.message : 'completed', 'completed');
    const response = outcome as Exclude<typeof outcome, Error>;
    assert.equal(response.deploymentMetrics.success, true);
    assert.match(response.messages[0], /Successfully/);
    assert.ok(logs.some(([level, , message]) => level === 'warning' && message.includes('Nothing to Deploy')));
  });
  it('surfaces the failed result and message from a blocking command', async () => {
    process.env.SFDX_HARDIS_DISPLAY_DEPLOYMENT_LINK = 'true';
    result = { status: 1, stdout: '{}', stderr: '', errorMessage: 'Rejected' };
    const response = await run();
    assert.equal(response.deploymentMetrics.success, false);
    assert.match(response.messages[0], /Unable to deploy/);
    assert.ok(logs.some(([level, , message]) => level === 'warning' && message.includes('mock-status')));
    assert.ok(logs.some(([level, , message]) => level === 'error' && message.includes('Rejected')));
  });
  it('retains delta context and submits the validation exactly once', async () => {
    process.env.SFDX_HARDIS_QUICK_DEPLOY = 'true';
    const outcome = await run({ smartTarget: target }, 'RunLocalTests', false).catch((error: Error) => error);
    assert.equal(outcome instanceof Error ? outcome.message : 'completed', 'completed');
    const response = outcome as Exclude<typeof outcome, Error>;
    assert.equal(response.quickDeploy, true);
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0].plan.quickValidation, validation);
    assert.equal(submissions[0].plan.context.delta, true);
    assert.equal(cli.length, 0);
  });
  it('warns before falling back from an ineligible validation with tests intact', async () => {
    process.env.SFDX_HARDIS_QUICK_DEPLOY = 'true';
    ineligible = true;
    const response = await run({ smartTarget: target }, 'RunLocalTests', false);
    assert.equal(response.quickDeploy, false);
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0].plan.context.testlevel, 'RunLocalTests');
    assert.ok(logs.some(([level, , message]) => level === 'warning' && message.includes('Switching back')));
  });
  it('warns when coverage is explicitly nonblocking', async () => {
    result.testCoverageNotBlockingActivated = true;
    await run();
    assert.ok(
      logs.some(([level, , message]) => level === 'warning' && message.includes('testCoverageNotBlocking: true'))
    );
  });
  it('keeps a timeout distinct from a no-change result with destructive changes', async () => {
    failure = { stdout: JSON.stringify({ name: 'ClientTimeoutError', data: { id } }), stderr: '' };
    await assert.rejects(run({ preDestructiveChanges: 'package.xml' }), { name: 'DeploymentStillRunning' });
  });
  for (const [username, check, expected] of [
    ['target', true, true],
    ['other', true, false],
    ['target', false, false],
  ] as const) {
    it(`tracks only the matching validation after a late org binding (${username}, check=${check})`, async () => {
      failure = { stdout: JSON.stringify({ name: 'ClientTimeoutError', data: { id } }), stderr: '' };
      const conn = { boundOrg: { ...org, getUsername: () => username } };
      await assert.rejects(run({ conn }, 'RunLocalTests', check), { name: 'DeploymentStillRunning' });
      assert.deepEqual(
        tracked.map((call) => call.slice(1)),
        expected ? [[id, 'target', false, org.getOrgId()]] : []
      );
    });
  }
  it('blocks release when fewer changed files were restored than staged', async () => {
    edits = [{ file: 'Demo.cls', status: 'changed' }];
    const restore = await deploy.stageSmartStep('package.xml', null, 'target', {});
    edits = [];
    assert.throws(restore, /blocked/);
    assert.equal(released, 0);
  });
});
