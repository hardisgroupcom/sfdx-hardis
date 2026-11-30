import { getEnvVar } from '../../config/index.js';
import { XrayClient } from '../testManagementProvider/utils/xrayClient.js';
import { JiraProvider } from '../ticketProvider/jiraProvider.js';
import { TestRunProviderRoot } from './testRunProviderRoot.js';
import type { TestRunProviderDeclaration, TestRunScope, TestRunTestResult, TestRunTestStatus } from './utils/testRunTypes.js';

const MAX_TESTS = 100;
const MAX_RUNS = 100;
const MAX_RUN_PAGES = 50;

interface XrayTest {
  issueId: string;
  key: string;
  summary: string;
  ticket?: string;
  suite?: string;
}

/**
 * Xray Cloud test executions. Xray stores results but does not run tests: check mode only.
 *
 * - The tests of a ticket are the Xray tests covering that Jira issue.
 * - A suite is the key of a Test Plan or of a Test Set.
 * - The environment is an Xray Test Environment: only runs of test executions carrying it count.
 *
 * Same settings as the test case upsert: XRAY_CLIENT_ID, XRAY_CLIENT_SECRET, XRAY_REGION, and JIRA_HOST for the links.
 */
export class XrayTestRunProvider extends TestRunProviderRoot {
  public static readonly providerKey = 'xray';
  public static readonly providerLabel = 'Xray';

  private xray: XrayClient;
  private jiraHost: string;

  /** `declaration`: its entry of testRunProviders (region). `config`: the project config (jiraHost). */
  public constructor(config: any = {}, declaration: Partial<TestRunProviderDeclaration> = {}) {
    super();
    this.xray = new XrayClient({ region: declaration.region });
    this.jiraHost = JiraProvider.normalizeHost(getEnvVar('JIRA_HOST') || config?.jiraHost);
    this.isActive = this.xray.isConfigured();
  }

  public getLabel(): string {
    return XrayTestRunProvider.providerLabel;
  }

  public getRequiredEnvVars(): string[] {
    return ['XRAY_CLIENT_ID', 'XRAY_CLIENT_SECRET', 'XRAY_REGION (optional)', 'JIRA_HOST (or jiraHost config, for the links)'];
  }

  public getTokenSource(): string | null {
    return this.isActive ? 'env' : null;
  }

  public async checkPrerequisites(): Promise<void> {
    await this.xray.authenticate();
  }

  public async check(scope: TestRunScope): Promise<TestRunTestResult[]> {
    const tests = [...(await this.testsOfTickets(scope.tickets)), ...(await this.testsOfSuites(scope.suites))];
    if (tests.length === 0) {
      return [];
    }
    const createdAfter = scope.maxAgeDays ? new Date(Date.now() - scope.maxAgeDays * 86400000) : null;
    const runs = await this.latestRuns(tests.map((test) => test.issueId), createdAfter);
    const environment = scope.environment.name.toLowerCase();
    return tests.map((test) => {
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
  }

  private async testsOfTickets(tickets: string[]): Promise<XrayTest[]> {
    if (tickets.length === 0) {
      return [];
    }
    const data = await this.xray.graphql({
      query: `query CoveringTests($jql: String!, $limit: Int!) {
  getCoverableIssues(jql: $jql, limit: $limit) {
    results { jira(fields: ["key"]) tests(limit: ${MAX_TESTS}) { results { issueId jira(fields: ["key", "summary"]) } } }
  }
}`,
      variables: { jql: `key in (${tickets.map(jqlString).join(', ')})`, limit: tickets.length },
    });
    const tests: XrayTest[] = [];
    for (const issue of data?.getCoverableIssues?.results || []) {
      for (const test of issue?.tests?.results || []) {
        tests.push({ issueId: String(test.issueId), key: test.jira?.key || '', summary: test.jira?.summary || '', ticket: issue?.jira?.key });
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
        variables: { jql: `key = ${jqlString(suite)}` },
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
}

export function mapXrayStatus(status: string | undefined): TestRunTestStatus {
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
function jqlString(value: string): string {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
