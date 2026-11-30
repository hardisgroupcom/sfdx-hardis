import * as azdev from 'azure-devops-node-api';
import type { ITestApi } from 'azure-devops-node-api/TestApi.js';
import type { IWorkItemTrackingApi } from 'azure-devops-node-api/WorkItemTrackingApi.js';
import { WorkItemExpand } from 'azure-devops-node-api/interfaces/WorkItemTrackingInterfaces.js';
import { SfError } from '@salesforce/core';
import { t } from '../utils/i18n.js';
import {
  AZURE_DEVOPS_TEST_REQUIRED_ENV_VARS,
  AzureDevopsTestSettings,
  isAzureDevopsTestConfigured,
  readAzureDevopsTestSettings,
} from '../testManagementProvider/utils/azureDevopsTestSettings.js';
import { TestRunProviderRoot } from './testRunProviderRoot.js';
import type { TestRunScope, TestRunTestResult, TestRunTestStatus } from './utils/testRunTypes.js';

const TESTED_BY_RELATION = 'Microsoft.VSTS.Common.TestedBy-Forward';

export interface AzureTestPlansApis {
  test: ITestApi;
  workItems: IWorkItemTrackingApi;
}

/**
 * Azure DevOps Test Plans. Azure DevOps stores results but sfdx-hardis cannot run its manual
 * tests: check mode only.
 *
 * - The tests of a ticket are the test cases linked to its work item ("Tested By").
 * - A suite is written "<planId>/<suiteId>".
 * - The environment is a test configuration name: only the test points of that configuration count.
 *
 * Same settings as the test case upsert and the Azure Boards ticket provider.
 */
export class AzureTestPlansTestRunProvider extends TestRunProviderRoot {
  public static readonly providerKey = 'azure-test-plans';
  public static readonly providerLabel = 'Azure DevOps Test Plans';

  private settings: AzureDevopsTestSettings;
  private apis: AzureTestPlansApis | null = null;
  private apiFactory?: () => Promise<AzureTestPlansApis>;

  /** `apiFactory` lets unit tests pass stubs: the SDK is not fetch based. */
  public constructor(apiFactory?: () => Promise<AzureTestPlansApis>) {
    super();
    this.apiFactory = apiFactory;
    this.settings = readAzureDevopsTestSettings();
    this.isActive = isAzureDevopsTestConfigured(this.settings) || Boolean(apiFactory);
  }

  public getLabel(): string {
    return AzureTestPlansTestRunProvider.providerLabel;
  }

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
      throw new SfError(t('testRunProviderCallFailed', { label: this.getLabel(), action: `read the test runs of ${this.settings.teamProject}`, message: (e as Error)?.message || String(e) }));
    }
  }

  public getDefinitionErrors(gate: { id: string; suites?: string[] }): string[] {
    return (gate.suites || [])
      .filter((suite) => !/^\d+\/\d+$/.test(String(suite).trim()))
      .map((suite) => t('testRunAzureSuiteFormat', { id: gate.id, suite }));
  }

  public async check(scope: TestRunScope): Promise<TestRunTestResult[]> {
    const apis = await this.getApis();
    const project = String(this.settings.teamProject || '');
    const configuration = scope.environment.name.toLowerCase();
    const createdAfter = scope.maxAgeDays ? Date.now() - scope.maxAgeDays * 86400000 : null;
    const results: TestRunTestResult[] = [];

    // Test cases of the tickets, then their points in every plan
    const ticketOfTestCase = await this.testCasesOfTickets(apis, scope.tickets);
    if (ticketOfTestCase.size > 0) {
      const query = await apis.test.getPointsByQuery({ pointsFilter: { testcaseIds: [...ticketOfTestCase.keys()] } } as any, project);
      const points = (query?.points || []) as any[];
      for (const [testCaseId, ticket] of ticketOfTestCase) {
        const point = latestPoint(points.filter((candidate) => Number(candidate?.testCase?.id) === testCaseId && matchesConfiguration(candidate, configuration)));
        results.push(this.toResult(point, { name: point?.testCase?.name || `Test case ${testCaseId}`, ticket }, createdAfter));
      }
    }

    for (const suite of scope.suites) {
      const [planId, suiteId] = suite.split('/').map((part) => Number(part.trim()));
      const points = ((await apis.test.getPoints(project, planId, suiteId)) || []) as any[];
      const byTestCase = new Map<string, any[]>();
      for (const point of points.filter((candidate) => matchesConfiguration(candidate, configuration))) {
        const key = String(point?.testCase?.id);
        byTestCase.set(key, [...(byTestCase.get(key) || []), point]);
      }
      for (const testCasePoints of byTestCase.values()) {
        const point = latestPoint(testCasePoints);
        results.push(this.toResult(point, { name: point?.testCase?.name || `Test case ${point?.testCase?.id}`, suite }, createdAfter));
      }
    }
    return results;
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
    const workItems = (await apis.workItems.getWorkItems([...ticketOfWorkItem.keys()], undefined, undefined, WorkItemExpand.Relations)) || [];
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

  private toResult(point: any, base: { name: string; ticket?: string; suite?: string }, createdAfter: number | null): TestRunTestResult {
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

  private async getApis(): Promise<AzureTestPlansApis> {
    if (this.apiFactory) {
      return this.apiFactory();
    }
    if (!isAzureDevopsTestConfigured(this.settings)) {
      throw new SfError(t('testRunProviderNotConfigured', { label: this.getLabel(), vars: this.getRequiredEnvVars().join(', ') }));
    }
    if (!this.apis) {
      const connection = new azdev.WebApi(this.settings.serverUrl || '', azdev.getHandlerFromToken(this.settings.token || ''));
      this.apis = { test: await connection.getTestApi(), workItems: await connection.getWorkItemTrackingApi() };
    }
    return this.apis;
  }
}

export function mapAzureOutcome(outcome: string | undefined): TestRunTestStatus {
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

function matchesConfiguration(point: any, configuration: string): boolean {
  return String(point?.configuration?.name || '').toLowerCase() === configuration;
}

// dateCompleted is a Date (the SDK deserializes it), compared as a time: its string starts with the day name
function latestPoint(points: any[]): any | undefined {
  const completedTime = (point: any): number => {
    const time = point?.lastResultDetails?.dateCompleted ? new Date(point.lastResultDetails.dateCompleted).getTime() : NaN;
    return Number.isNaN(time) ? 0 : time;
  };
  return [...points].sort((a, b) => completedTime(b) - completedTime(a))[0];
}
