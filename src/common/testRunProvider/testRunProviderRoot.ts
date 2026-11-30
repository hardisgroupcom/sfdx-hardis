import { SfError } from '@salesforce/core';
import { t } from '../utils/i18n.js';
import type { TestRunGate, TestRunProviderConnection, TestRunRef, TestRunScope, TestRunStartResult, TestRunTestResult, TestRunWhen } from './utils/testRunTypes.js';

/** An operation the provider of a gate cannot do. */
export class TestRunProviderNotSupported extends SfError {
  public constructor(label: string, operation: string) {
    super(t('testRunProviderNotSupported', { label, operation }), 'TestRunProviderNotSupported');
  }
}

/**
 * Root of the test run providers. A provider reads its settings in its constructor and sets
 * `isActive`. Generic code only calls the methods below: it never tests which provider it got.
 *
 * Org credentials never reach a provider: the test tool keeps its own, and a gate only names the
 * environment of the tool to use.
 */
export abstract class TestRunProviderRoot {
  /** True when every setting this provider needs is available. */
  public isActive = false;

  public getLabel(): string {
    throw new SfError('getLabel should be implemented on this class');
  }

  /** Settings this provider needs, so the error can say exactly what to set. */
  public getRequiredEnvVars(): string[] {
    return [];
  }

  /** The latest results of the gate can be read without running its tests (read only status). */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public canCheck(_gate: TestRunGate): boolean {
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
  public needsOrg(_gate: TestRunGate): boolean {
    return true;
  }

  /** Errors in the provider specific part of a gate definition. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public getDefinitionErrors(_gate: TestRunGate, _when: TestRunWhen): string[] {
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

  /** Whether the tool accepts the settings sfdx-hardis has for it: the probe of checkPrerequisites. */
  public async checkConnection(): Promise<TestRunProviderConnection> {
    try {
      await this.checkPrerequisites();
      return { connected: true, detail: null, tokenSource: this.getTokenSource() };
    } catch (e) {
      return { connected: false, detail: (e as Error)?.message || String(e), tokenSource: this.getTokenSource() };
    }
  }

  /** Latest result of every test of the scope on its environment. A test that never ran there is missing. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async check(_scope: TestRunScope): Promise<TestRunTestResult[]> {
    throw new TestRunProviderNotSupported(this.getLabel(), 'check');
  }

  /** Start the tests of the scope on its environment. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async startRun(_scope: TestRunScope): Promise<TestRunStartResult> {
    throw new TestRunProviderNotSupported(this.getLabel(), 'run');
  }

  /** Wait until the runs end, at most `timeoutMinutes`, and return their results. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async waitForRuns(_scope: TestRunScope, _runs: TestRunRef[], _timeoutMinutes: number): Promise<TestRunTestResult[]> {
    throw new TestRunProviderNotSupported(this.getLabel(), 'wait');
  }
}
