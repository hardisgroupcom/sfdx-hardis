import { SfError } from '@salesforce/core';
import { t, tEn } from '../utils/i18n.js';
import { isCiJob, isRunFromVsCode } from '../utils/envUtils.js';
import type { NormalizedTestCase } from '../utils/testNotebookUtils.js';
import type { ExternalTestCredentialMethod, ExternalTestGate, ExternalTestGateField, ExternalTestProviderConnection, ExternalTestRunRef, ExternalTestScope, ExternalTestStartResult, ExternalTestResult, ExternalTestWhen } from './utils/externalTestTypes.js';
import type { CarrierTicketRef, TestCaseRef } from './utils/testCaseTypes.js';

/** An operation the test tool cannot do. */
export class ExternalTestProviderNotSupported extends SfError {
  public constructor(label: string, operation: string) {
    super(t('externalTestProviderNotSupported', { label, operation }), 'ExternalTestProviderNotSupported');
  }
}

/**
 * Root of the test tools: one provider class per tool, each doing what the tool can. Two groups of
 * capabilities, each with its own settings check, because a tool may only offer one of them:
 *
 * - Test results and runs (external tests: gates of the deployments). `isActive` is set by the
 *   constructor when every setting they need is available.
 * - Test cases (hardis:ticket:test-cases:upsert). `testCasesActive` is set by the constructor when
 *   every setting the upsert needs is available.
 *
 * What a tool cannot do throws `ExternalTestProviderNotSupported` from the defaults below. Generic
 * code only calls these methods: it never tests which provider it got.
 *
 * Org credentials never reach a provider: the test tool keeps its own, and a gate only names the
 * environment of the tool to use.
 */
export abstract class ExternalTestProviderRoot {
  /** Test results and runs: true when every setting they need is available. */
  public isActive = false;
  /** Test cases: true when every setting the upsert needs is available. */
  public testCasesActive = false;

  public getLabel(): string {
    throw new SfError('getLabel should be implemented on this class');
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Test results and runs                                                                    */
  /* ---------------------------------------------------------------------------------------- */

  /** Settings the test results and runs need, so the error can say exactly what to set. */
  public getRequiredEnvVars(): string[] {
    return [];
  }

  /** The ways to sign in to the tool, by the variables each one reads, so VS Code can ask for them. None by default. */
  public getCredentialMethods(): ExternalTestCredentialMethod[] {
    return [];
  }

  /** Page of the tool where the user gets those secrets, null when there is none. */
  public getCredentialsUrl(): string | null {
    return null;
  }

  /**
   * What to do to connect the tool, where the command runs: its CI/CD variables in a CI job, its
   * logo in the DevOps Pipeline when VS Code runs the command, both in a terminal. A tool VS Code
   * cannot sign in to only names its variables.
   */
  public getHowToConnect(): string {
    const vars = this.getRequiredEnvVars().join(', ');
    if (isCiJob()) {
      return t('externalTestProviderConnectInCi', { vars });
    }
    if (this.getCredentialMethods().length === 0) {
      return t('externalTestProviderConnectSetVars', { vars });
    }
    return isRunFromVsCode() ? t('externalTestProviderConnectInVsCode') : t('externalTestProviderConnectLocally', { vars });
  }

  /** The error of a call made while the settings of the tool are missing. */
  public notConnectedMessage(): string {
    return t('externalTestProviderNotConnected', { label: this.getLabel(), detail: this.getHowToConnect() });
  }

  /**
   * The fields of the editor of an external test of this tool, in the order VS Code shows them: what
   * matters first, what is almost never changed last. Null when the tool cannot be used in that
   * phase (a tool that only stores results has no post-deployment external test).
   */
  public getGateFields(when: ExternalTestWhen): ExternalTestGateField[] | null {
    if (when === 'post-deploy' && !this.supportsRun()) {
      return null;
    }
    const pre = when === 'pre-deploy';
    const descriptions = this.getGateFieldDescriptions();
    const fields: ExternalTestGateField[] = [
      { key: 'label', group: 'essential' },
      // A tool that only stores results is always read in mode check
      ...(pre && this.supportsRun() ? [{ key: 'mode', group: 'essential' } as ExternalTestGateField] : []),
      ...this.getGateParameterFields(when),
      { key: 'scope', group: 'tests' },
      { key: 'suites', group: 'tests', showWhen: { key: 'scope', values: ['suites'] } },
      { key: 'tickets', group: 'tests', showWhen: { key: 'scope', values: ['tickets'] } },
      ...(pre ? [{ key: 'requireTestsPerTicket', group: 'tests', showWhen: { key: 'scope', values: ['tickets'] } } as ExternalTestGateField] : []),
      { key: 'environment', group: 'advanced' },
      { key: 'externalTestUsername', group: 'advanced' },
      ...((pre
        ? [
            { key: 'maxAgeDays', group: 'advanced', showWhen: { key: 'mode', values: ['check'] } },
            { key: 'timeoutMinutes', group: 'advanced', showWhen: { key: 'mode', values: ['run'] } },
            { key: 'allowFailure', group: 'advanced' },
            { key: 'stopImmediatelyIfFailure', group: 'advanced' },
          ]
        : []) as ExternalTestGateField[]),
      { key: 'includeTargetBranches', group: 'advanced' },
      { key: 'excludeTargetBranches', group: 'advanced' },
      { key: 'id', group: 'advanced' },
    ];
    return fields.map((field) => (descriptions[field.key] ? { ...field, description: descriptions[field.key] } : field));
  }

  /** The latest results of the gate can be read without running its tests (read only status). */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public canCheck(_gate: ExternalTestGate): boolean {
    return true;
  }

  /** The provider can start tests (mode run and post-deployment gates), not only read results. */
  public supportsRun(): boolean {
    return false;
  }

  /**
   * The gate needs an org where the change is deployed. Feature branch Pull Requests have none:
   * there, only run gates whose provider answers false (tests run on the sources) apply.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public needsOrg(_gate: ExternalTestGate): boolean {
    return true;
  }

  /** Errors in the provider specific part of a gate definition. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public getDefinitionErrors(_gate: ExternalTestGate, _when: ExternalTestWhen): string[] {
    return [];
  }

  /** Probe the tool before reading or starting anything. Must throw with an actionable reason. */
  public async checkPrerequisites(): Promise<void> {
    return;
  }

  /**
   * Environment of the tool for the org of `branch` when neither the gate nor the branch config names
   * one: <projectName>_<branch>, so several projects can share one account of the tool. The branch
   * name alone when the project has no projectName. A tool with naming rules overrides it.
   */
  public getDefaultEnvironmentName(projectName: string | undefined | null, branch: string): string {
    return projectName ? `${projectName}_${branch}` : branch;
  }

  /** Where the credentials come from: 'env' for CI/CD variables, null when the tool needs none. */
  public getTokenSource(): string | null {
    return null;
  }

  /**
   * Whether the tool accepts the settings sfdx-hardis has for it: the probe of checkPrerequisites.
   * With its settings missing, nothing is called: the detail says how to connect it.
   */
  public async checkConnection(): Promise<ExternalTestProviderConnection> {
    if (!this.isActive && this.getRequiredEnvVars().length > 0) {
      return { connected: false, detail: this.getHowToConnect(), tokenSource: this.getTokenSource() };
    }
    try {
      await this.checkPrerequisites();
      return { connected: true, detail: null, tokenSource: this.getTokenSource() };
    } catch (e) {
      return { connected: false, detail: (e as Error)?.message || String(e), tokenSource: this.getTokenSource() };
    }
  }

  /** Latest result of every test of the scope on its environment. A test that never ran there is missing. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async check(_scope: ExternalTestScope): Promise<ExternalTestResult[]> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'check');
  }

  /** Start the tests of the scope on its environment. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async startRun(_scope: ExternalTestScope): Promise<ExternalTestStartResult> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'run');
  }

  /** Wait until the runs end, at most `timeoutMinutes`, and return their results. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async waitForRuns(_scope: ExternalTestScope, _runs: ExternalTestRunRef[], _timeoutMinutes: number): Promise<ExternalTestResult[]> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'wait');
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Test cases                                                                               */
  /* ---------------------------------------------------------------------------------------- */

  /** Settings the test case upsert needs, so the command can say exactly what to set. */
  public getTestCaseRequiredEnvVars(): string[] {
    return [];
  }

  /** Probe the target before any test case is written. Must throw with an actionable reason. */
  public async checkTestCasePrerequisites(): Promise<void> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'write test cases');
  }

  /**
   * Check what the cases need on the tracker side before anything is written, dry run included.
   * Throwing here refuses the whole run for this provider.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async prepareTestCases(_cases: NormalizedTestCase[]): Promise<void> {
    return;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async findTestCaseByKey(_key: string): Promise<TestCaseRef | null> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'find test cases');
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async createTestCase(_testCase: NormalizedTestCase): Promise<TestCaseRef> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'create test cases');
  }

  /**
   * Update an existing case. Only fields the notebook carries are sent (an `undefined` field is
   * left as the tracker has it), and fields owned by the tracker (assignee, iteration, labels
   * added by hand) are never overwritten.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async updateTestCase(_ref: TestCaseRef, _testCase: NormalizedTestCase): Promise<TestCaseRef> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'update test cases');
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async linkTestCaseToStory(_ref: TestCaseRef, _storyId: string): Promise<void> {
    throw new ExternalTestProviderNotSupported(this.getLabel(), 'link test cases to a ticket');
  }

  /**
   * The ticket the cases of `ticket` are linked to, as the ticketing connectors know it. Each tool
   * names its tracker, so a PROJ-123 carrier of an Azure DevOps project never goes to JIRA.
   */
  public carrierTicketRef(ticket: string): CarrierTicketRef {
    return { ticketId: ticket };
  }

  /**
   * Plain text description shared by the trackers whose description field cannot render markup.
   * Written in English whatever the locale: the tracker is shared, and a run in another language
   * must not rewrite every description.
   *
   * A field the notebook does not define keeps the block `existing` already holds, as the Azure
   * DevOps HTML description does. A field defined but empty drops its block.
   */
  public static buildPlainDescription(testCase: NormalizedTestCase, existing: unknown = ''): string {
    const linksToUrls = (text: string): string => text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$2');
    const kept = _plainBlocks(existing);
    const blocks: string[] = [];
    const add = (labelKey: string, value: string | undefined, render: (text: string) => string = (text) => text): void => {
      const label = tEn(labelKey);
      if (value === undefined) {
        const block = kept.get(label);
        if (block) {
          blocks.push(block);
        }
      } else if (value) {
        blocks.push(`${label} ${render(value)}`);
      }
    };
    add('testCaseModule', testCase.module);
    add('testCaseTarget', testCase.target);
    add('testCasePreconditions', testCase.preconditions, linksToUrls);
    add('testCaseOverallExpectedResult', testCase.expected, linksToUrls);
    add('testCaseSoqlQuery', testCase.soql);
    return blocks.join('\n');
  }

  /**
   * Message of a failed HTTP call, with what the server answered: "Request failed with status
   * code 400" alone does not say which field Jira or ServiceNow refused.
   */
  public static describeHttpError(e: any): string {
    const data = e?.response?.data;
    const details: string[] = [];
    if (data && typeof data === 'object') {
      if (Array.isArray(data.errorMessages)) {
        details.push(...data.errorMessages);
      }
      if (data.errors && typeof data.errors === 'object' && !Array.isArray(data.errors)) {
        details.push(...Object.entries(data.errors).map(([field, message]) => `${field}: ${message}`));
      }
      if (Array.isArray(data.errors)) {
        details.push(...data.errors.map((error: any) => error?.message ?? String(error)));
      }
      if (typeof data.error === 'string') {
        details.push(data.error);
      }
      if (data.error?.message) {
        details.push([data.error.message, data.error.detail].filter(Boolean).join(' - '));
      }
      if (typeof data.message === 'string') {
        details.push(data.message);
      }
    } else if (typeof data === 'string' && data.trim()) {
      details.push(data.trim().slice(0, 300));
    }
    const message = e?.message ?? String(e);
    return details.length > 0 ? `${message}: ${details.join('; ')}` : message;
  }

  /** The settings of the tool (parameters.<name>) in the editor of an external test. None by default. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected getGateParameterFields(_when: ExternalTestWhen): ExternalTestGateField[] {
    return [];
  }

  /** Descriptions of the fields of an external test said for this tool (what a suite is...), by key. */
  protected getGateFieldDescriptions(): Record<string, string> {
    return {};
  }
}

/** Labels of the plain description blocks, in the order they are written. */
const PLAIN_BLOCK_LABEL_KEYS = ['testCaseModule', 'testCaseTarget', 'testCasePreconditions', 'testCaseOverallExpectedResult', 'testCaseSoqlQuery'];

/**
 * The blocks of a plain description, keyed by their label. A block starts on a line opening with
 * a label and runs until the next one, so a multi-line precondition stays whole.
 */
function _plainBlocks(text: unknown): Map<string, string> {
  const labels = PLAIN_BLOCK_LABEL_KEYS.map((key) => tEn(key));
  const blocks = new Map<string, string>();
  let current: { label: string; lines: string[] } | null = null;
  const flush = (): void => {
    if (current) {
      blocks.set(current.label, current.lines.join('\n'));
    }
  };
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const label = labels.find((candidate) => line.startsWith(`${candidate} `) || line === candidate);
    if (label) {
      flush();
      current = { label, lines: [line] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();
  return blocks;
}
