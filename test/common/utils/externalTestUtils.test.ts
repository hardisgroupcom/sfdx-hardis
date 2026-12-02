/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import * as os from 'os';
import * as path from 'path';
import fs from '../../../src/common/utils/fsUtils.js';
import { clearListMajorOrgsCache } from '../../../src/common/utils/orgConfigUtils.js';
import { allExternalTestProviders, checkExternalTestProviderConnections, resetExternalTestProviders } from '../../../src/common/externalTestProvider/index.js';
import { ExternalTestProviderRoot } from '../../../src/common/externalTestProvider/externalTestProviderRoot.js';
import type { ExternalTestGate, ExternalTestScope, ExternalTestStartResult, ExternalTestResult } from '../../../src/common/externalTestProvider/utils/externalTestTypes.js';
import { buildBranchStatusExternalTestContexts, buildPullRequestExternalTestContext, evaluateExternalTestGates, loadExternalTestGates, ExternalTestContext } from '../../../src/common/utils/externalTestUtils.js';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { restoreProcessEnv } from './envTestHelper.js';
import { checkProviderConnections } from '../../../src/common/utils/connectionCheckUtils.js';
import { setFetchForTests } from '../../../src/common/utils/httpUtils.js';
import { checkExternalTestsOfBranch, runExternalTestOfBranch } from '../../../src/common/utils/externalTestCommandUtils.js';
import { spawnSync } from 'child_process';

/** Results per gate id, scopes received, and whether it needs an org: set by each test. */
const fake = {
  results: {} as Record<string, ExternalTestResult[]>,
  scopes: [] as Array<{ action: string; scope: ExternalTestScope }>,
  unreachable: false,
  probes: 0,
};

class FakeExternalTestProvider extends ExternalTestProviderRoot {
  public constructor() {
    super();
    this.isActive = true;
  }
  public getLabel(): string {
    return 'Fake';
  }
  public supportsRun(): boolean {
    return true;
  }
  public needsOrg(gate: ExternalTestGate): boolean {
    return gate.parameters?.needsOrg !== false;
  }
  public canCheck(gate: ExternalTestGate): boolean {
    return gate.parameters?.checkable !== false;
  }
  public async checkPrerequisites(): Promise<void> {
    fake.probes++;
    if (fake.unreachable) {
      throw new Error('set FAKE_TOKEN');
    }
  }
  public async check(scope: ExternalTestScope): Promise<ExternalTestResult[]> {
    fake.scopes.push({ action: 'check', scope });
    return fake.results[scope.gate.id] || [];
  }
  public async startRun(scope: ExternalTestScope): Promise<ExternalTestStartResult> {
    fake.scopes.push({ action: 'start', scope });
    return { runs: [{ id: `run-${scope.gate.id}`, url: `https://tests.example/${scope.gate.id}` }] };
  }
  public async waitForRuns(scope: ExternalTestScope): Promise<ExternalTestResult[]> {
    fake.scopes.push({ action: 'wait', scope });
    return fake.results[scope.gate.id] || [];
  }
}

const PASSED: ExternalTestResult[] = [{ name: 'Login', status: 'passed', ticket: 'PROJ-1' }];
const FAILED: ExternalTestResult[] = [{ name: 'Login', status: 'failed', ticket: 'PROJ-1' }];

function pullRequest(overrides: Record<string, any> = {}): any {
  return { idNumber: 12, idStr: '12', sourceBranch: 'integration', targetBranch: 'uat', title: 'Promote', description: '', customBehaviors: {}, ...overrides };
}

function context(overrides: Partial<ExternalTestContext> = {}): ExternalTestContext {
  const pr = overrides.pullRequest === undefined ? pullRequest() : overrides.pullRequest;
  return {
    when: 'pre-deploy',
    checkOnly: true,
    pullRequest: pr,
    targetBranch: pr?.targetBranch || 'uat',
    sourceBranch: pr?.sourceBranch || null,
    pullRequests: pr ? [pr] : [],
    getTickets: async () => ['PROJ-1', 'PROJ-2'],
    ...overrides,
  };
}

function gate(overrides: Partial<ExternalTestGate> = {}): ExternalTestGate {
  return { id: 'e2e', provider: 'fake', when: 'pre-deploy', ...overrides };
}

describe('External tests', () => {
  const originalCwd = process.cwd();
  const envSnapshot = { ...process.env };
  let tmpDir = '';

  before(() => {
    allExternalTestProviders.push({ key: 'fake', label: 'Fake', capabilities: ['tests'], build: () => new FakeExternalTestProvider() });
  });

  after(() => {
    const index = allExternalTestProviders.findIndex((descriptor) => descriptor.key === 'fake');
    allExternalTestProviders.splice(index, 1);
  });

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'test-runs-'));
    await fs.ensureDir(path.join(tmpDir, 'config', 'branches'));
    await fs.ensureDir(path.join(tmpDir, 'scripts', 'actions'));
    await fs.writeFile(
      path.join(tmpDir, 'config', '.sfdx-hardis.yml'),
      ['projectName: helios', 'externalTestUsername: project.user@acme.com', 'externalTestProviders:', '  - provider: fake', 'externalTestsPreDeploy:', '  - id: project-gate', '    provider: fake', 'externalTestsPostDeploy:', '  - id: regression', '    provider: fake', '    scope: suites', '    suites: [regression]', ''].join('\n')
    );
    await fs.writeFile(
      path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.integration.yml'),
      ['mergeTargets:', '  - uat', 'targetUsername: ci@acme.com.int', 'instanceUrl: https://acme--int.sandbox.my.salesforce.com', 'externalTestEnvironment: int_env', ''].join('\n')
    );
    await fs.writeFile(
      path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.uat.yml'),
      ['targetUsername: ci@acme.com.uat', 'externalTestsPreDeploy:', '  - id: branch-gate', '    provider: fake', ''].join('\n')
    );
    await fs.writeFile(path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.main.yml'), 'targetUsername: ci@acme.com\n');
    await fs.writeFile(
      path.join(tmpDir, 'scripts', 'actions', '.sfdx-hardis.12.yml'),
      ['externalTestUsername: pr.user@acme.com', 'externalTestsPreDeploy:', '  - id: pr-gate', '    provider: fake', ''].join('\n')
    );
    // The full mocha run resets the working directory between tests: set it in each one
    process.chdir(tmpDir);
    clearListMajorOrgsCache();
    resetExternalTestProviders();
    fake.results = {};
    fake.scopes = [];
    fake.unreachable = false;
    fake.probes = 0;
    for (const key of Object.keys(process.env).filter((name) => name.startsWith('SKIP_EXTERNAL_TESTS'))) {
      delete process.env[key];
    }
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    restoreProcessEnv(envSnapshot);
    clearListMajorOrgsCache();
    resetExternalTestProviders();
    await fs.remove(tmpDir);
  });

  it('adds up the gates of the project, the target branch and the Pull Request, in this order', async () => {
    const gates = await loadExternalTestGates(context());
    expect(gates.map((candidate) => `${candidate.id}:${candidate.origin}`)).to.deep.equal(['project-gate:project', 'branch-gate:branch', 'pr-gate:pull-request']);
    // The externalTestUsername of a Pull Request config only applies to the gates of that Pull Request
    expect(gates[2].externalTestUsername).to.equal('pr.user@acme.com');
    expect(gates[0].externalTestUsername).to.be.undefined;
    expect(gates[2].pullRequest?.idNumber).to.equal(12);
  });

  it('checks on the org of the source branch, with its test environment and the right test user', async () => {
    fake.results['project-gate'] = PASSED;
    const [result] = await evaluateExternalTestGates([gate({ id: 'project-gate' })], context());
    expect(result.status).to.equal('passed');
    expect(result.blocking).to.be.false;
    const { scope } = fake.scopes[0];
    expect(scope.environment).to.deep.equal({
      branch: 'integration',
      name: 'int_env',
      orgUrl: 'https://acme--int.sandbox.my.salesforce.com',
      username: 'project.user@acme.com',
    });
    expect(scope.tickets).to.deep.equal(['PROJ-1', 'PROJ-2']);
  });

  it('blocks a validation, but not with allowFailure, on a draft, or in a deployment job', async () => {
    fake.results.e2e = FAILED;
    expect((await evaluateExternalTestGates([gate()], context()))[0]).to.include({ status: 'failed', blocking: true });
    expect((await evaluateExternalTestGates([gate({ allowFailure: true })], context()))[0].blocking).to.be.false;
    expect((await evaluateExternalTestGates([gate()], context({ pullRequest: pullRequest({ isDraft: true }) })))[0].blocking).to.be.false;
    expect((await evaluateExternalTestGates([gate()], context({ checkOnly: false })))[0]).to.include({ status: 'failed', blocking: false });
  });

  it('blocks on a test that never ran on the environment', async () => {
    fake.results.e2e = [{ name: 'Login', status: 'missing', ticket: 'PROJ-1' }];
    expect((await evaluateExternalTestGates([gate()], context()))[0]).to.include({ status: 'missing', blocking: true });
  });

  it('reports a ticket without tests, and fails on it only with requireTestsPerTicket', async () => {
    fake.results.e2e = PASSED;
    const [reported] = await evaluateExternalTestGates([gate()], context());
    expect(reported.status).to.equal('passed');
    expect(reported.ticketsWithoutTests).to.deep.equal(['PROJ-2']);
    const [required] = await evaluateExternalTestGates([gate({ requireTestsPerTicket: true })], context());
    expect(required).to.include({ status: 'missing', blocking: true });
  });

  it('runs the tests and waits for them in mode run', async () => {
    fake.results.e2e = PASSED;
    const [result] = await evaluateExternalTestGates([gate({ mode: 'run' })], context());
    expect(fake.scopes.map((entry) => entry.action)).to.deep.equal(['start', 'wait']);
    expect(result.status).to.equal('passed');
    expect(result.runs).to.deep.equal([{ id: 'run-e2e', url: 'https://tests.example/e2e' }]);
  });

  it('does not pass a run gate whose started runs return no result', async () => {
    const [result] = await evaluateExternalTestGates([gate({ mode: 'run' })], context());
    expect(result).to.include({ status: 'missing', blocking: true });
  });

  it('lets SKIP_EXTERNAL_TESTS skip an invalid gate', async () => {
    const all = context({ pullRequest: pullRequest({ customBehaviors: { skipExternalTests: true } }) });
    const [result] = await evaluateExternalTestGates([gate({ id: 'x', provider: 'nope' })], all);
    expect(result).to.include({ status: 'skipped', skippedCode: 'skip-keyword', blocking: false });
  });

  it('skips check gates, and run gates needing an org, on a feature branch Pull Request', async () => {
    fake.results['source-run'] = PASSED;
    const feature = context({ pullRequest: pullRequest({ sourceBranch: 'feature/login', targetBranch: 'integration' }) });
    const results = await evaluateExternalTestGates(
      [gate({ id: 'check' }), gate({ id: 'org-run', mode: 'run' }), gate({ id: 'source-run', mode: 'run', parameters: { needsOrg: false } })],
      feature
    );
    expect(results.map((result) => `${result.id}:${result.status}:${result.skippedCode || ''}`)).to.deep.equal([
      'check:skipped:feature-branch',
      'org-run:skipped:feature-branch',
      'source-run:passed:',
    ]);
  });

  it('skips gates with SKIP_EXTERNAL_TESTS variables and Pull Request keywords', async () => {
    process.env.SKIP_EXTERNAL_TESTS_uat = 'a,b';
    const results = await evaluateExternalTestGates([gate({ id: 'a' }), gate({ id: 'c' })], context());
    expect(results.map((result) => result.skippedCode || result.status)).to.deep.equal(['skip-env-var', 'passed']);

    const byKeyword = context({ pullRequest: pullRequest({ customBehaviors: { skipExternalTestIds: ['c'] } }) });
    expect((await evaluateExternalTestGates([gate({ id: 'c' })], byKeyword))[0].skippedCode).to.equal('skip-keyword');
    const all = context({ pullRequest: pullRequest({ customBehaviors: { skipExternalTests: true } }) });
    expect((await evaluateExternalTestGates([gate({ id: 'd' })], all))[0].skippedCode).to.equal('skip-keyword');
  });

  it('does not apply to a deployment to a developer org, unless the gate names dev-sandboxes', async () => {
    fake.results.dev = PASSED;
    const devOrg = context({ pullRequest: null, targetBranch: 'feature/login', sourceBranch: null });
    const results = await evaluateExternalTestGates(
      [gate({ id: 'plain', parameters: { needsOrg: false }, mode: 'run' }), gate({ id: 'dev', parameters: { needsOrg: false }, mode: 'run', includeTargetBranches: ['dev-sandboxes'] })],
      devOrg
    );
    expect(results.map((result) => result.skippedCode || result.status)).to.deep.equal(['branch-not-targeted', 'passed']);
  });

  it('follows the branch filters of the gate', async () => {
    const [result] = await evaluateExternalTestGates([gate({ includeTargetBranches: ['main'] })], context());
    expect(result.skippedCode).to.equal('branch-not-targeted');
  });

  it('stops the next gates after a failed gate with stopImmediatelyIfFailure', async () => {
    fake.results.first = FAILED;
    const results = await evaluateExternalTestGates([gate({ id: 'first', stopImmediatelyIfFailure: true }), gate({ id: 'second' })], context());
    expect(results[1]).to.include({ status: 'skipped', skippedCode: 'stopped-by-failure' });
    expect(fake.scopes).to.have.lengthOf(1);
  });

  it('refuses a gate whose id is already used, an unknown provider, and a run on a provider that cannot start tests', async () => {
    const results = await evaluateExternalTestGates([gate({ id: 'same' }), gate({ id: 'same' }), gate({ id: 'x', provider: 'nope' })], context());
    expect(results.map((result) => result.status)).to.deep.equal(['passed', 'error', 'error']);
    expect(results[1].message).to.contain('same');
    expect(results[1].blocking).to.be.true;
    const [xrayRun] = await evaluateExternalTestGates([gate({ id: 'y', provider: 'xray', mode: 'run' })], context());
    expect(xrayRun.status).to.equal('error');
  });

  it('starts post-deployment runs on the target org without waiting, and never blocks', async () => {
    fake.results.regression = FAILED;
    const post = context({ when: 'post-deploy', checkOnly: false });
    const [result] = await evaluateExternalTestGates([gate({ id: 'regression', when: 'post-deploy', scope: 'suites', suites: ['regression'] })], post);
    // No externalTestEnvironment for uat: <projectName>_<branch>, so projects can share one account of the tool
    expect(result).to.include({ status: 'triggered', blocking: false, mode: 'trigger', environment: 'helios_uat', branch: 'uat' });
    expect(fake.scopes.map((entry) => entry.action)).to.deep.equal(['start']);
    expect(fake.scopes[0].scope.suites).to.deep.equal(['regression']);
  });

  it('only reads results in read only mode, whatever the mode of the gate', async () => {
    fake.results.e2e = PASSED;
    const [result] = await evaluateExternalTestGates([gate({ mode: 'run' })], context(), { readOnly: true });
    expect(result.mode).to.equal('check');
    expect(fake.scopes.map((entry) => entry.action)).to.deep.equal(['check']);
  });

  it('reads the tickets of a promotion Pull Request from the commits it carries', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'config', '.sfdx-hardis.yml'),
      ['genericTicketingProviderRegex: "(HEL-[0-9]+)"', 'genericTicketingProviderUrlBuilder: "https://tickets.example/{REF}"', ''].join('\n')
    );
    const originalGetInstance = GitProvider.getInstance;
    GitProvider.getInstance = (async () => ({
      listPullRequestCommits: async () => [
        { sha: 'a', message: 'HEL-1 Quote discount (#1)', parentShas: [] },
        { sha: 'b', message: 'HEL-2 Quote banner (#2)', parentShas: [] },
      ],
    })) as any;
    try {
      const promotion = await buildPullRequestExternalTestContext(pullRequest({ title: 'Promote integration to uat', description: '' }), 'pre-deploy');
      expect(await promotion.getTickets()).to.deep.equal(['HEL-1', 'HEL-2']);
    } finally {
      GitProvider.getInstance = originalGetInstance;
    }
  });

  it('skips, in read only mode, a gate whose results only come from running its tests', async () => {
    const [result] = await evaluateExternalTestGates([gate({ mode: 'run', parameters: { checkable: false } })], context(), { readOnly: true });
    expect(result).to.include({ status: 'skipped', skippedCode: 'not-checkable', blocking: false });
    // The environment it would use, as an evaluated gate names it (externalTestEnvironment of the source branch)
    expect(result.environment).to.equal('int_env');
    expect(fake.scopes).to.have.lengthOf(0);
  });

  it('reads the status of a branch as the source of its next steps, and the target of its own post-deployment gates', async () => {
    const contexts = await buildBranchStatusExternalTestContexts('integration');
    expect(contexts.map((entry) => `${entry.when}:${entry.sourceBranch}->${entry.targetBranch}`)).to.deep.equal([
      'pre-deploy:integration->uat',
      'post-deploy:integration->integration',
    ]);
  });

  it('refuses a gate whose test tool the project does not declare', async () => {
    const [result] = await evaluateExternalTestGates([gate({ id: 'tz', provider: 'testzeus' })], context());
    expect(result).to.include({ status: 'error', errorCode: 'provider-not-declared', blocking: true });
    expect(result.message).to.contain('externalTestProviders');
  });

  it('checks a test tool once, and stops all its gates when it is not connected in a CI job', async () => {
    const previousCi = process.env.CI;
    process.env.CI = 'true';
    try {
      fake.unreachable = true;
      const results = await evaluateExternalTestGates([gate({ id: 'a' }), gate({ id: 'b' })], context());
      expect(results.map((result) => `${result.status}:${result.errorCode}`)).to.deep.equal(['error:provider-not-connected', 'error:provider-not-connected']);
      expect(results[0].message).to.contain('set FAKE_TOKEN');
      expect(results.every((result) => result.blocking)).to.be.true;
      expect(fake.probes).to.equal(1);
      expect(fake.scopes).to.have.lengthOf(0);
      // A deployment job only warns
      const [deployment] = await evaluateExternalTestGates([gate({ id: 'c' })], context({ checkOnly: false }));
      expect(deployment).to.include({ errorCode: 'provider-not-connected', blocking: false });
    } finally {
      if (previousCi === undefined) {
        delete process.env.CI;
      } else {
        process.env.CI = previousCi;
      }
    }
  });

  it('says unknown, never blocking, for a test tool not connected outside a CI job', async () => {
    const previousCi = process.env.CI;
    delete process.env.CI;
    try {
      fake.unreachable = true;
      const [result] = await evaluateExternalTestGates([gate({ id: 'a' })], context());
      expect(result).to.include({ status: 'unknown', errorCode: 'provider-not-connected', blocking: false });
      expect(result.message).to.contain('set FAKE_TOKEN');
    } finally {
      if (previousCi !== undefined) {
        process.env.CI = previousCi;
      }
    }
  });

  it('reports the connection of each declared test tool, and an unknown one', async () => {
    const statuses = await checkExternalTestProviderConnections({ externalTestProviders: [{ provider: 'fake' }, { provider: 'nope' }] });
    expect(statuses.map((status) => `${status.type}:${status.provider}:${status.connected}`)).to.deep.equal(['external-tests:fake:true', 'external-tests:nope:false']);
    expect(statuses[1].detail).to.contain('nope');
    fake.unreachable = true;
    resetExternalTestProviders();
    const [down] = await checkExternalTestProviderConnections({ externalTestProviders: [{ provider: 'fake' }] });
    expect(down).to.include({ connected: false, detail: 'set FAKE_TOKEN' });
    expect(await checkExternalTestProviderConnections({})).to.deep.equal([]);
  });

  it('gives the names of the secrets of each declared tool and where to get them, never their values', async () => {
    process.env.TESTZEUS_TOKEN = 'secret-value';
    // TestZeus refuses the token: no call leaves the test
    setFetchForTests(async () => new Response('{"message":"invalid token"}', { status: 401, headers: { 'Content-Type': 'application/json' } }));
    try {
      const [testZeus] = await checkExternalTestProviderConnections({
        externalTestProviders: [{ provider: 'testzeus', appUrl: 'https://tz.app.demo' }],
      });
      expect(testZeus.credentialMethods!.map((method) => method.id)).to.deep.equal(['password', 'token']);
      expect(testZeus.credentialsUrl).to.equal('https://tz.app.demo');
      expect(JSON.stringify(testZeus)).not.to.contain('secret-value');
    } finally {
      setFetchForTests(null);
      delete process.env.TESTZEUS_TOKEN;
      resetExternalTestProviders();
    }
  });

  it('adds the declared test tools to the connection check of the project', async () => {
    const result = await checkProviderConnections(['external-tests']);
    expect(result.providers.map((status) => `${status.type}:${status.provider}:${status.connected}`)).to.deep.equal(['external-tests:fake:true']);
    expect(result.connected).to.be.true;
  });

  it('runs from a branch, checked out, the pre-deployment tests that only need its sources', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'config', '.sfdx-hardis.yml'),
      ['projectName: helios', 'externalTestProviders:', '  - provider: fake', 'externalTestsPreDeploy:', '  - id: on-sources', '    provider: fake', '    scope: suites', '    suites: [unit]', '    parameters:', '      needsOrg: false', '  - id: on-org', '    provider: fake', '    scope: suites', '    suites: [e2e]', 'externalTestsPostDeploy:', '  - id: regression', '    provider: fake', '    scope: suites', '    suites: [regression]', ''].join('\n')
    );
    fake.results = { 'on-sources': PASSED, 'on-org': PASSED, regression: PASSED };
    const checked = await checkExternalTestsOfBranch('integration');
    expect(checked.map((result) => `${result.when}:${result.id}:${result.canRun}`)).to.deep.equal([
      'pre-deploy:on-sources:true',
      'pre-deploy:on-org:false',
      'post-deploy:regression:false',
    ]);
    spawnSync('git', ['init', '-q', '-b', 'uat'], { cwd: tmpDir });
    process.env.FORCE_SOURCE_BRANCH = 'uat';
    const failure = async (promise: Promise<unknown>) => promise.then(() => '', (e: Error) => e.message);
    expect(await failure(runExternalTestOfBranch('integration', 'on-sources'))).to.contain('integration');
    process.env.FORCE_SOURCE_BRANCH = 'integration';
    expect(await failure(runExternalTestOfBranch('integration', 'on-org'))).to.contain('on-org');
    expect(await failure(runExternalTestOfBranch('integration', 'nope'))).to.contain('nope');
    const ran = await runExternalTestOfBranch('integration', 'on-sources');
    expect(ran.status).to.equal('passed');
    expect(fake.scopes.some((entry) => entry.action === 'start' && entry.scope.gate.id === 'on-sources')).to.be.true;
  });
});
