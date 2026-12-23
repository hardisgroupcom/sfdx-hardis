import { SfError } from '@salesforce/core';
import { getEnvVar } from '../../config/index.js';
import { httpGet, httpPost, httpPut } from '../utils/httpUtils.js';
import { t } from '../utils/i18n.js';
import { NormalizedTestCase, idempotencyKey } from '../utils/testNotebookUtils.js';
import { JiraProvider } from '../ticketProvider/jiraProvider.js';
import { ExternalTestProviderRoot } from './externalTestProviderRoot.js';
import { XRAY_HTTP_TIMEOUT_MS, XrayClient } from './utils/xrayClient.js';
import type { ExternalTestCredentialMethod, ExternalTestProviderDeclaration, ExternalTestScope, ExternalTestResult, ExternalTestStatus } from './utils/externalTestTypes.js';
import type { CarrierTicketRef, TestCaseRef } from './utils/testCaseTypes.js';

const MAX_TESTS = 100;
const MAX_COVERABLE_ISSUES = 100;
const MAX_RUNS = 100;
const MAX_RUN_PAGES = 50;

const PRIORITY_NAME: Record<number, string> = { 1: 'Highest', 2: 'High', 3: 'Medium' };
/** A host that never answers fails the case instead of hanging it. */
const HTTP_TIMEOUT_MS = XRAY_HTTP_TIMEOUT_MS;
const MODULE_LABEL_PREFIX = 'MODULE:';

/** One mutation creates the Jira issue and its steps. */
const CREATE_TEST_MUTATION = `
mutation CreateTest($testType: UpdateTestTypeInput!, $steps: [CreateStepInput!], $jira: JSON!) {
  createTest(testType: $testType, steps: $steps, jira: $jira) {
    test { issueId jira(fields: ["key"]) }
    warnings
  }
}`.trim();

interface XrayTest {
  issueId: string;
  key: string;
  summary: string;
  ticket?: string;
  suite?: string;
}

/** What a test case update reads from the Jira issue before writing it. */
export interface XrayExistingIssue {
  description?: string;
  labels?: string[];
}

/**
 * Jira / Xray Cloud.
 *
 * Test results (check mode only: Xray stores results but does not run tests):
 * - The tests of a ticket are the Xray tests covering that Jira issue.
 * - A suite is the key of a Test Plan or of a Test Set.
 * - The environment is an Xray Test Environment: only runs of test executions carrying it count.
 * - Settings: XRAY_CLIENT_ID, XRAY_CLIENT_SECRET, XRAY_REGION (or the region of its externalTestProviders
 *   entry), and JIRA_HOST for the links.
 *
 * Test cases: creation goes through Xray GraphQL with the Xray token; search, update and story link
 * go through Jira REST with the credentials of the Jira ticket provider, so Jira is configured once.
 */
export class XrayExternalTestProvider extends ExternalTestProviderRoot {
  public static readonly providerKey = 'xray';
  public static readonly providerLabel = 'Xray Cloud';

  protected xray: XrayClient;
  /** Host of the browse links. Jira REST calls go to `jiraRest().baseUrl`, the API gateway for client credentials. */
  protected jiraHost: string;
  protected projectKey: string | null;
  protected jiraConfigured: boolean;
  private jira: JiraProvider;
  private jiraAccess: { baseUrl: string; headers: Record<string, string> } | null = null;

  /**
   * `config`: the sfdx-hardis configuration, where `jiraHost` may be set instead of JIRA_HOST.
   * `declaration`: its entry of externalTestProviders (region).
   */
  public constructor(config: any = {}, declaration: Partial<ExternalTestProviderDeclaration> = {}) {
    super();
    this.xray = new XrayClient({ region: declaration?.region });
    // Same variables, host normalization and credentials as the Jira ticket provider
    this.jiraHost = JiraProvider.normalizeHost(getEnvVar('JIRA_HOST') || config?.jiraHost);
    this.projectKey = getEnvVar('JIRA_PROJECT_KEY');
    this.jira = new JiraProvider(config ?? {});
    this.jiraConfigured = JiraProvider.isAvailable(config ?? {});
    this.isActive = this.xray.isConfigured();
    this.testCasesActive = this.missingTestCaseSettings().length === 0;
  }

  public getLabel(): string {
    return XrayExternalTestProvider.providerLabel;
  }

  /* Test results ---------------------------------------------------------------------------- */

  public getRequiredEnvVars(): string[] {
    return ['XRAY_CLIENT_ID', 'XRAY_CLIENT_SECRET', 'XRAY_REGION (optional)', 'JIRA_HOST (or jiraHost config, for the links)'];
  }

  public getCredentialMethods(): ExternalTestCredentialMethod[] {
    return [
      {
        id: 'client',
        label: 'API key',
        credentials: [
          { variable: 'XRAY_CLIENT_ID', label: 'Xray client id', secret: false },
          { variable: 'XRAY_CLIENT_SECRET', label: 'Xray client secret' },
        ],
      },
    ];
  }

  public getTokenSource(): string | null {
    return this.isActive ? 'env' : null;
  }

  public async checkPrerequisites(): Promise<void> {
    await this.xray.authenticate();
  }

  public async check(scope: ExternalTestScope): Promise<ExternalTestResult[]> {
    const suiteTests = await this.testsOfSuites(scope.suites);
    // A Test Plan or Test Set not found, or without any test: nothing proves it passed
    const emptySuites: ExternalTestResult[] = scope.suites
      .filter((suite) => !suiteTests.some((test) => test.suite === suite))
      .map((suite) => ({ name: suite, suite, status: 'missing' }));
    const tests = [...(await this.testsOfTickets(scope.tickets)), ...suiteTests];
    if (tests.length === 0) {
      return emptySuites;
    }
    const createdAfter = scope.maxAgeDays ? new Date(Date.now() - scope.maxAgeDays * 86400000) : null;
    const runs = await this.latestRuns(tests.map((test) => test.issueId), createdAfter);
    const environment = scope.environment.name.toLowerCase();
    const results: ExternalTestResult[] = tests.map((test) => {
      const run = runs
        .filter((candidate) => candidate?.test?.issueId === test.issueId)
        .filter((candidate) => (candidate?.testExecution?.testEnvironments || []).some((name: string) => String(name).toLowerCase() === environment))
        .sort((a, b) => String(b.finishedOn || b.startedOn || '').localeCompare(String(a.finishedOn || a.startedOn || '')))[0];
      const name = `${test.key} ${test.summary}`.trim();
      if (!run) {
        return { name, ticket: test.ticket, suite: test.suite, status: 'missing' };
      }
      const executionKey = run.testExecution?.jira?.key;
      return {
        name,
        ticket: test.ticket,
        suite: test.suite,
        status: mapXrayStatus(run.status?.name),
        run: { id: String(run.id), url: executionKey && this.jiraHost ? `${this.jiraHost}/browse/${executionKey}` : undefined },
        finishedAt: run.finishedOn || undefined,
      };
    });
    return [...results, ...emptySuites];
  }

  /* Test cases ------------------------------------------------------------------------------ */

  public getTestCaseRequiredEnvVars(): string[] {
    return [
      'XRAY_CLIENT_ID',
      'XRAY_CLIENT_SECRET',
      'JIRA_HOST (or jiraHost config)',
      'JIRA_PROJECT_KEY',
      'JIRA_EMAIL + JIRA_TOKEN (or JIRA_CLIENT_ID + JIRA_CLIENT_SECRET, or JIRA_PAT)',
      'XRAY_REGION (optional)',
    ];
  }

  /** Authenticate on Xray, then read the Jira project, so wrong Jira credentials refuse the run before any write. */
  public async checkTestCasePrerequisites(): Promise<void> {
    const missing = this.missingTestCaseSettings();
    if (missing.length > 0) {
      throw new SfError(t('testCasesProviderMissingSettings', { label: this.getLabel(), settings: missing.join(', ') }));
    }
    await this.xray.authenticate();
    await this.jiraGet(`/rest/api/2/project/${encodeURIComponent(String(this.projectKey))}`, { fields: 'key' }, `read project ${this.projectKey}`);
  }

  /** Read every carrier ticket up front, so a missing one refuses the run before any test is created. */
  public async prepareTestCases(cases: NormalizedTestCase[]): Promise<void> {
    for (const ticket of new Set(cases.map((testCase) => testCase.ticket))) {
      await this.jiraGet(`/rest/api/2/issue/${encodeURIComponent(ticket)}`, { fields: 'summary' }, `read carrier ticket ${ticket}`);
    }
  }

  public async findTestCaseByKey(key: string): Promise<TestCaseRef | null> {
    const data = await this.jiraGet(
      '/rest/api/3/search/jql',
      { jql: `project = ${_jqlString(String(this.projectKey))} AND labels = ${_jqlString(key)}`, maxResults: 20, fields: 'labels' },
      'search'
    );
    // Each hit is checked against its own labels: accepting the wrong issue would update it
    const issue = (data?.issues ?? []).find((hit: any) => (hit?.fields?.labels ?? []).includes(key));
    return issue ? { id: String(issue.key), url: this.browseUrl(String(issue.key)) } : null;
  }

  public async createTestCase(testCase: NormalizedTestCase): Promise<TestCaseRef> {
    const data = await this.xray.graphql({
      query: CREATE_TEST_MUTATION,
      variables: XrayExternalTestProvider.buildVariables(testCase, String(this.projectKey)),
    });
    const test = data?.createTest?.test;
    if (!test) {
      throw new SfError(t('testCasesXrayNoTestPayload'));
    }
    const key = test.jira?.key ?? test.issueId;
    return { id: String(key), url: this.browseUrl(String(key)) };
  }

  /**
   * Updates the Jira fields of an existing test, read first so the description blocks and the
   * labels the notebook does not own are kept. The steps are not updated: they live on the Xray
   * side, and the mutation that writes them is `createTest`, with no update counterpart.
   */
  public async updateTestCase(ref: TestCaseRef, testCase: NormalizedTestCase): Promise<TestCaseRef> {
    const current = await this.jiraGet(`/rest/api/2/issue/${encodeURIComponent(ref.id)}`, { fields: 'description,labels' }, `read ${ref.id}`);
    const existing: XrayExistingIssue = {
      description: typeof current?.fields?.description === 'string' ? current.fields.description : '',
      labels: Array.isArray(current?.fields?.labels) ? current.fields.labels : [],
    };
    const access = await this.jiraRest();
    try {
      await httpPut(`${access.baseUrl}/rest/api/2/issue/${encodeURIComponent(ref.id)}`, XrayExternalTestProvider.buildUpdateBody(testCase, existing), {
        headers: access.headers,
        timeout: HTTP_TIMEOUT_MS,
      });
    } catch (e) {
      throw new SfError(t('testCasesJiraCallFailed', { action: `update ${ref.id}`, message: ExternalTestProviderRoot.describeHttpError(e) }));
    }
    return { id: ref.id, url: this.browseUrl(ref.id) };
  }

  /** Link through Jira REST (link type "Test"), not through Xray. */
  public async linkTestCaseToStory(ref: TestCaseRef, storyId: string): Promise<void> {
    const access = await this.jiraRest();
    try {
      await httpPost(
        `${access.baseUrl}/rest/api/3/issueLink`,
        { type: { name: 'Test' }, inwardIssue: { key: ref.id }, outwardIssue: { key: String(storyId) } },
        { headers: access.headers, timeout: HTTP_TIMEOUT_MS }
      );
    } catch (e) {
      throw new SfError(t('testCasesJiraCallFailed', { action: `link ${ref.id} to ${storyId}`, message: ExternalTestProviderRoot.describeHttpError(e) }));
    }
  }

  /** The carrier is a Jira issue, whatever the shape of its key. */
  public carrierTicketRef(ticket: string): CarrierTicketRef {
    return { ticketId: ticket, ticketProviderKey: 'jira' };
  }

  public static buildVariables(testCase: NormalizedTestCase, projectKey: string): any {
    return {
      testType: { name: 'Manual' },
      steps: (testCase.steps || []).map((step) => ({ action: step.action, result: step.expected })),
      jira: {
        fields: {
          summary: testCase.title,
          description: ExternalTestProviderRoot.buildPlainDescription(testCase),
          project: { key: projectKey },
          priority: { name: PRIORITY_NAME[testCase.priority ?? 2] },
          labels: XrayExternalTestProvider.buildLabels(testCase),
        },
      },
    };
  }

  /**
   * Body of the Jira update. Labels are added, never replaced, so labels set by hand stay, except
   * the MODULE label of a module the notebook renamed. The description keeps the blocks of the
   * fields the notebook has no column for, and the priority is only sent when the notebook has
   * that column. REST API v2 is used because v3 only accepts an Atlassian Document Format description.
   */
  public static buildUpdateBody(testCase: NormalizedTestCase, existing: XrayExistingIssue = {}): any {
    const fields: Record<string, any> = {
      summary: testCase.title,
      description: ExternalTestProviderRoot.buildPlainDescription(testCase, existing.description ?? ''),
    };
    if (testCase.priority !== undefined) {
      fields.priority = { name: PRIORITY_NAME[testCase.priority] };
    }
    const labels: Array<Record<string, string>> = XrayExternalTestProvider.buildLabels(testCase).map((label) => ({ add: label }));
    if (testCase.module !== undefined) {
      const current = _moduleLabel(testCase.module);
      for (const label of existing.labels ?? []) {
        if (label.startsWith(MODULE_LABEL_PREFIX) && label !== current) {
          labels.push({ remove: label });
        }
      }
    }
    return { fields, update: { labels } };
  }

  /** Labels a new test gets: the idempotency key and the module. */
  public static buildLabels(testCase: NormalizedTestCase): string[] {
    return [idempotencyKey(testCase.id), _moduleLabel(testCase.module)].filter(Boolean);
  }

  /* Test results ---------------------------------------------------------------------------- */

  protected getGateFieldDescriptions(): Record<string, string> {
    return {
      suites: 'Xray Test Plan or Test Set keys.',
      environment: 'Xray test environment. Default: externalTestEnvironment of the branch config of the org, then <projectName>_<branch>.',
    };
  }

  private async testsOfTickets(tickets: string[]): Promise<XrayTest[]> {
    const tests: XrayTest[] = [];
    // getCoverableIssues returns at most 100 issues per call: a promotion can carry more tickets
    for (let start = 0; start < tickets.length; start += MAX_COVERABLE_ISSUES) {
      const batch = tickets.slice(start, start + MAX_COVERABLE_ISSUES);
      const data = await this.xray.graphql({
        query: `query CoveringTests($jql: String!, $limit: Int!) {
  getCoverableIssues(jql: $jql, limit: $limit) {
    results { jira(fields: ["key"]) tests(limit: ${MAX_TESTS}) { results { issueId jira(fields: ["key", "summary"]) } } }
  }
}`,
        variables: { jql: `key in (${batch.map(_jqlString).join(', ')})`, limit: batch.length },
      });
      for (const issue of data?.getCoverableIssues?.results || []) {
        for (const test of issue?.tests?.results || []) {
          tests.push({ issueId: String(test.issueId), key: test.jira?.key || '', summary: test.jira?.summary || '', ticket: issue?.jira?.key });
        }
      }
    }
    return tests;
  }

  private async testsOfSuites(suites: string[]): Promise<XrayTest[]> {
    const tests: XrayTest[] = [];
    for (const suite of suites) {
      const testsField = `tests(limit: ${MAX_TESTS}) { results { issueId jira(fields: ["key", "summary"]) } }`;
      const data = await this.xray.graphql({
        query: `query SuiteTests($jql: String!) {
  getTestPlans(jql: $jql, limit: 1) { results { ${testsField} } }
  getTestSets(jql: $jql, limit: 1) { results { ${testsField} } }
}`,
        variables: { jql: `key = ${_jqlString(suite)}` },
      });
      const container = data?.getTestPlans?.results?.[0] || data?.getTestSets?.results?.[0];
      for (const test of container?.tests?.results || []) {
        tests.push({ issueId: String(test.issueId), key: test.jira?.key || '', summary: test.jira?.summary || '', suite });
      }
    }
    return tests;
  }

  // Every run of the tests, page by page: runs of other environments and older runs share the
  // pages, so one page would leave tests without their latest run on the environment (missing)
  private async latestRuns(testIssueIds: string[], createdAfter: Date | null): Promise<any[]> {
    const runs: any[] = [];
    for (let page = 0; page < MAX_RUN_PAGES; page++) {
      const data = await this.xray.graphql({
        query: `query LatestRuns($testIssueIds: [String], $modifiedSince: String, $limit: Int!, $start: Int) {
  getTestRuns(testIssueIds: $testIssueIds, modifiedSince: $modifiedSince, limit: $limit, start: $start) {
    total
    results { id status { name } startedOn finishedOn test { issueId } testExecution { issueId testEnvironments jira(fields: ["key"]) } }
  }
}`,
        variables: { testIssueIds, modifiedSince: createdAfter ? createdAfter.toISOString() : undefined, limit: MAX_RUNS, start: page * MAX_RUNS },
      });
      const results: any[] = data?.getTestRuns?.results || [];
      runs.push(...results);
      const total = Number(data?.getTestRuns?.total);
      if (results.length < MAX_RUNS || (Number.isFinite(total) && runs.length >= total)) {
        break;
      }
    }
    return runs;
  }

  /* Test cases ------------------------------------------------------------------------------ */

  private missingTestCaseSettings(): string[] {
    const settings: Array<[string, unknown]> = [
      ['XRAY_CLIENT_ID', this.xray.clientId],
      ['XRAY_CLIENT_SECRET', this.xray.clientSecret],
      ['JIRA_HOST', this.jiraHost],
      ['JIRA_PROJECT_KEY', this.projectKey],
      ['JIRA_EMAIL + JIRA_TOKEN (or JIRA_CLIENT_ID + JIRA_CLIENT_SECRET, or JIRA_PAT)', this.jiraConfigured],
    ];
    return settings.filter(([, value]) => !value).map(([name]) => name);
  }

  /** GET on Jira REST, any failure named with `action`. */
  private async jiraGet(pathname: string, params: Record<string, any>, action: string): Promise<any> {
    const access = await this.jiraRest();
    try {
      const response = await httpGet(`${access.baseUrl}${pathname}`, { params, headers: access.headers, timeout: HTTP_TIMEOUT_MS });
      return response.data;
    } catch (e) {
      throw new SfError(t('testCasesJiraCallFailed', { action, message: ExternalTestProviderRoot.describeHttpError(e) }));
    }
  }

  /** Base URL and headers of the Jira credentials, resolved once per run. */
  private async jiraRest(): Promise<{ baseUrl: string; headers: Record<string, string> }> {
    if (!this.jiraAccess) {
      let access: Awaited<ReturnType<JiraProvider['getRestAccess']>>;
      try {
        access = await this.jira.getRestAccess();
      } catch (e) {
        throw new SfError(t('testCasesJiraCallFailed', { action: 'authenticate', message: ExternalTestProviderRoot.describeHttpError(e) }));
      }
      if (!access) {
        throw new SfError(t('testCasesProviderMissingSettings', { label: this.getLabel(), settings: this.missingTestCaseSettings().join(', ') }));
      }
      this.jiraAccess = { baseUrl: access.baseUrl.replace(/\/+$/, ''), headers: { ...access.headers, 'Content-Type': 'application/json' } };
    }
    return this.jiraAccess;
  }

  private browseUrl(key: string): string {
    return `${this.jiraHost}/browse/${key}`;
  }
}

export function mapXrayStatus(status: string | undefined): ExternalTestStatus {
  const value = String(status || '').toUpperCase();
  if (value === 'PASSED' || value === 'PASS') {
    return 'passed';
  }
  if (value === 'EXECUTING') {
    return 'running';
  }
  if (value === 'TODO') {
    return 'missing';
  }
  return 'failed';
}

/** A value inside a JQL double quoted string. */
function _jqlString(value: string): string {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Spaces become underscores: a Jira label cannot hold a space. */
function _moduleLabel(module: string | undefined): string {
  return module ? `${MODULE_LABEL_PREFIX}${module.replace(/\s+/g, '_')}` : '';
}
