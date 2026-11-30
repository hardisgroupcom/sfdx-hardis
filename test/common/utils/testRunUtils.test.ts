/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import * as os from 'os';
import * as path from 'path';
import fs from '../../../src/common/utils/fsUtils.js';
import { clearListMajorOrgsCache } from '../../../src/common/utils/orgConfigUtils.js';
import { allTestRunProviders, checkTestRunProviderConnections, resetTestRunProviders } from '../../../src/common/testRunProvider/index.js';
import { TestRunProviderRoot } from '../../../src/common/testRunProvider/testRunProviderRoot.js';
import type { TestRunGate, TestRunScope, TestRunStartResult, TestRunTestResult } from '../../../src/common/testRunProvider/utils/testRunTypes.js';
import { buildBranchStatusTestRunContexts, buildPullRequestTestRunContext, evaluateTestRunGates, loadTestRunGates, TestRunContext } from '../../../src/common/utils/testRunUtils.js';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { restoreProcessEnv } from './envTestHelper.js';
import { checkProviderConnections } from '../../../src/common/utils/connectionCheckUtils.js';

/** Results per gate id, scopes received, and whether it needs an org: set by each test. */
const fake = {
  results: {} as Record<string, TestRunTestResult[]>,
  scopes: [] as Array<{ action: string; scope: TestRunScope }>,
  unreachable: false,
  probes: 0,
};

class FakeTestRunProvider extends TestRunProviderRoot {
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
  public needsOrg(gate: TestRunGate): boolean {
    return gate.parameters?.needsOrg !== false;
  }
  public canCheck(gate: TestRunGate): boolean {
    return gate.parameters?.checkable !== false;
  }
  public async checkPrerequisites(): Promise<void> {
    fake.probes++;
    if (fake.unreachable) {
      throw new Error('set FAKE_TOKEN');
    }
  }
  public async check(scope: TestRunScope): Promise<TestRunTestResult[]> {
    fake.scopes.push({ action: 'check', scope });
    return fake.results[scope.gate.id] || [];
  }
  public async startRun(scope: TestRunScope): Promise<TestRunStartResult> {
    fake.scopes.push({ action: 'start', scope });
    return { runs: [{ id: `run-${scope.gate.id}`, url: `https://tests.example/${scope.gate.id}` }] };
  }
  public async waitForRuns(scope: TestRunScope): Promise<TestRunTestResult[]> {
    fake.scopes.push({ action: 'wait', scope });
    return fake.results[scope.gate.id] || [];
  }
}

const PASSED: TestRunTestResult[] = [{ name: 'Login', status: 'passed', ticket: 'PROJ-1' }];
const FAILED: TestRunTestResult[] = [{ name: 'Login', status: 'failed', ticket: 'PROJ-1' }];

function pullRequest(overrides: Record<string, any> = {}): any {
  return { idNumber: 12, idStr: '12', sourceBranch: 'integration', targetBranch: 'uat', title: 'Promote', description: '', customBehaviors: {}, ...overrides };
}

function context(overrides: Partial<TestRunContext> = {}): TestRunContext {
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

function gate(overrides: Partial<TestRunGate> = {}): TestRunGate {
  return { id: 'e2e', provider: 'fake', when: 'pre-deploy', ...overrides };
}

describe('Test run gates', () => {
  const originalCwd = process.cwd();
  const envSnapshot = { ...process.env };
  let tmpDir = '';

  before(() => {
    allTestRunProviders.push({ key: 'fake', label: 'Fake', build: () => new FakeTestRunProvider() });
  });

  after(() => {
    const index = allTestRunProviders.findIndex((descriptor) => descriptor.key === 'fake');
    allTestRunProviders.splice(index, 1);
  });

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'test-runs-'));
    await fs.ensureDir(path.join(tmpDir, 'config', 'branches'));
    await fs.ensureDir(path.join(tmpDir, 'scripts', 'actions'));
    await fs.writeFile(
      path.join(tmpDir, 'config', '.sfdx-hardis.yml'),
      ['projectName: helios', 'testUsername: project.user@acme.com', 'testRunProviders:', '  - provider: fake', 'testRunsPreDeploy:', '  - id: project-gate', '    provider: fake', 'testRunsPostDeploy:', '  - id: regression', '    provider: fake', '    scope: suites', '    suites: [regression]', ''].join('\n')
    );
    await fs.writeFile(
      path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.integration.yml'),
      ['mergeTargets:', '  - uat', 'targetUsername: ci@acme.com.int', 'instanceUrl: https://acme--int.sandbox.my.salesforce.com', 'testRunEnvironment: int_env', ''].join('\n')
    );
    await fs.writeFile(
      path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.uat.yml'),
      ['targetUsername: ci@acme.com.uat', 'testRunsPreDeploy:', '  - id: branch-gate', '    provider: fake', ''].join('\n')
    );
    await fs.writeFile(path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.main.yml'), 'targetUsername: ci@acme.com\n');
    await fs.writeFile(
      path.join(tmpDir, 'scripts', 'actions', '.sfdx-hardis.12.yml'),
      ['testUsername: pr.user@acme.com', 'testRunsPreDeploy:', '  - id: pr-gate', '    provider: fake', ''].join('\n')
    );
    // The full mocha run resets the working directory between tests: set it in each one
    process.chdir(tmpDir);
    clearListMajorOrgsCache();
    resetTestRunProviders();
    fake.results = {};
    fake.scopes = [];
    fake.unreachable = false;
    fake.probes = 0;
    for (const key of Object.keys(process.env).filter((name) => name.startsWith('SKIP_TEST_RUNS'))) {
      delete process.env[key];
    }
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    restoreProcessEnv(envSnapshot);
    clearListMajorOrgsCache();
    resetTestRunProviders();
    await fs.remove(tmpDir);
  });

  it('adds up the gates of the project, the target branch and the Pull Request, in this order', async () => {
    const gates = await loadTestRunGates(context());
    expect(gates.map((candidate) => `${candidate.id}:${candidate.origin}`)).to.deep.equal(['project-gate:project', 'branch-gate:branch', 'pr-gate:pull-request']);
    // The testUsername of a Pull Request config only applies to the gates of that Pull Request
    expect(gates[2].testUsername).to.equal('pr.user@acme.com');
    expect(gates[0].testUsername).to.be.undefined;
    expect(gates[2].pullRequest?.idNumber).to.equal(12);
  });

  it('checks on the org of the source branch, with its test environment and the right test user', async () => {
    fake.results['project-gate'] = PASSED;
    const [result] = await evaluateTestRunGates([gate({ id: 'project-gate' })], context());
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
    expect((await evaluateTestRunGates([gate()], context()))[0]).to.include({ status: 'failed', blocking: true });
    expect((await evaluateTestRunGates([gate({ allowFailure: true })], context()))[0].blocking).to.be.false;
    expect((await evaluateTestRunGates([gate()], context({ pullRequest: pullRequest({ isDraft: true }) })))[0].blocking).to.be.false;
    expect((await evaluateTestRunGates([gate()], context({ checkOnly: false })))[0]).to.include({ status: 'failed', blocking: false });
  });

  it('blocks on a test that never ran on the environment', async () => {
    fake.results.e2e = [{ name: 'Login', status: 'missing', ticket: 'PROJ-1' }];
    expect((await evaluateTestRunGates([gate()], context()))[0]).to.include({ status: 'missing', blocking: true });
  });

  it('reports a ticket without tests, and fails on it only with requireTestsPerTicket', async () => {
    fake.results.e2e = PASSED;
    const [reported] = await evaluateTestRunGates([gate()], context());
    expect(reported.status).to.equal('passed');
    expect(reported.ticketsWithoutTests).to.deep.equal(['PROJ-2']);
    const [required] = await evaluateTestRunGates([gate({ requireTestsPerTicket: true })], context());
    expect(required).to.include({ status: 'missing', blocking: true });
  });

  it('runs the tests and waits for them in mode run', async () => {
    fake.results.e2e = PASSED;
    const [result] = await evaluateTestRunGates([gate({ mode: 'run' })], context());
    expect(fake.scopes.map((entry) => entry.action)).to.deep.equal(['start', 'wait']);
    expect(result.status).to.equal('passed');
    expect(result.runs).to.deep.equal([{ id: 'run-e2e', url: 'https://tests.example/e2e' }]);
  });

  it('does not pass a run gate whose started runs return no result', async () => {
    const [result] = await evaluateTestRunGates([gate({ mode: 'run' })], context());
    expect(result).to.include({ status: 'missing', blocking: true });
  });

  it('lets SKIP_TEST_RUNS skip an invalid gate', async () => {
    const all = context({ pullRequest: pullRequest({ customBehaviors: { skipTestRuns: true } }) });
    const [result] = await evaluateTestRunGates([gate({ id: 'x', provider: 'nope' })], all);
    expect(result).to.include({ status: 'skipped', skippedCode: 'skip-keyword', blocking: false });
  });

  it('skips check gates, and run gates needing an org, on a feature branch Pull Request', async () => {
    fake.results['source-run'] = PASSED;
    const feature = context({ pullRequest: pullRequest({ sourceBranch: 'feature/login', targetBranch: 'integration' }) });
    const results = await evaluateTestRunGates(
      [gate({ id: 'check' }), gate({ id: 'org-run', mode: 'run' }), gate({ id: 'source-run', mode: 'run', parameters: { needsOrg: false } })],
      feature
    );
    expect(results.map((result) => `${result.id}:${result.status}:${result.skippedCode || ''}`)).to.deep.equal([
      'check:skipped:feature-branch',
      'org-run:skipped:feature-branch',
      'source-run:passed:',
    ]);
  });

  it('skips gates with SKIP_TEST_RUNS variables and Pull Request keywords', async () => {
    process.env.SKIP_TEST_RUNS_uat = 'a,b';
    const results = await evaluateTestRunGates([gate({ id: 'a' }), gate({ id: 'c' })], context());
    expect(results.map((result) => result.skippedCode || result.status)).to.deep.equal(['skip-env-var', 'passed']);

    const byKeyword = context({ pullRequest: pullRequest({ customBehaviors: { skipTestRunIds: ['c'] } }) });
    expect((await evaluateTestRunGates([gate({ id: 'c' })], byKeyword))[0].skippedCode).to.equal('skip-keyword');
    const all = context({ pullRequest: pullRequest({ customBehaviors: { skipTestRuns: true } }) });
    expect((await evaluateTestRunGates([gate({ id: 'd' })], all))[0].skippedCode).to.equal('skip-keyword');
  });

  it('does not apply to a deployment to a developer org, unless the gate names dev-sandboxes', async () => {
    fake.results.dev = PASSED;
    const devOrg = context({ pullRequest: null, targetBranch: 'feature/login', sourceBranch: null });
    const results = await evaluateTestRunGates(
      [gate({ id: 'plain', parameters: { needsOrg: false }, mode: 'run' }), gate({ id: 'dev', parameters: { needsOrg: false }, mode: 'run', includeTargetBranches: ['dev-sandboxes'] })],
      devOrg
    );
    expect(results.map((result) => result.skippedCode || result.status)).to.deep.equal(['branch-not-targeted', 'passed']);
  });

  it('follows the branch filters of the gate', async () => {
    const [result] = await evaluateTestRunGates([gate({ includeTargetBranches: ['main'] })], context());
    expect(result.skippedCode).to.equal('branch-not-targeted');
  });

  it('stops the next gates after a failed gate with stopImmediatelyIfFailure', async () => {
    fake.results.first = FAILED;
    const results = await evaluateTestRunGates([gate({ id: 'first', stopImmediatelyIfFailure: true }), gate({ id: 'second' })], context());
    expect(results[1]).to.include({ status: 'skipped', skippedCode: 'stopped-by-failure' });
    expect(fake.scopes).to.have.lengthOf(1);
  });

  it('refuses a gate whose id is already used, an unknown provider, and a run on a provider that cannot start tests', async () => {
    const results = await evaluateTestRunGates([gate({ id: 'same' }), gate({ id: 'same' }), gate({ id: 'x', provider: 'nope' })], context());
    expect(results.map((result) => result.status)).to.deep.equal(['passed', 'error', 'error']);
    expect(results[1].message).to.contain('same');
    expect(results[1].blocking).to.be.true;
    const [xrayRun] = await evaluateTestRunGates([gate({ id: 'y', provider: 'xray', mode: 'run' })], context());
    expect(xrayRun.status).to.equal('error');
  });

  it('starts post-deployment runs on the target org without waiting, and never blocks', async () => {
    fake.results.regression = FAILED;
    const post = context({ when: 'post-deploy', checkOnly: false });
    const [result] = await evaluateTestRunGates([gate({ id: 'regression', when: 'post-deploy', scope: 'suites', suites: ['regression'] })], post);
    // No testRunEnvironment for uat: <projectName>_<branch>, so projects can share one account of the tool
    expect(result).to.include({ status: 'triggered', blocking: false, mode: 'trigger', environment: 'helios_uat', branch: 'uat' });
    expect(fake.scopes.map((entry) => entry.action)).to.deep.equal(['start']);
    expect(fake.scopes[0].scope.suites).to.deep.equal(['regression']);
  });

  it('only reads results in read only mode, whatever the mode of the gate', async () => {
    fake.results.e2e = PASSED;
    const [result] = await evaluateTestRunGates([gate({ mode: 'run' })], context(), { readOnly: true });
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
      const promotion = await buildPullRequestTestRunContext(pullRequest({ title: 'Promote integration to uat', description: '' }), 'pre-deploy');
      expect(await promotion.getTickets()).to.deep.equal(['HEL-1', 'HEL-2']);
    } finally {
      GitProvider.getInstance = originalGetInstance;
    }
  });

  it('skips, in read only mode, a gate whose results only come from running its tests', async () => {
    const [result] = await evaluateTestRunGates([gate({ mode: 'run', parameters: { checkable: false } })], context(), { readOnly: true });
    expect(result).to.include({ status: 'skipped', skippedCode: 'not-checkable', blocking: false });
    expect(fake.scopes).to.have.lengthOf(0);
  });

  it('reads the status of a branch as the source of its next steps, and the target of its own post-deployment gates', async () => {
    const contexts = await buildBranchStatusTestRunContexts('integration');
    expect(contexts.map((entry) => `${entry.when}:${entry.sourceBranch}->${entry.targetBranch}`)).to.deep.equal([
      'pre-deploy:integration->uat',
      'post-deploy:integration->integration',
    ]);
  });

  it('refuses a gate whose test tool the project does not declare', async () => {
    const [result] = await evaluateTestRunGates([gate({ id: 'tz', provider: 'testzeus' })], context());
    expect(result).to.include({ status: 'error', errorCode: 'provider-not-declared', blocking: true });
    expect(result.message).to.contain('testRunProviders');
  });

  it('checks a test tool once, and stops all its gates when it is not connected', async () => {
    fake.unreachable = true;
    const results = await evaluateTestRunGates([gate({ id: 'a' }), gate({ id: 'b' })], context());
    expect(results.map((result) => `${result.status}:${result.errorCode}`)).to.deep.equal(['error:provider-not-connected', 'error:provider-not-connected']);
    expect(results[0].message).to.contain('set FAKE_TOKEN');
    expect(results.every((result) => result.blocking)).to.be.true;
    expect(fake.probes).to.equal(1);
    expect(fake.scopes).to.have.lengthOf(0);
    // A deployment job only warns
    const [deployment] = await evaluateTestRunGates([gate({ id: 'c' })], context({ checkOnly: false }));
    expect(deployment).to.include({ errorCode: 'provider-not-connected', blocking: false });
  });

  it('reports the connection of each declared test tool, and an unknown one', async () => {
    const statuses = await checkTestRunProviderConnections({ testRunProviders: [{ provider: 'fake' }, { provider: 'nope' }] });
    expect(statuses.map((status) => `${status.type}:${status.provider}:${status.connected}`)).to.deep.equal(['test-runs:fake:true', 'test-runs:nope:false']);
    expect(statuses[1].detail).to.contain('nope');
    fake.unreachable = true;
    resetTestRunProviders();
    const [down] = await checkTestRunProviderConnections({ testRunProviders: [{ provider: 'fake' }] });
    expect(down).to.include({ connected: false, detail: 'set FAKE_TOKEN' });
    expect(await checkTestRunProviderConnections({})).to.deep.equal([]);
  });

  it('adds the declared test tools to the connection check of the project', async () => {
    const result = await checkProviderConnections(['test-runs']);
    expect(result.providers.map((status) => `${status.type}:${status.provider}:${status.connected}`)).to.deep.equal(['test-runs:fake:true']);
    expect(result.connected).to.be.true;
  });
});
