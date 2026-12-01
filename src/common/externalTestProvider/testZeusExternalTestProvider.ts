import { SfError } from '@salesforce/core';
import { getEnvVar } from '../../config/index.js';
import { httpGet, httpPost } from '../utils/httpUtils.js';
import { t } from '../utils/i18n.js';
import { ExternalTestProviderRoot } from './externalTestProviderRoot.js';
import type { ExternalTestCredentialMethod, ExternalTestGateField, ExternalTestProviderDeclaration, ExternalTestRunRef, ExternalTestScope, ExternalTestStartResult, ExternalTestResult, ExternalTestStatus } from './utils/externalTestTypes.js';

const DEFAULT_BASE_URL = 'https://pb.prod.testzeus.app';
const DEFAULT_APP_URL = 'https://prod.testzeus.app';
const HTTP_TIMEOUT_MS = 60000;
const PAGE_SIZE = 200;
const GROUP_RUN_PREFIX = 'group:';
const SUITE_RUN_PREFIX = 'suite-run:';
const FINAL_RUN_STATUSES = ['completed', 'failed', 'cancelled', 'error', 'crashed'];

interface TestZeusSession {
  headers: Record<string, string>;
  userId: string;
  tenantId: string;
}

interface TestZeusTest {
  id: string;
  name: string;
  ticket?: string;
}

/**
 * TestZeus (https://testzeus.com), through its REST API (a PocketBase server).
 *
 * - The tests of a ticket are the tests carrying a tag whose name or value is the ticket key.
 * - A suite is a TestZeus test suite, by name or id.
 * - The environment of a gate is a TestZeus environment, by name or id. It holds the org URL and
 *   the credentials of the test user: sfdx-hardis never reads nor writes it.
 *
 * Auth: TESTZEUS_TOKEN, or TESTZEUS_EMAIL and TESTZEUS_PASSWORD while TestZeus has no API tokens (CI/CD
 * variables, or the VS Code secret storage). The URLs are settings of its declaration in
 * externalTestProviders; TESTZEUS_BASE_URL and TESTZEUS_APP_URL override them.
 */
export class TestZeusExternalTestProvider extends ExternalTestProviderRoot {
  public static readonly providerKey = 'testzeus';
  public static readonly providerLabel = 'TestZeus';
  /** Delay between two status reads while waiting, lowered by unit tests. */
  public static pollIntervalMs = 30000;

  private baseUrl: string;
  private appUrl: string;
  private token: string | null;
  private email: string | null;
  private password: string | null;
  private session: TestZeusSession | null = null;
  private environmentIds = new Map<string, string>();

  /** `declaration`: its entry of externalTestProviders. A CI/CD variable wins over a setting written there. */
  public constructor(declaration: Partial<ExternalTestProviderDeclaration> = {}) {
    super();
    this.baseUrl = (getEnvVar('TESTZEUS_BASE_URL') || declaration.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.appUrl = (getEnvVar('TESTZEUS_APP_URL') || declaration.appUrl || DEFAULT_APP_URL).replace(/\/+$/, '');
    this.token = getEnvVar('TESTZEUS_TOKEN');
    this.email = getEnvVar('TESTZEUS_EMAIL');
    this.password = getEnvVar('TESTZEUS_PASSWORD');
    this.isActive = Boolean(this.token || (this.email && this.password));
  }

  public getLabel(): string {
    return TestZeusExternalTestProvider.providerLabel;
  }

  public getRequiredEnvVars(): string[] {
    return ['TESTZEUS_TOKEN (or TESTZEUS_EMAIL + TESTZEUS_PASSWORD)'];
  }

  // TestZeus gives no API token yet, only the one of a signed-in session: the email and password first
  public getCredentialMethods(): ExternalTestCredentialMethod[] {
    return [
      {
        id: 'password',
        label: 'Email and password',
        credentials: [
          { variable: 'TESTZEUS_EMAIL', label: 'TestZeus email', secret: false },
          { variable: 'TESTZEUS_PASSWORD', label: 'TestZeus password' },
        ],
      },
      { id: 'token', label: 'Token', credentials: [{ variable: 'TESTZEUS_TOKEN', label: 'TestZeus token' }] },
    ];
  }

  // TestZeus has no page dedicated to tokens: its application, where the user signs in
  public getCredentialsUrl(): string | null {
    return this.appUrl;
  }

  public supportsRun(): boolean {
    return true;
  }

  public getTokenSource(): string | null {
    return this.isActive ? 'env' : null;
  }

  /** TestZeus names: lowercase letters, digits and underscores, starting with a letter (Helios-CRM, release/uat: helios_crm_release_uat). */
  public getDefaultEnvironmentName(projectName: string | undefined | null, branch: string): string {
    const name = super
      .getDefaultEnvironmentName(projectName, branch)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    return /^[a-z]/.test(name) ? name : `env_${name}`;
  }

  public async checkPrerequisites(): Promise<void> {
    await this.getSession();
  }

  public async check(scope: ExternalTestScope): Promise<ExternalTestResult[]> {
    const environmentId = await this.resolveEnvironmentId(scope.environment.name);
    const createdAfter = scope.maxAgeDays ? new Date(Date.now() - scope.maxAgeDays * 86400000) : null;
    const results: ExternalTestResult[] = [];
    for (const test of await this.listTestsOfTickets(scope.tickets)) {
      const runs = await this.list(
        'test_runs',
        this.and([`test = ${quote(test.id)}`, `environment = ${quote(environmentId)}`, this.createdAfterFilter(createdAfter)]),
        { sort: '-created', perPage: 1, maxPages: 1 }
      );
      results.push(runs.length > 0 ? this.toTestResult(runs[0], test) : { name: test.name, ticket: test.ticket, status: 'missing' });
    }
    for (const suiteRef of scope.suites) {
      const suite = await this.getSuite(suiteRef);
      const suiteRuns = await this.list(
        'test_suite_runs',
        this.and([`test_suite = ${quote(suite.id)}`, `environment = ${quote(environmentId)}`, this.createdAfterFilter(createdAfter)]),
        { sort: '-created', perPage: 1, maxPages: 1 }
      );
      results.push(suiteRuns.length > 0 ? await this.toSuiteResult(suiteRuns[0], suiteRef) : { name: suiteRef, suite: suiteRef, status: 'missing' });
    }
    return results;
  }

  public async startRun(scope: ExternalTestScope): Promise<ExternalTestStartResult> {
    const session = await this.getSession();
    const environmentId = await this.resolveEnvironmentId(scope.environment.name);
    const runs: ExternalTestRunRef[] = [];
    const tests = await this.listTestsOfTickets(scope.tickets);
    if (tests.length > 0) {
      const group = await this.post('test_run_group', {
        name: entityName(`sfdx_hardis_${scope.gate.id}`),
        execution_mode: 'lenient',
        status: 'pending',
        test_ids: tests.map((test) => test.id),
        environment: environmentId,
        tenant: session.tenantId,
        created_by: session.userId,
        modified_by: session.userId,
      });
      // TestZeus has no page for a run group: link to its list of test runs
      runs.push({ id: `${GROUP_RUN_PREFIX}${group.id}`, url: `${this.appUrl}/test-runs`, label: `${tests.length} test(s)` });
    }
    for (const suiteRef of scope.suites) {
      const suite = await this.getSuite(suiteRef);
      const usernameInput = scope.gate.parameters?.usernameInput;
      const suiteRun = await this.post('test_suite_runs', {
        name: entityName(`sfdx_hardis_${suite.name || suiteRef}`),
        display_name: `sfdx-hardis ${scope.gate.label || scope.gate.id}`,
        test_suite: suite.id,
        status: 'pending',
        created_by: session.userId,
        modified_by: session.userId,
        execution_mode: 'lenient',
        is_deleted: false,
        workflow_snapshot: suite.workflow_definition,
        // The test user is a plain value, and only sent when the suite declares an input for it
        input_values: usernameInput && scope.environment.username ? { [usernameInput]: scope.environment.username } : {},
        context_store: {},
        node_statuses: {},
        metadata: {},
        environment: environmentId,
        tenant: session.tenantId,
      });
      runs.push({ id: `${SUITE_RUN_PREFIX}${suiteRun.id}`, url: `${this.appUrl}/test-suite-runs/${suiteRun.id}`, label: suite.display_name || suite.name || suiteRef });
    }
    return { runs };
  }

  public async waitForRuns(scope: ExternalTestScope, runs: ExternalTestRunRef[], timeoutMinutes: number): Promise<ExternalTestResult[]> {
    const deadline = Date.now() + timeoutMinutes * 60000;
    const results: ExternalTestResult[] = [];
    // The ticket of each test, so a result says which ticket it proves
    const ticketOfTest = new Map((await this.listTestsOfTickets(scope.tickets)).map((test) => [test.id, test.ticket]));
    for (const run of runs) {
      const [collection, id] = run.id.startsWith(SUITE_RUN_PREFIX)
        ? ['test_suite_runs', run.id.slice(SUITE_RUN_PREFIX.length)]
        : ['test_run_group', run.id.slice(GROUP_RUN_PREFIX.length)];
      let record = await this.getRecord(collection, id);
      while (!FINAL_RUN_STATUSES.includes(String(record.status || '').toLowerCase()) && Date.now() < deadline) {
        await sleep(TestZeusExternalTestProvider.pollIntervalMs);
        record = await this.getRecord(collection, id);
      }
      const ended = FINAL_RUN_STATUSES.includes(String(record.status || '').toLowerCase());
      if (collection === 'test_suite_runs') {
        const result = await this.toSuiteResult(record, run.label || id);
        results.push(ended ? result : { ...result, status: 'running', message: t('externalTestTimeout', { label: scope.gate.label || scope.gate.id, minutes: timeoutMinutes }) });
        continue;
      }
      const groupRuns = await this.list('test_runs', `test_run_group = ${quote(id)}`, { sort: 'created', expand: 'test' });
      for (const testRun of groupRuns) {
        const test = testRun.expand?.test;
        const result = this.toTestResult(testRun, { id: testRun.test, name: test?.display_name || test?.name || testRun.name || testRun.id, ticket: ticketOfTest.get(testRun.test) });
        results.push(ended || result.status !== 'running' ? result : { ...result, message: t('externalTestTimeout', { label: scope.gate.label || scope.gate.id, minutes: timeoutMinutes }) });
      }
    }
    return results;
  }

  // The input of a test suite that receives the test user
  protected getGateParameterFields(): ExternalTestGateField[] {
    return [
      {
        key: 'parameters.usernameInput',
        group: 'advanced',
        kind: 'text',
        label: 'Username input',
        description: 'Name of the input of the TestZeus test suite that receives the external test username.',
        showWhen: { key: 'scope', values: ['suites'] },
      },
    ];
  }

  protected getGateFieldDescriptions(): Record<string, string> {
    return {
      suites: 'TestZeus test suites, by name or id.',
      tickets: 'Ticket keys: the TestZeus tests tagged with one of them are used, instead of the tickets of the deployment.',
      environment: 'TestZeus environment, by name or id. Default: externalTestEnvironment of the branch config of the org, then <projectName>_<branch> in lowercase.',
    };
  }

  private async listTestsOfTickets(tickets: string[]): Promise<TestZeusTest[]> {
    if (tickets.length === 0) {
      return [];
    }
    const tags = await this.list('tags', this.or(tickets.flatMap((ticket) => [`name = ${quote(ticket)}`, `value = ${quote(ticket)}`])));
    const testsById = new Map<string, TestZeusTest>();
    for (const tag of tags) {
      const ticket = tickets.find((candidate) => candidate === tag.name) || tickets.find((candidate) => candidate === tag.value);
      // `tags` holds the tag ids as a list, not a relation: "~" (contains) matches, "?=" never does
      const tests = await this.list('tests', this.and([`tags ~ ${quote(tag.id)}`, 'is_deleted != true']));
      for (const test of tests) {
        if (!testsById.has(test.id)) {
          testsById.set(test.id, { id: test.id, name: test.display_name || test.name || test.id, ticket });
        }
      }
    }
    return [...testsById.values()];
  }

  private toTestResult(testRun: any, test: TestZeusTest): ExternalTestResult {
    const durationSeconds = durationSecondsOf(testRun.start_time, testRun.end_time);
    return {
      name: test.name,
      ticket: test.ticket,
      status: mapTestRunStatus(testRun.status, testRun.test_status),
      run: { id: testRun.id, url: `${this.appUrl}/test-runs/${testRun.id}` },
      finishedAt: testRun.end_time || testRun.updated || undefined,
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    };
  }

  /**
   * A completed suite run says nothing about its tests: their verdicts are on the test runs it
   * started, listed as its children so the results keep what the suite ran.
   */
  private async toSuiteResult(suiteRun: any, suiteRef: string): Promise<ExternalTestResult> {
    const testRuns = String(suiteRun.status || '').toLowerCase() === 'completed' ? await this.list('test_runs', `test_suite_run = ${quote(suiteRun.id)}`, { sort: 'created', expand: 'test' }) : [];
    const children = testRuns.map((testRun) => {
      const test = testRun.expand?.test;
      return { ...this.toTestResult(testRun, { id: testRun.test, name: test?.display_name || test?.name || testRun.name || testRun.id }), suite: suiteRef };
    });
    const durationSeconds = durationSecondsOf(suiteRun.start_time, suiteRun.end_time);
    return {
      name: suiteRef,
      suite: suiteRef,
      status: mapSuiteRunStatus(suiteRun.status, testRuns),
      run: { id: suiteRun.id, url: `${this.appUrl}/test-suite-runs/${suiteRun.id}` },
      finishedAt: suiteRun.end_time || suiteRun.updated || undefined,
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      ...(children.length > 0 ? { children } : {}),
    };
  }

  private async resolveEnvironmentId(nameOrId: string): Promise<string> {
    if (!this.environmentIds.has(nameOrId)) {
      const environments = await this.list('environment', this.or([`id = ${quote(nameOrId)}`, `name = ${quote(nameOrId)}`]), { perPage: 1, maxPages: 1 });
      if (environments.length === 0) {
        throw new SfError(t('externalTestEnvironmentNotFound', { label: this.getLabel(), environment: nameOrId }));
      }
      this.environmentIds.set(nameOrId, environments[0].id);
    }
    return this.environmentIds.get(nameOrId)!;
  }

  private async getSuite(nameOrId: string): Promise<any> {
    const suites = await this.list('test_suites', this.or([`id = ${quote(nameOrId)}`, `name = ${quote(nameOrId)}`]), { perPage: 1, maxPages: 1 });
    if (suites.length === 0) {
      throw new SfError(t('externalTestSuiteNotFound', { label: this.getLabel(), suite: nameOrId }));
    }
    return suites[0];
  }

  private async getSession(): Promise<TestZeusSession> {
    if (this.session) {
      return this.session;
    }
    if (!this.isActive) {
      throw new SfError(t('externalTestProviderNotConfigured', { label: this.getLabel(), vars: this.getRequiredEnvVars().join(', ') }));
    }
    let data: any;
    try {
      const response = this.token
        // auth-refresh returns the user record, which carries the tenant
        ? await httpPost(`${this.baseUrl}/api/collections/users/auth-refresh`, {}, { headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }, timeout: HTTP_TIMEOUT_MS })
        : await httpPost(`${this.baseUrl}/api/collections/users/auth-with-password`, { identity: this.email, password: this.password }, { headers: { 'Content-Type': 'application/json' }, timeout: HTTP_TIMEOUT_MS });
      data = response.data;
    } catch (e) {
      throw new SfError(t('externalTestProviderCallFailed', { label: this.getLabel(), action: 'authenticate', message: ExternalTestProviderRoot.describeHttpError(e) }));
    }
    if (!data?.token) {
      throw new SfError(t('externalTestProviderCallFailed', { label: this.getLabel(), action: 'authenticate', message: 'no token returned' }));
    }
    this.session = {
      headers: { Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json' },
      userId: data.record?.id || '',
      tenantId: data.record?.tenant || '',
    };
    return this.session;
  }

  private async list(collection: string, filter: string, options: { sort?: string; perPage?: number; maxPages?: number; expand?: string } = {}): Promise<any[]> {
    const session = await this.getSession();
    const items: any[] = [];
    const perPage = options.perPage || PAGE_SIZE;
    for (let page = 1; page <= (options.maxPages || 50); page++) {
      let data: any;
      try {
        const response = await httpGet(`${this.baseUrl}/api/collections/${collection}/records`, {
          params: { filter, sort: options.sort, perPage, page, expand: options.expand, skipTotal: 1 },
          headers: session.headers,
          timeout: HTTP_TIMEOUT_MS,
        });
        data = response.data;
      } catch (e) {
        throw new SfError(t('externalTestProviderCallFailed', { label: this.getLabel(), action: `list ${collection}`, message: ExternalTestProviderRoot.describeHttpError(e) }));
      }
      const pageItems = Array.isArray(data?.items) ? data.items : [];
      items.push(...pageItems);
      if (pageItems.length < perPage) {
        break;
      }
    }
    return items;
  }

  private async getRecord(collection: string, id: string): Promise<any> {
    const session = await this.getSession();
    try {
      const response = await httpGet(`${this.baseUrl}/api/collections/${collection}/records/${encodeURIComponent(id)}`, { headers: session.headers, timeout: HTTP_TIMEOUT_MS });
      return response.data;
    } catch (e) {
      throw new SfError(t('externalTestProviderCallFailed', { label: this.getLabel(), action: `read ${collection} ${id}`, message: ExternalTestProviderRoot.describeHttpError(e) }));
    }
  }

  private async post(collection: string, body: Record<string, any>): Promise<any> {
    const session = await this.getSession();
    try {
      const response = await httpPost(`${this.baseUrl}/api/collections/${collection}/records`, body, { headers: session.headers, timeout: HTTP_TIMEOUT_MS });
      return response.data;
    } catch (e) {
      throw new SfError(t('externalTestProviderCallFailed', { label: this.getLabel(), action: `create ${collection}`, message: ExternalTestProviderRoot.describeHttpError(e) }));
    }
  }

  private createdAfterFilter(date: Date | null): string {
    // PocketBase compares dates as "YYYY-MM-DD HH:MM:SS.sssZ"
    return date ? `created >= ${quote(date.toISOString().replace('T', ' '))}` : '';
  }

  private and(conditions: string[]): string {
    return conditions.filter(Boolean).map((condition) => `(${condition})`).join(' && ');
  }

  private or(conditions: string[]): string {
    return conditions.filter(Boolean).map((condition) => `(${condition})`).join(' || ');
  }
}

/** A run of one test: test_status says the verdict, status says where the run is. */
export function mapTestRunStatus(status: string | undefined, testStatus: string | undefined): ExternalTestStatus {
  const verdict = String(testStatus || '').toLowerCase();
  const state = String(status || '').toLowerCase();
  if (verdict === 'pass') {
    return 'passed';
  }
  if (verdict === 'fail' || verdict === 'error') {
    return 'failed';
  }
  if (verdict === 'skip') {
    return 'skipped';
  }
  if (['failed', 'crashed', 'cancelled', 'error'].includes(state)) {
    return 'failed';
  }
  if (state === 'completed') {
    // Completed without a verdict: nothing proves the test passed
    return 'failed';
  }
  return 'running';
}

/**
 * Status of a suite run. Once completed, the verdict of the test runs it started: one that did not pass
 * fails the suite, and a suite with no test run is not proven green.
 */
export function mapSuiteRunStatus(status: string | undefined, testRuns: Array<{ status?: string; test_status?: string }> = []): ExternalTestStatus {
  const state = String(status || '').toLowerCase();
  if (state === 'completed') {
    const verdicts = testRuns.map((testRun) => mapTestRunStatus(testRun.status, testRun.test_status));
    if (verdicts.length === 0 || verdicts.includes('failed')) {
      return 'failed';
    }
    if (verdicts.includes('running')) {
      return 'running';
    }
    return verdicts.includes('passed') ? 'passed' : 'skipped';
  }
  if (['failed', 'crashed', 'cancelled', 'error'].includes(state)) {
    return 'failed';
  }
  return 'running';
}

/** Seconds between two dates of a run, when both are given and in order. */
function durationSecondsOf(start: string | undefined, end: string | undefined): number | undefined {
  const startTime = start ? Date.parse(start) : NaN;
  const endTime = end ? Date.parse(end) : NaN;
  if (Number.isNaN(startTime) || Number.isNaN(endTime) || endTime < startTime) {
    return undefined;
  }
  return Math.round((endTime - startTime) / 1000);
}

/** A value inside a PocketBase filter, double quoted. */
function quote(value: string): string {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** TestZeus entity names: lowercase letters, digits and underscores, starting with a letter. */
function entityName(base: string): string {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const cleaned = `${base}_${stamp}`.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_');
  return /^[a-z]/.test(cleaned) ? cleaned : `t_${cleaned}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
