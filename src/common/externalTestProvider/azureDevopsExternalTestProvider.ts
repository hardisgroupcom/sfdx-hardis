/* jscpd:ignore-start */
import * as azdev from 'azure-devops-node-api';
import type { ITestApi } from 'azure-devops-node-api/TestApi.js';
import type { IWorkItemTrackingApi } from 'azure-devops-node-api/WorkItemTrackingApi.js';
import { JsonPatchDocument } from 'azure-devops-node-api/interfaces/common/VSSInterfaces.js';
import { WorkItemErrorPolicy, WorkItemExpand } from 'azure-devops-node-api/interfaces/WorkItemTrackingInterfaces.js';
import { SfError } from '@salesforce/core';
import { t, tEn } from '../utils/i18n.js';
import { NormalizedTestCase, TestCaseStep, idempotencyKey } from '../utils/testNotebookUtils.js';
import { ExternalTestProviderRoot } from './externalTestProviderRoot.js';
import { AZURE_DEVOPS_TEST_REQUIRED_ENV_VARS, AzureDevopsTestSettings, isAzureDevopsTestConfigured, readAzureDevopsTestSettings } from './utils/azureDevopsTestSettings.js';
import type { ExternalTestScope, ExternalTestResult, ExternalTestStatus } from './utils/externalTestTypes.js';
import type { CarrierTicketRef, TestCaseRef } from './utils/testCaseTypes.js';
/* jscpd:ignore-end */

const TESTED_BY_RELATION = 'Microsoft.VSTS.Common.TestedBy-Forward';
const WORK_ITEM_TYPE = 'Test Case';

export interface AzureTestPlansApis {
  test: ITestApi;
  workItems: IWorkItemTrackingApi;
}

/** Area, iteration and assignee a created test case inherits from the story it tests. */
export interface CarrierContext {
  areaPath: string | null;
  iterationPath: string | null;
  assignedTo: string | null;
}

/**
 * `Microsoft.VSTS.TCM.Steps` stores HTML as an XML escaped string: the step text is HTML escaped,
 * then the DIV/P fragment is escaped again, so `Enter <Account Name>` stays text.
 *
 * Step ids start at 2 and `last` is steps + 1, as Azure DevOps writes them. A step with an
 * expected result is a ValidateStep.
 */
export function azureDevopsStepsXml(steps: TestCaseStep[] | undefined): string {
  const list = (Array.isArray(steps) ? steps : []).filter((step) => step && (step.action || step.expected));
  if (list.length === 0) {
    return '<steps id="0" last="1"></steps>';
  }
  const wrap = (text: string): string => _htmlEscape(`<DIV><P>${_htmlEscape(text)}</P></DIV>`);
  const parts = [`<steps id="0" last="${list.length + 1}">`];
  list.forEach((step, i) => {
    const expected = _oneLine(step.expected);
    parts.push(
      `<step id="${i + 2}" type="${expected ? 'ValidateStep' : 'ActionStep'}">`,
      `<parameterizedString isformatted="true">${wrap(_oneLine(step.action))}</parameterizedString>`,
      `<parameterizedString isformatted="true">${wrap(expected)}</parameterizedString>`,
      '<description/>',
      '</step>'
    );
  });
  parts.push('</steps>');
  return parts.join('');
}

/**
 * Azure DevOps Test Plans. Same settings as the Azure Boards ticket provider: organization and
 * project are filled from the git remote before the constructor runs (see the provider factories).
 *
 * Test results (check mode only: sfdx-hardis cannot run its manual tests):
 * - The tests of a ticket are the test cases linked to its work item ("Tested By").
 * - A suite is written "<planId>/<suiteId>".
 * - The environment is a test configuration name: only the test points of that configuration count.
 *
 * Test cases: Test Case work items, created isolated (no Test Plan, no Test Suite) and linked to
 * their story.
 *
 * `azure-devops-node-api` resolves a 404 with `null` instead of throwing, so every read and write
 * checks its result.
 */
export class AzureDevopsExternalTestProvider extends ExternalTestProviderRoot {
  public static readonly providerKey = 'azure-devops';
  public static readonly providerLabel = 'Azure DevOps Test Plans';

  private settings: AzureDevopsTestSettings;
  private options: { testApis?: () => Promise<AzureTestPlansApis>; workItemApi?: () => Promise<IWorkItemTrackingApi> };
  private connection: azdev.WebApi | null = null;
  private apis: AzureTestPlansApis | null = null;
  private witApi: IWorkItemTrackingApi | null = null;
  /** Carrier work items read once per run, not once per case. */
  private carrierCache = new Map<number, CarrierContext>();

  /** `options` lets unit tests pass stubs of the APIs: the SDK is not fetch based. */
  public constructor(options: { testApis?: () => Promise<AzureTestPlansApis>; workItemApi?: () => Promise<IWorkItemTrackingApi> } = {}) {
    super();
    this.options = options;
    this.settings = readAzureDevopsTestSettings();
    const configured = isAzureDevopsTestConfigured(this.settings);
    this.isActive = configured || Boolean(options.testApis);
    this.testCasesActive = configured || Boolean(options.workItemApi);
  }

  public getLabel(): string {
    return AzureDevopsExternalTestProvider.providerLabel;
  }

  /* Test results ---------------------------------------------------------------------------- */

  public getRequiredEnvVars(): string[] {
    return [...AZURE_DEVOPS_TEST_REQUIRED_ENV_VARS];
  }

  public getTokenSource(): string | null {
    return this.settings.token ? 'env' : null;
  }

  /** Settings present, then one cheap read of the test runs of the project. */
  public async checkPrerequisites(): Promise<void> {
    const apis = await this.getApis();
    try {
      await apis.test.getTestRuns(String(this.settings.teamProject || ''), undefined, undefined, undefined, undefined, undefined, undefined, undefined, 1);
    } catch (e) {
      throw new SfError(t('externalTestProviderCallFailed', { label: this.getLabel(), action: `read the test runs of ${this.settings.teamProject}`, message: (e as Error)?.message || String(e) }));
    }
  }

  public getDefinitionErrors(gate: { id: string; suites?: string[] }): string[] {
    return (gate.suites || [])
      .filter((suite) => !/^\d+\/\d+$/.test(String(suite).trim()))
      .map((suite) => t('externalTestAzureSuiteFormat', { id: gate.id, suite }));
  }

  public async check(scope: ExternalTestScope): Promise<ExternalTestResult[]> {
    const apis = await this.getApis();
    const project = String(this.settings.teamProject || '');
    const configuration = scope.environment.name.toLowerCase();
    const createdAfter = scope.maxAgeDays ? Date.now() - scope.maxAgeDays * 86400000 : null;
    const results: ExternalTestResult[] = [];

    // Test cases of the tickets, then their points in every plan
    const ticketOfTestCase = await this.testCasesOfTickets(apis, scope.tickets);
    if (ticketOfTestCase.size > 0) {
      const query = await apis.test.getPointsByQuery({ pointsFilter: { testcaseIds: [...ticketOfTestCase.keys()] } } as any, project);
      const points = (query?.points || []) as any[];
      for (const [testCaseId, ticket] of ticketOfTestCase) {
        const point = _latestPoint(points.filter((candidate) => Number(candidate?.testCase?.id) === testCaseId && _matchesConfiguration(candidate, configuration)));
        results.push(this.toResult(point, { name: point?.testCase?.name || `Test case ${testCaseId}`, ticket }, createdAfter));
      }
    }

    for (const suite of scope.suites) {
      const [planId, suiteId] = suite.split('/').map((part) => Number(part.trim()));
      const points = ((await apis.test.getPoints(project, planId, suiteId)) || []) as any[];
      const byTestCase = new Map<string, any[]>();
      for (const point of points.filter((candidate) => _matchesConfiguration(candidate, configuration))) {
        const key = String(point?.testCase?.id);
        byTestCase.set(key, [...(byTestCase.get(key) || []), point]);
      }
      for (const testCasePoints of byTestCase.values()) {
        const point = _latestPoint(testCasePoints);
        results.push(this.toResult(point, { name: point?.testCase?.name || `Test case ${point?.testCase?.id}`, suite }, createdAfter));
      }
      // No test of the suite in this configuration (an empty suite, a mistyped environment): nothing proves it passed
      if (byTestCase.size === 0) {
        results.push({ name: suite, suite, status: 'missing' });
      }
    }
    return results;
  }

  /* Test cases ------------------------------------------------------------------------------ */

  public getTestCaseRequiredEnvVars(): string[] {
    return [...AZURE_DEVOPS_TEST_REQUIRED_ENV_VARS];
  }

  public async checkTestCasePrerequisites(): Promise<void> {
    if (!this.settings.serverUrl || !this.settings.teamProject || !this.settings.token) {
      throw new SfError(t('testCasesProviderMissingSettings', { label: this.getLabel(), settings: this.getTestCaseRequiredEnvVars().join(', ') }));
    }
    let fields: unknown;
    try {
      fields = await (await this.workItemApi()).getFields(this.settings.teamProject);
    } catch (e) {
      throw new SfError(t('testCasesAzureProbeFailed', { url: this.settings.serverUrl, project: this.settings.teamProject, message: (e as Error).message }));
    }
    if (!fields) {
      throw new SfError(t('testCasesAzureProjectNotFound', { url: this.settings.serverUrl, project: this.settings.teamProject }));
    }
  }

  /** Read every carrier work item up front, so a missing one refuses the run before any write. */
  public async prepareTestCases(cases: NormalizedTestCase[]): Promise<void> {
    for (const ticket of new Set(cases.map((testCase) => testCase.ticket))) {
      await this.fetchCarrier(_requireStoryId(ticket));
    }
  }

  public async findTestCaseByKey(key: string): Promise<TestCaseRef | null> {
    const api = await this.workItemApi();
    const result = await api.queryByWiql(
      {
        query:
          `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project ` +
          `AND [System.WorkItemType] = '${WORK_ITEM_TYPE}' ` +
          `AND [System.Tags] CONTAINS '${String(key).replace(/'/g, "''")}'`,
      },
      { project: this.settings.teamProject } as any
    );
    // Each hit is checked against its own tags: accepting the wrong work item would update it
    for (const hit of result?.workItems ?? []) {
      if (!hit.id) {
        continue;
      }
      const workItem = await api.getWorkItem(Number(hit.id), ['System.Tags']);
      if (workItem && this.tagsOf(workItem).includes(key)) {
        return { id: String(workItem.id), url: this.htmlUrlOf(workItem) };
      }
    }
    return null;
  }

  public async createTestCase(testCase: NormalizedTestCase): Promise<TestCaseRef> {
    const carrier = await this.fetchCarrier(_requireStoryId(testCase.ticket));
    const api = await this.workItemApi();
    const workItem = await api.createWorkItem(
      {},
      AzureDevopsExternalTestProvider.buildCreatePatch(testCase, carrier) as JsonPatchDocument,
      this.settings.teamProject as string,
      WORK_ITEM_TYPE
    );
    if (!workItem?.id) {
      throw new SfError(t('testCasesAzureCreateNoResult', { project: this.settings.teamProject }));
    }
    return { id: String(workItem.id), url: this.htmlUrlOf(workItem) };
  }

  public async updateTestCase(ref: TestCaseRef, testCase: NormalizedTestCase): Promise<TestCaseRef> {
    const api = await this.workItemApi();
    const current = await api.getWorkItem(Number(ref.id), ['System.Tags', 'System.Description']);
    if (!current) {
      throw new SfError(t('testCasesAzureWorkItemNotFound', { id: ref.id }));
    }
    const workItem = await api.updateWorkItem(
      {},
      AzureDevopsExternalTestProvider.buildUpdatePatch(testCase, this.tagsOf(current), String(current?.fields?.['System.Description'] ?? '')) as JsonPatchDocument,
      Number(ref.id),
      this.settings.teamProject as string
    );
    if (!workItem) {
      throw new SfError(t('testCasesAzureWorkItemNotFound', { id: ref.id }));
    }
    return { id: ref.id, url: this.htmlUrlOf(workItem) || ref.url };
  }

  /** Relation Tests -> US: TestedBy-Reverse points from the test case to the story. */
  public async linkTestCaseToStory(ref: TestCaseRef, storyId: string): Promise<void> {
    const patch = [
      {
        op: 'add',
        path: '/relations/-',
        value: {
          rel: 'Microsoft.VSTS.Common.TestedBy-Reverse',
          url: `${String(this.settings.serverUrl).replace(/\/+$/, '')}/_apis/wit/workItems/${_requireStoryId(storyId)}`,
        },
      },
    ];
    const api = await this.workItemApi();
    const workItem = await api.updateWorkItem({}, patch as JsonPatchDocument, Number(ref.id), this.settings.teamProject as string);
    if (!workItem) {
      throw new SfError(t('testCasesAzureWorkItemNotFound', { id: ref.id }));
    }
  }

  /** The carrier work item, by the number `linkTestCaseToStory` links the test cases to. */
  public carrierTicketRef(ticket: string): CarrierTicketRef {
    return { ticketId: String(_requireStoryId(ticket)), ticketProviderKey: 'azure' };
  }

  /** Patch of a new test case, inheriting area, iteration and assignee from its carrier. */
  public static buildCreatePatch(testCase: NormalizedTestCase, carrier: CarrierContext | null): any[] {
    const patch: any[] = [
      { op: 'add', path: '/fields/System.Title', value: testCase.title },
      { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: testCase.priority ?? 2 },
      { op: 'add', path: '/fields/Microsoft.VSTS.TCM.Steps', value: azureDevopsStepsXml(testCase.steps) },
      { op: 'add', path: '/fields/System.Description', value: _description(testCase) },
      { op: 'add', path: '/fields/System.Tags', value: AzureDevopsExternalTestProvider.buildTags(testCase, []).join('; ') },
    ];
    // Without System.AreaPath, Azure DevOps rejects the very first item with 403 TF237111
    if (carrier?.areaPath) {
      patch.push({ op: 'add', path: '/fields/System.AreaPath', value: carrier.areaPath });
    }
    if (carrier?.iterationPath) {
      patch.push({ op: 'add', path: '/fields/System.IterationPath', value: carrier.iterationPath });
    }
    if (carrier?.assignedTo) {
      patch.push({ op: 'add', path: '/fields/System.AssignedTo', value: carrier.assignedTo });
    }
    return patch;
  }

  /**
   * Patch of an existing test case: what the notebook owns, and nothing else. Assignee, area and
   * iteration stay as the team set them, tags added by hand are kept, and the priority, the steps
   * and each description block are only sent when the notebook has that column. `add` is an upsert
   * on a work item field, except for the tags, replaced as a whole.
   */
  public static buildUpdatePatch(testCase: NormalizedTestCase, existingTags: string[], existingDescription: string = ''): any[] {
    const patch: any[] = [
      { op: 'add', path: '/fields/System.Title', value: testCase.title },
      { op: 'add', path: '/fields/System.Description', value: _description(testCase, existingDescription) },
      // `replace`, not `add`: Azure DevOps merges an added tag list into the current one, so the
      // MODULE tag of a renamed module would never go away. The case always has its TESTKIT tag.
      { op: 'replace', path: '/fields/System.Tags', value: AzureDevopsExternalTestProvider.buildTags(testCase, existingTags).join('; ') },
    ];
    if (testCase.priority !== undefined) {
      patch.push({ op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: testCase.priority });
    }
    if (testCase.steps !== undefined) {
      patch.push({ op: 'add', path: '/fields/Microsoft.VSTS.TCM.Steps', value: azureDevopsStepsXml(testCase.steps) });
    }
    return patch;
  }

  /**
   * Existing tags plus the idempotency key and the module tag, without duplicates. When the
   * notebook has a module column, the MODULE tag of a renamed or emptied module is dropped.
   */
  public static buildTags(testCase: NormalizedTestCase, existingTags: string[]): string[] {
    const moduleTag = testCase.module ? `MODULE:${testCase.module}` : '';
    const tags = existingTags
      .map((tag) => tag.trim())
      .filter(Boolean)
      .filter((tag) => testCase.module === undefined || !tag.startsWith('MODULE:') || tag === moduleTag);
    for (const tag of [idempotencyKey(testCase.id), moduleTag]) {
      if (tag && !tags.includes(tag)) {
        tags.push(tag);
      }
    }
    return tags;
  }

  /* Test results ---------------------------------------------------------------------------- */

  protected getGateFieldDescriptions(): Record<string, string> {
    return {
      suites: 'Azure DevOps test suites, written <planId>/<suiteId>.',
      environment: 'Azure DevOps test configuration: only its test points count. Default: externalTestEnvironment of the branch config of the org, then <projectName>_<branch>.',
    };
  }

  private async getApis(): Promise<AzureTestPlansApis> {
    if (this.options.testApis) {
      return this.options.testApis();
    }
    if (!isAzureDevopsTestConfigured(this.settings)) {
      throw new SfError(this.notConnectedMessage());
    }
    if (!this.apis) {
      const connection = this.webApi();
      this.apis = { test: await connection.getTestApi(), workItems: await connection.getWorkItemTrackingApi() };
    }
    return this.apis;
  }

  private async testCasesOfTickets(apis: AzureTestPlansApis, tickets: string[]): Promise<Map<number, string>> {
    const ticketOfTestCase = new Map<number, string>();
    // Work item ids only ("123", "#123", "AB#123"): a JIRA key like PROJ-12 is not work item 12
    const ticketOfWorkItem = new Map<number, string>();
    for (const ticket of tickets) {
      const match = /^(?:AB)?#?(\d+)$/i.exec(String(ticket).trim());
      const id = match ? Number(match[1]) : NaN;
      if (Number.isInteger(id) && id > 0 && !ticketOfWorkItem.has(id)) {
        ticketOfWorkItem.set(id, ticket);
      }
    }
    if (ticketOfWorkItem.size === 0) {
      return ticketOfTestCase;
    }
    // Omit: a ticket id that is no work item (deleted, or another tracker's number) comes back null instead of failing the whole gate
    const workItems = (await apis.workItems.getWorkItems([...ticketOfWorkItem.keys()], undefined, undefined, WorkItemExpand.Relations, WorkItemErrorPolicy.Omit)) || [];
    for (const workItem of workItems) {
      for (const relation of workItem?.relations || []) {
        if (relation?.rel === TESTED_BY_RELATION) {
          const testCaseId = Number(String(relation.url || '').split('/').pop());
          if (Number.isInteger(testCaseId) && !ticketOfTestCase.has(testCaseId)) {
            // The ticket as the scope names it, so the tickets without tests are matched
            ticketOfTestCase.set(testCaseId, ticketOfWorkItem.get(Number(workItem.id)) || String(workItem.id));
          }
        }
      }
    }
    return ticketOfTestCase;
  }

  private toResult(point: any, base: { name: string; ticket?: string; suite?: string }, createdAfter: number | null): ExternalTestResult {
    const completed = point?.lastResultDetails?.dateCompleted ? new Date(point.lastResultDetails.dateCompleted) : null;
    // No point, a result too old, or a point that never ran (Active): the test is missing
    if (!point || (createdAfter && (!completed || completed.getTime() < createdAfter)) || mapAzureOutcome(point.outcome) === 'missing') {
      return { ...base, status: 'missing' };
    }
    const runId = point?.lastTestRun?.id;
    return {
      ...base,
      status: mapAzureOutcome(point.outcome),
      run: runId
        ? { id: String(runId), url: `${String(this.settings.serverUrl || '').replace(/\/+$/, '')}/${encodeURIComponent(String(this.settings.teamProject))}/_testManagement/runs?runId=${runId}` }
        : undefined,
      finishedAt: completed ? completed.toISOString() : undefined,
    };
  }

  /* Test cases ------------------------------------------------------------------------------ */

  private async workItemApi(): Promise<IWorkItemTrackingApi> {
    if (this.options.workItemApi) {
      return this.options.workItemApi();
    }
    if (!this.witApi) {
      this.witApi = await this.webApi().getWorkItemTrackingApi();
    }
    return this.witApi;
  }

  /**
   * Area, iteration and assignee of the carrier work item. An unassigned carrier leaves the test
   * cases unassigned: no recipient is ever invented.
   */
  private async fetchCarrier(storyId: number): Promise<CarrierContext> {
    const cached = this.carrierCache.get(storyId);
    if (cached) {
      return cached;
    }
    let workItem: any;
    try {
      workItem = await (await this.workItemApi()).getWorkItem(storyId);
    } catch (e) {
      throw new SfError(t('testCasesAzureCarrierUnreadable', { id: storyId, message: (e as Error).message }));
    }
    if (!workItem?.fields) {
      throw new SfError(t('testCasesAzureCarrierNotFound', { id: storyId, project: this.settings.teamProject }));
    }
    const carrier: CarrierContext = {
      areaPath: workItem.fields['System.AreaPath'] || null,
      iterationPath: workItem.fields['System.IterationPath'] || null,
      assignedTo: workItem.fields['System.AssignedTo']?.uniqueName || null,
    };
    this.carrierCache.set(storyId, carrier);
    return carrier;
  }

  private tagsOf(workItem: any): string[] {
    return String(workItem?.fields?.['System.Tags'] ?? '')
      .split(';')
      .map((tag) => tag.trim())
      .filter(Boolean);
  }

  private htmlUrlOf(workItem: { id?: number; _links?: any }): string {
    return (
      workItem?._links?.html?.href ||
      `${String(this.settings.serverUrl).replace(/\/+$/, '')}/${encodeURIComponent(String(this.settings.teamProject))}/_workitems/edit/${workItem?.id}`
    );
  }

  /* Both ------------------------------------------------------------------------------------ */

  /** One connection per run, shared by the test results and the test cases. */
  private webApi(): azdev.WebApi {
    if (!this.connection) {
      this.connection = new azdev.WebApi(this.settings.serverUrl || '', azdev.getHandlerFromToken(this.settings.token || ''));
    }
    return this.connection;
  }
}

export function mapAzureOutcome(outcome: string | undefined): ExternalTestStatus {
  const value = String(outcome || '').toLowerCase();
  if (value === 'passed') {
    return 'passed';
  }
  if (value === 'inprogress') {
    return 'running';
  }
  if (value === 'notapplicable') {
    return 'skipped';
  }
  if (['', 'none', 'unspecified', 'active', 'notexecuted'].includes(value)) {
    return 'missing';
  }
  return 'failed';
}

function _matchesConfiguration(point: any, configuration: string): boolean {
  return String(point?.configuration?.name || '').toLowerCase() === configuration;
}

// dateCompleted is a Date (the SDK deserializes it), compared as a time: its string starts with the day name
function _latestPoint(points: any[]): any | undefined {
  const completedTime = (point: any): number => {
    const time = point?.lastResultDetails?.dateCompleted ? new Date(point.lastResultDetails.dateCompleted).getTime() : NaN;
    return Number.isNaN(time) ? 0 : time;
  };
  return [...points].sort((a, b) => completedTime(b) - completedTime(a))[0];
}

function _htmlEscape(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _oneLine(value: unknown): string {
  return String(value ?? '')
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .trim();
}

// A control character sentinel, so it never collides with real notebook content
const BR_PLACEHOLDER = '\u0000BR\u0000';

/**
 * `System.Description` renders HTML. The text is escaped FIRST, so nothing in the notebook can
 * break out of the markup, and only then are `[label](url)`, `code` and `**bold**` turned into
 * tags. Reversing the two opens an HTML injection.
 */
function _richText(text: unknown): string {
  const protectedBreaks = String(text ?? '')
    .replace(/<br\s*\/?>/gi, BR_PLACEHOLDER)
    .replace(/\r\n|\r|\n/g, BR_PLACEHOLDER);
  return _htmlEscape(protectedBreaks)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .split(BR_PLACEHOLDER)
    .join('<br>');
}

/** A `<div><b>Label</b> ...</div>` block of a description. Only the label is captured. */
const DESCRIPTION_BLOCK_RE = /<div><b>([^<]*)<\/b>[\s\S]*?<\/div>/g;

/** The description blocks a work item already holds, keyed by their label. */
function _existingBlocks(html: unknown): Map<string, string> {
  const blocks = new Map<string, string>();
  const text = String(html ?? '');
  DESCRIPTION_BLOCK_RE.lastIndex = 0;
  let match = DESCRIPTION_BLOCK_RE.exec(text);
  while (match !== null) {
    blocks.set(match[1].trim(), match[0]);
    match = DESCRIPTION_BLOCK_RE.exec(text);
  }
  return blocks;
}

/**
 * System.Description, in English whatever the locale: the tracker is shared.
 *
 * A notebook kind carries only its own columns, so a field the notebook does not define keeps the
 * block the work item already holds, exactly like the priority and the steps. A field defined but
 * empty is a deliberate erasure and drops its block.
 */
function _description(testCase: NormalizedTestCase, existingHtml: unknown = ''): string {
  const existing = _existingBlocks(existingHtml);
  const parts: string[] = [];
  const add = (labelKey: string, value: string | undefined, render: (text: string) => string): void => {
    const label = _htmlEscape(tEn(labelKey));
    if (value === undefined) {
      const kept = existing.get(label.trim());
      if (kept) {
        parts.push(kept);
      }
      return;
    }
    if (value) {
      parts.push(`<div><b>${label}</b> ${render(value)}</div>`);
    }
  };
  add('testCaseModule', testCase.module, (text) => _htmlEscape(text));
  add('testCaseTarget', testCase.target, (text) => `<code>${_htmlEscape(text)}</code>`);
  add('testCasePreconditions', testCase.preconditions, (text) => _richText(text));
  add('testCaseOverallExpectedResult', testCase.expected, (text) => _richText(text));
  // A SOQL query is code: escaped, not converted
  add('testCaseSoqlQuery', testCase.soql, (text) => `<pre>${_htmlEscape(text)}</pre>`);
  return parts.join('');
}

/**
 * Work item number of a ticket key: the last group of digits, so `DSI-2026-14545` gives 14545.
 * Throws when there is none rather than asking the API for item `NaN`.
 */
function _requireStoryId(ticketKey: string): number {
  const digitGroups = String(ticketKey ?? '').match(/\d+/g);
  if (!digitGroups) {
    throw new SfError(t('testCasesAzureNoWorkItemNumber', { ticket: JSON.stringify(ticketKey) }));
  }
  return Number(digitGroups[digitGroups.length - 1]);
}
