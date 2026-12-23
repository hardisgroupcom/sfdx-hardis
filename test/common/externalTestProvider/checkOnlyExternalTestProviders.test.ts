/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import { setFetchForTests } from '../../../src/common/utils/httpUtils.js';
import { XrayExternalTestProvider, mapXrayStatus } from '../../../src/common/externalTestProvider/xrayExternalTestProvider.js';
import { AzureDevopsExternalTestProvider, mapAzureOutcome } from '../../../src/common/externalTestProvider/azureDevopsExternalTestProvider.js';
import type { ExternalTestScope } from '../../../src/common/externalTestProvider/utils/externalTestTypes.js';

function scope(overrides: Partial<ExternalTestScope> = {}): ExternalTestScope {
  return {
    gate: { id: 'gate', provider: 'xray' },
    when: 'pre-deploy',
    tickets: ['PROJ-1'],
    suites: [],
    environment: { branch: 'uat', name: 'UAT' },
    wait: true,
    checkOnly: true,
    ...overrides,
  };
}

describe('XrayExternalTestProvider', () => {
  const ENV_KEYS = ['XRAY_CLIENT_ID', 'XRAY_CLIENT_SECRET', 'XRAY_REGION', 'JIRA_HOST'];
  let saved: Record<string, string | undefined> = {};
  let graphqlBodies: any[] = [];

  beforeEach(() => {
    saved = {};
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    setFetchForTests(null);
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  });

  it('cannot start tests and needs its client credentials', () => {
    expect(new XrayExternalTestProvider().isActive).to.be.false;
    process.env.XRAY_CLIENT_ID = 'id';
    process.env.XRAY_CLIENT_SECRET = 'secret';
    const provider = new XrayExternalTestProvider();
    expect(provider.isActive).to.be.true;
    expect(provider.supportsRun()).to.be.false;
  });

  it('reads the latest run of each covering test in a test execution of the environment', async () => {
    process.env.XRAY_CLIENT_ID = 'id';
    process.env.XRAY_CLIENT_SECRET = 'secret';
    process.env.JIRA_HOST = 'https://acme.atlassian.net';
    graphqlBodies = [];
    setFetchForTests(async (url: any, init: any) => {
      if (String(url).endsWith('/authenticate')) {
        return new Response('"jwt"', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      const body = JSON.parse(init.body);
      graphqlBodies.push(body);
      const data = body.query.includes('getCoverableIssues')
        ? { getCoverableIssues: { results: [{ jira: { key: 'PROJ-1' }, tests: { results: [{ issueId: '11', jira: { key: 'PROJ-T1', summary: 'Login' } }, { issueId: '12', jira: { key: 'PROJ-T2', summary: 'Quote' } }] } }] } }
        : {
          getTestRuns: {
            results: [
              { id: 'a', status: { name: 'FAILED' }, finishedOn: '2026-11-01', test: { issueId: '11' }, testExecution: { testEnvironments: ['UAT'], jira: { key: 'PROJ-E1' } } },
              { id: 'b', status: { name: 'PASSED' }, finishedOn: '2026-11-20', test: { issueId: '11' }, testExecution: { testEnvironments: ['uat'], jira: { key: 'PROJ-E2' } } },
              // Another environment: does not count
              { id: 'c', status: { name: 'PASSED' }, finishedOn: '2026-11-25', test: { issueId: '12' }, testExecution: { testEnvironments: ['PROD'], jira: { key: 'PROJ-E3' } } },
            ],
          },
        };
      return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const results = await new XrayExternalTestProvider().check(scope());
    expect(results).to.deep.equal([
      { name: 'PROJ-T1 Login', ticket: 'PROJ-1', suite: undefined, status: 'passed', run: { id: 'b', url: 'https://acme.atlassian.net/browse/PROJ-E2' }, finishedAt: '2026-11-20' },
      { name: 'PROJ-T2 Quote', ticket: 'PROJ-1', suite: undefined, status: 'missing' },
    ]);
    expect(graphqlBodies[0].variables.jql).to.equal('key in ("PROJ-1")');
    expect(graphqlBodies[1].variables.testIssueIds).to.deep.equal(['11', '12']);
  });

  it('counts a Test Plan or Test Set without any test as missing', async () => {
    process.env.XRAY_CLIENT_ID = 'id';
    process.env.XRAY_CLIENT_SECRET = 'secret';
    setFetchForTests(async (url: any) => {
      if (String(url).endsWith('/authenticate')) {
        return new Response('"jwt"', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ data: { getTestPlans: { results: [] }, getTestSets: { results: [] } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const results = await new XrayExternalTestProvider().check(scope({ tickets: [], suites: ['PROJ-99'] }));
    expect(results).to.deep.equal([{ name: 'PROJ-99', suite: 'PROJ-99', status: 'missing' }]);
  });

  it('only offers a pre-deployment external test in mode check in the editor of VS Code', () => {
    const provider = new XrayExternalTestProvider();
    expect(provider.getGateFields('post-deploy')).to.be.null;
    const fields = provider.getGateFields('pre-deploy')!.map((field) => field.key);
    expect(fields).to.not.include('mode');
    expect(fields).to.include.members(['label', 'scope', 'suites']);
  });

  it('maps the Xray statuses', () => {
    expect(mapXrayStatus('PASSED')).to.equal('passed');
    expect(mapXrayStatus('FAILED')).to.equal('failed');
    expect(mapXrayStatus('ABORTED')).to.equal('failed');
    expect(mapXrayStatus('EXECUTING')).to.equal('running');
    expect(mapXrayStatus('TODO')).to.equal('missing');
  });
});

describe('AzureDevopsExternalTestProvider', () => {
  function stubApis(points: any[], suitePoints: any[] = []) {
    return async () =>
      ({
        workItems: {
          getWorkItems: async () => [
            { id: 42, relations: [{ rel: 'Microsoft.VSTS.Common.TestedBy-Forward', url: 'https://dev.azure.com/acme/_apis/wit/workItems/100' }, { rel: 'System.LinkTypes.Related', url: '.../200' }] },
          ],
        },
        test: { getPointsByQuery: async () => ({ points }), getPoints: async () => suitePoints },
      }) as any;
  }

  it('reads the latest point of each test case linked to the work item, in the configuration of the environment', async () => {
    const provider = new AzureDevopsExternalTestProvider({
      testApis: stubApis([
        { testCase: { id: '100', name: 'Login' }, configuration: { name: 'UAT' }, outcome: 'Failed', lastResultDetails: { dateCompleted: '2026-11-01T10:00:00Z' }, lastTestRun: { id: '5' } },
        { testCase: { id: '100', name: 'Login' }, configuration: { name: 'uat' }, outcome: 'Passed', lastResultDetails: { dateCompleted: '2026-11-20T10:00:00Z' }, lastTestRun: { id: '9' } },
        { testCase: { id: '100', name: 'Login' }, configuration: { name: 'Prod' }, outcome: 'Failed', lastResultDetails: { dateCompleted: '2026-11-25T10:00:00Z' } },
      ])
    });
    const results = await provider.check(scope({ tickets: ['42'], gate: { id: 'g', provider: 'azure-devops' } }));
    expect(results).to.have.lengthOf(1);
    expect(results[0]).to.include({ name: 'Login', ticket: '42', status: 'passed', finishedAt: '2026-11-20T10:00:00.000Z' });
    expect(results[0].run!.id).to.equal('9');
  });

  it('counts a result older than maxAgeDays as missing', async () => {
    const provider = new AzureDevopsExternalTestProvider({
      testApis: stubApis([{ testCase: { id: '100', name: 'Login' }, configuration: { name: 'UAT' }, outcome: 'Passed', lastResultDetails: { dateCompleted: '2020-01-01T00:00:00Z' } }])
    });
    const results = await provider.check(scope({ tickets: ['42'], maxAgeDays: 7, gate: { id: 'g', provider: 'azure-devops' } }));
    expect(results[0].status).to.equal('missing');
  });

  it('reads the points of a suite written <planId>/<suiteId>, and refuses another format', async () => {
    const provider = new AzureDevopsExternalTestProvider({
      testApis: stubApis([], [{ testCase: { id: '7', name: 'Checkout' }, configuration: { name: 'UAT' }, outcome: 'Active' }])
    });
    const results = await provider.check(scope({ tickets: [], suites: ['3/4'], gate: { id: 'g', provider: 'azure-devops' } }));
    expect(results).to.deep.equal([{ name: 'Checkout', suite: '3/4', status: 'missing' }]);
    expect(provider.getDefinitionErrors({ id: 'g', suites: ['3/4', 'smoke'] })).to.have.lengthOf(1);
  });

  it('counts a suite with no test in the configuration of the environment as missing', async () => {
    const provider = new AzureDevopsExternalTestProvider({
      testApis: stubApis([], [{ testCase: { id: '7', name: 'Checkout' }, configuration: { name: 'Prod' }, outcome: 'Passed' }])
    });
    const results = await provider.check(scope({ tickets: [], suites: ['3/4'], gate: { id: 'g', provider: 'azure-devops' } }));
    expect(results).to.deep.equal([{ name: '3/4', suite: '3/4', status: 'missing' }]);
  });

  it('maps the Azure DevOps outcomes', () => {
    expect(mapAzureOutcome('Passed')).to.equal('passed');
    expect(mapAzureOutcome('Failed')).to.equal('failed');
    expect(mapAzureOutcome('Blocked')).to.equal('failed');
    expect(mapAzureOutcome('InProgress')).to.equal('running');
    expect(mapAzureOutcome('Active')).to.equal('missing');
    expect(mapAzureOutcome('NotApplicable')).to.equal('skipped');
  });
});
