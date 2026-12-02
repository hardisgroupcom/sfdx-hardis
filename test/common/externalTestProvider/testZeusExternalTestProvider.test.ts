/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import { setFetchForTests } from '../../../src/common/utils/httpUtils.js';
import { TestZeusExternalTestProvider, mapSuiteRunStatus, mapTestRunStatus } from '../../../src/common/externalTestProvider/testZeusExternalTestProvider.js';
import type { ExternalTestScope } from '../../../src/common/externalTestProvider/utils/externalTestTypes.js';

const ENV_KEYS = ['TESTZEUS_TOKEN', 'TESTZEUS_EMAIL', 'TESTZEUS_PASSWORD', 'TESTZEUS_BASE_URL', 'TESTZEUS_APP_URL'];

function scope(overrides: Partial<ExternalTestScope> = {}): ExternalTestScope {
  return {
    gate: { id: 'e2e', label: 'E2E', provider: 'testzeus' },
    when: 'pre-deploy',
    tickets: ['PROJ-1'],
    suites: [],
    environment: { branch: 'integration', name: 'integration_env', orgUrl: 'https://acme--int.sandbox.my.salesforce.com', username: 'qa@acme.com.int' },
    wait: true,
    checkOnly: true,
    ...overrides,
  };
}

describe('TestZeusExternalTestProvider', () => {
  let requests: Array<{ url: string; method: string; body: any; headers: any }> = [];
  let savedEnv: Record<string, string | undefined> = {};
  let savedPoll = 0;

  function json(body: any, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }

  /** Answers by URL: the first route whose pattern is in the URL wins. */
  function mockRoutes(routes: Array<[string, (url: string, body: any) => any]>) {
    requests = [];
    setFetchForTests(async (url: any, init: any) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      // Query strings encode a space as "+"
      const decodedUrl = decodeURIComponent(String(url).replace(/\+/g, ' '));
      requests.push({ url: decodedUrl, method: init?.method || 'GET', body, headers: init?.headers });
      const route = routes.find(([pattern]) => decodedUrl.includes(pattern));
      return route ? json(route[1](decodedUrl, body)) : json({ items: [] });
    });
  }

  const AUTH: [string, () => any] = ['/users/auth-refresh', () => ({ token: 'tz-jwt', record: { id: 'user1', tenant: 'tenant1' } })];
  const ENVIRONMENT: [string, () => any] = ['/collections/environment/records?', () => ({ items: [{ id: 'env1', name: 'integration_env' }] })];
  const TAGS: [string, () => any] = ['/collections/tags/records', () => ({ items: [{ id: 'tag1', name: 'PROJ-1' }] })];
  const TESTS: [string, () => any] = ['/collections/tests/records', () => ({ items: [{ id: 't1', name: 'login_test', display_name: 'Login' }, { id: 't2', name: 'quote_test' }] })];

  beforeEach(() => {
    savedEnv = {};
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env.TESTZEUS_TOKEN = 'raw-token';
    savedPoll = TestZeusExternalTestProvider.pollIntervalMs;
    TestZeusExternalTestProvider.pollIntervalMs = 0;
  });

  afterEach(() => {
    setFetchForTests(null);
    TestZeusExternalTestProvider.pollIntervalMs = savedPoll;
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('is active with a token, or with an email and a password', () => {
    delete process.env.TESTZEUS_TOKEN;
    process.env.TESTZEUS_EMAIL = 'bot@acme.test';
    expect(new TestZeusExternalTestProvider().isActive).to.be.false;
    process.env.TESTZEUS_PASSWORD = 'pwd';
    expect(new TestZeusExternalTestProvider().isActive).to.be.true;
    delete process.env.TESTZEUS_EMAIL;
    delete process.env.TESTZEUS_PASSWORD;
    process.env.TESTZEUS_TOKEN = 'token';
    expect(new TestZeusExternalTestProvider().isActive).to.be.true;
  });

  it('logs in with the email and the password when no token is given', async () => {
    delete process.env.TESTZEUS_TOKEN;
    process.env.TESTZEUS_EMAIL = 'bot@acme.test';
    process.env.TESTZEUS_PASSWORD = 'pwd';
    mockRoutes([['/users/auth-with-password', () => ({ token: 't', record: { id: 'u', tenant: 'x' } })]]);
    await new TestZeusExternalTestProvider().checkPrerequisites();
    expect(requests[0].url).to.equal('https://pb.prod.testzeus.app/api/collections/users/auth-with-password');
    expect(requests[0].body).to.deep.equal({ identity: 'bot@acme.test', password: 'pwd' });
  });

  it('names the ways to sign in VS Code asks for, and the TestZeus application', () => {
    const methods = new TestZeusExternalTestProvider().getCredentialMethods();
    expect(methods.map((method) => `${method.id}:${method.credentials.map((credential) => credential.variable).join('+')}`)).to.deep.equal([
      'password:TESTZEUS_EMAIL+TESTZEUS_PASSWORD',
      'token:TESTZEUS_TOKEN',
    ]);
    expect(methods[0].credentials[0].secret).to.equal(false);
    expect(new TestZeusExternalTestProvider({ provider: 'testzeus', appUrl: 'https://tz.app.demo/' }).getCredentialsUrl()).to.equal('https://tz.app.demo');
  });

  it('checks the latest run of each test tagged with the ticket on the environment', async () => {
    mockRoutes([
      AUTH,
      ENVIRONMENT,
      TAGS,
      TESTS,
      [
        '/collections/test_runs/records',
        (url) => (url.includes('"t1"') ? { items: [{ id: 'run1', status: 'completed', test_status: 'pass', end_time: '2026-11-29 10:00:00Z' }] } : { items: [] }),
      ],
    ]);
    const results = await new TestZeusExternalTestProvider().check(scope());
    expect(results).to.deep.equal([
      { name: 'Login', ticket: 'PROJ-1', status: 'passed', run: { id: 'run1', url: 'https://prod.testzeus.app/test-runs/run1' }, finishedAt: '2026-11-29 10:00:00Z' },
      { name: 'quote_test', ticket: 'PROJ-1', status: 'missing' },
    ]);
    const runQuery = requests.find((request) => request.url.includes('/test_runs/records') && request.url.includes('"t1"'))!;
    expect(runQuery.url).to.contain('environment = "env1"');
    expect(runQuery.url).to.contain('sort=-created');
    expect(runQuery.headers.Authorization).to.equal('Bearer tz-jwt');
    // `tags` of a TestZeus test is a list of ids, not a relation: only "~" matches it
    const testsQuery = requests.find((request) => request.url.includes('/collections/tests/records'))!;
    expect(testsQuery.url).to.contain('tags ~ "tag1"');
  });

  it('lists the tests a completed suite run ran, with their results and durations', async () => {
    mockRoutes([
      AUTH,
      ENVIRONMENT,
      ['/collections/test_suites/records', () => ({ items: [{ id: 'suite1', name: 'smoke' }] })],
      ['/collections/test_suite_runs/records', () => ({ items: [{ id: 'sr1', status: 'completed', start_time: '2026-11-29 10:00:00Z', end_time: '2026-11-29 10:05:00Z' }] })],
      [
        '/collections/test_runs/records',
        () => ({
          items: [
            { id: 'r1', test: 't1', status: 'completed', test_status: 'pass', start_time: '2026-11-29 10:00:00Z', end_time: '2026-11-29 10:01:30Z', expand: { test: { display_name: 'Login' } } },
            { id: 'r2', test: 't2', status: 'completed', test_status: 'fail', end_time: '2026-11-29 10:05:00Z', expand: { test: { name: 'quote_test' } } },
          ],
        }),
      ],
    ]);
    const [suite] = await new TestZeusExternalTestProvider().check(scope({ tickets: [], suites: ['smoke'] }));
    expect(suite.status).to.equal('failed');
    expect(suite.durationSeconds).to.equal(300);
    expect(suite.children).to.deep.equal([
      { name: 'Login', ticket: undefined, suite: 'smoke', status: 'passed', run: { id: 'r1', url: 'https://prod.testzeus.app/test-runs/r1' }, finishedAt: '2026-11-29 10:01:30Z', durationSeconds: 90 },
      { name: 'quote_test', ticket: undefined, suite: 'smoke', status: 'failed', run: { id: 'r2', url: 'https://prod.testzeus.app/test-runs/r2' }, finishedAt: '2026-11-29 10:05:00Z' },
    ]);
    const testRunsQuery = requests.find((request) => request.url.includes('/test_runs/records'))!;
    expect(testRunsQuery.url).to.contain('test_suite_run = "sr1"');
    expect(testRunsQuery.url).to.contain('expand=test');
  });

  it('logs in with the token through auth-refresh', async () => {
    mockRoutes([['/users/auth-refresh', () => ({ token: 'fresh', record: { id: 'u', tenant: 't' } })], ENVIRONMENT]);
    await new TestZeusExternalTestProvider().check(scope({ tickets: [] }));
    expect(requests[0].url).to.equal('https://pb.prod.testzeus.app/api/collections/users/auth-refresh');
    expect(requests[0].headers.Authorization).to.equal('Bearer raw-token');
  });

  it('refuses an environment the tool does not know', async () => {
    mockRoutes([AUTH, ['/collections/environment/records?', () => ({ items: [] })]]);
    try {
      await new TestZeusExternalTestProvider().check(scope());
      expect.fail('should throw');
    } catch (e) {
      expect((e as Error).message).to.contain('integration_env');
    }
  });

  it('starts a run group of the tests of the tickets, then waits for its runs, without sending any org credential', async () => {
    let groupReads = 0;
    mockRoutes([
      AUTH,
      ENVIRONMENT,
      TAGS,
      TESTS,
      ['/collections/test_run_group/records/group1', () => ({ id: 'group1', status: ++groupReads > 1 ? 'completed' : 'running' })],
      ['/collections/test_run_group/records', () => ({ id: 'group1' })],
      [
        '/collections/test_runs/records',
        () => ({
          items: [
            { id: 'r1', test: 't1', status: 'completed', test_status: 'pass', expand: { test: { display_name: 'Login' } } },
            { id: 'r2', test: 't2', status: 'completed', test_status: 'fail', expand: { test: { name: 'quote_test' } } },
          ],
        }),
      ],
    ]);
    const provider = new TestZeusExternalTestProvider();
    const started = await provider.startRun(scope());
    expect(started.runs).to.deep.equal([{ id: 'group:group1', url: 'https://prod.testzeus.app/test-runs', label: '2 test(s)' }]);
    const creation = requests.find((request) => request.method === 'POST' && request.url.endsWith('/test_run_group/records'))!;
    expect(creation.body).to.include({ environment: 'env1', execution_mode: 'lenient', tenant: 'tenant1', created_by: 'user1' });
    expect(creation.body.test_ids).to.deep.equal(['t1', 't2']);
    expect(creation.body.name).to.match(/^sfdx_hardis_e2e_\d+$/);
    // Org credentials stay in TestZeus: nothing sent carries the org URL, the user or a session
    const sent = JSON.stringify(requests.filter((request) => request.method !== 'GET').map((request) => request.body));
    expect(sent).to.not.contain('salesforce.com');
    expect(sent).to.not.contain('qa@acme.com.int');
    expect(sent).to.not.contain('frontdoor');

    const tests = await provider.waitForRuns(scope(), started.runs, 5);
    expect(tests.map((test) => `${test.name}:${test.status}`)).to.deep.equal(['Login:passed', 'quote_test:failed']);
    // Each result keeps the ticket its test is tagged with
    expect(tests.map((test) => test.ticket)).to.deep.equal(['PROJ-1', 'PROJ-1']);
  });

  it('starts a suite run, passing the test user only to the suite input the gate names', async () => {
    mockRoutes([
      AUTH,
      ENVIRONMENT,
      ['/collections/test_suites/records', () => ({ items: [{ id: 's1', name: 'regression', workflow_definition: { nodes: [] } }] })],
      ['/collections/test_suite_runs/records', () => ({ id: 'sr1' })],
    ]);
    const gate = { id: 'reg', provider: 'testzeus', scope: 'suites' as const, suites: ['regression'], parameters: { usernameInput: 'username' } };
    const started = await new TestZeusExternalTestProvider().startRun(scope({ gate, tickets: [], suites: ['regression'] }));
    expect(started.runs[0].id).to.equal('suite-run:sr1');
    const creation = requests.find((request) => request.method === 'POST' && request.url.endsWith('/test_suite_runs/records'))!;
    expect(creation.body.input_values).to.deep.equal({ username: 'qa@acme.com.int' });
    expect(creation.body.workflow_snapshot).to.deep.equal({ nodes: [] });
  });

  it('maps the statuses of TestZeus', () => {
    expect(mapTestRunStatus('completed', 'pass')).to.equal('passed');
    expect(mapTestRunStatus('completed', 'fail')).to.equal('failed');
    expect(mapTestRunStatus('completed', 'error')).to.equal('failed');
    expect(mapTestRunStatus('completed', 'skip')).to.equal('skipped');
    expect(mapTestRunStatus('running', 'executing')).to.equal('running');
    expect(mapTestRunStatus('pending', undefined)).to.equal('running');
    expect(mapTestRunStatus('crashed', undefined)).to.equal('failed');
    expect(mapTestRunStatus('completed', undefined)).to.equal('failed');
    // A completed suite run is judged by the test runs it started
    expect(mapSuiteRunStatus('completed', [{ status: 'completed', test_status: 'pass' }])).to.equal('passed');
    expect(mapSuiteRunStatus('completed', [{ status: 'completed', test_status: 'pass' }, { status: 'completed', test_status: 'fail' }])).to.equal('failed');
    expect(mapSuiteRunStatus('completed', [])).to.equal('failed');
    expect(mapSuiteRunStatus('completed', [{ status: 'running' }])).to.equal('running');
    expect(mapSuiteRunStatus('cancelled')).to.equal('failed');
    expect(mapSuiteRunStatus('paused')).to.equal('running');
  });

  it('reads its URLs from its declaration, a CI/CD variable winning', async () => {
    mockRoutes([['/users/auth-refresh', () => ({ token: 't', record: { id: 'u', tenant: 'x' } })]]);
    await new TestZeusExternalTestProvider({ provider: 'testzeus', baseUrl: 'https://tz.declared.demo/' }).checkPrerequisites();
    expect(requests[0].url).to.equal('https://tz.declared.demo/api/collections/users/auth-refresh');
    process.env.TESTZEUS_BASE_URL = 'https://tz.variable.demo';
    await new TestZeusExternalTestProvider({ provider: 'testzeus', baseUrl: 'https://tz.declared.demo' }).checkPrerequisites();
    expect(requests[1].url).to.equal('https://tz.variable.demo/api/collections/users/auth-refresh');
  });

  it('says it is not connected, with what to set, when its credentials are missing', async () => {
    delete process.env.TESTZEUS_TOKEN;
    const connection = await new TestZeusExternalTestProvider().checkConnection();
    expect(connection.connected).to.be.false;
    expect(connection.detail).to.contain('TESTZEUS_TOKEN');
    expect(connection.tokenSource).to.be.null;
  });

  it('says how to connect it where the command runs: CI/CD variables, its logo in VS Code, both in a terminal', () => {
    const saved = { ci: process.env.CI, port: process.env.SFDX_HARDIS_WEBSOCKET_PORT, fromVsCode: process.env.SFDX_HARDIS_WEBSOCKET_PORT_FROM_VSCODE };
    const restore = (name: string, value: string | undefined) => (value === undefined ? delete process.env[name] : (process.env[name] = value));
    try {
      delete process.env.TESTZEUS_TOKEN;
      delete process.env.SFDX_HARDIS_WEBSOCKET_PORT;
      delete process.env.SFDX_HARDIS_WEBSOCKET_PORT_FROM_VSCODE;
      const provider = new TestZeusExternalTestProvider();
      process.env.CI = 'true';
      expect(provider.getHowToConnect()).to.contain('CI/CD variables').and.to.contain('TESTZEUS_TOKEN');
      delete process.env.CI;
      expect(provider.getHowToConnect()).to.contain('TESTZEUS_TOKEN').and.to.contain('logo');
      process.env.SFDX_HARDIS_WEBSOCKET_PORT = '2702';
      expect(provider.getHowToConnect()).to.contain('logo').and.not.to.contain('TESTZEUS_TOKEN');
      expect(provider.notConnectedMessage()).to.match(/^TestZeus is not connected: click its logo/);
    } finally {
      restore('CI', saved.ci);
      restore('SFDX_HARDIS_WEBSOCKET_PORT', saved.port);
      restore('SFDX_HARDIS_WEBSOCKET_PORT_FROM_VSCODE', saved.fromVsCode);
    }
  });

  it('gives VS Code the fields of its external tests, with the suite input of the test user', () => {
    const fields = new TestZeusExternalTestProvider().getGateFields('pre-deploy')!;
    const usernameInput = fields.find((field) => field.key === 'parameters.usernameInput')!;
    expect(usernameInput).to.include({ group: 'advanced', kind: 'text' });
    expect(usernameInput.showWhen).to.deep.equal({ key: 'scope', values: ['suites'] });
    expect(fields.find((field) => field.key === 'suites')!.description).to.contain('TestZeus');
  });

  it('names its default environment <projectName>_<branch> the TestZeus way', () => {
    const provider = new TestZeusExternalTestProvider();
    expect(provider.getDefaultEnvironmentName('helios', 'uat')).to.equal('helios_uat');
    expect(provider.getDefaultEnvironmentName('Helios-CRM', 'release/uat')).to.equal('helios_crm_release_uat');
    expect(provider.getDefaultEnvironmentName('2026-crm', 'uat')).to.equal('env_2026_crm_uat');
    expect(provider.getDefaultEnvironmentName(undefined, 'integration')).to.equal('integration');
  });
});
