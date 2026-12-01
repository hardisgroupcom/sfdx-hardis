import * as path from 'path';
import { SfError } from '@salesforce/core';
import fs from '../utils/fsUtils.js';
import { XMLParser } from 'fast-xml-parser';
import { createTempDir, execCommand, removeTempDir } from '../utils/index.js';
import { readLastLineJson } from '../utils/customFunctionUtils.js';
import { buildPipelineContext, pipelineContextToEnvVars } from '../utils/pipelineContextUtils.js';
import { t } from '../utils/i18n.js';
import { ExternalTestProviderRoot } from './externalTestProviderRoot.js';
import type { ExternalTestGate, ExternalTestGateField, ExternalTestProviderDeclaration, ExternalTestRunRef, ExternalTestScope, ExternalTestStartResult, ExternalTestResult, ExternalTestStatus, ExternalTestWhen } from './utils/externalTestTypes.js';

/**
 * Any test tool with a command line: the gate gives the commands, sfdx-hardis runs them in the CI
 * job and reads their result.
 *
 * Parameters:
 * - checkCommand: prints the latest results of the scope (mode check)
 * - runCommand: runs or starts the tests of the scope (mode run, post-deployment gates)
 * - needsOrg (default true): false when the tests run on the sources (aer, unit tests), so the
 *   gate also applies to feature branch Pull Requests
 *
 * The command receives the pipeline variables (SFDX_HARDIS_*) and SFDX_HARDIS_EXTERNAL_TEST_* values,
 * never a credential. Its result is read, first found wins:
 * 1. a CTRF JSON or JUnit XML file written to $SFDX_HARDIS_EXTERNAL_TEST_REPORT_FILE
 * 2. a JSON object on the last line of its output: { "status", "runs": [{ "id", "url" }], "tests": [{ "name", "status", "ticket", "url" }] }
 * 3. its exit code
 */
export class GenericExternalTestProvider extends ExternalTestProviderRoot {
  public static readonly providerKey = 'generic';
  public static readonly providerLabel = 'Generic command';

  // Name of the tool the commands run, when the declaration gives one (ex: aer)
  private readonly declaredLabel: string;

  public constructor(declaration?: ExternalTestProviderDeclaration) {
    super();
    // Everything this provider needs is in the gate itself
    this.isActive = true;
    this.declaredLabel = String(declaration?.label || '').trim();
  }

  public getLabel(): string {
    return this.declaredLabel || GenericExternalTestProvider.providerLabel;
  }

  public supportsRun(): boolean {
    return true;
  }

  // A gate with a run command only has no results to read: they come from running it
  public canCheck(gate: ExternalTestGate): boolean {
    return String(gate.parameters?.checkCommand || '').trim() !== '';
  }

  public needsOrg(gate: ExternalTestGate): boolean {
    return gate.parameters?.needsOrg !== false;
  }

  public getDefinitionErrors(gate: ExternalTestGate, when: ExternalTestWhen): string[] {
    const errors: string[] = [];
    const needsRunCommand = when === 'post-deploy' || gate.mode === 'run';
    const commandName = needsRunCommand ? 'runCommand' : 'checkCommand';
    if (!String(gate.parameters?.[commandName] || '').trim()) {
      errors.push(t('externalTestGenericCommandMissing', { id: gate.id, parameter: `parameters.${commandName}` }));
    }
    return errors;
  }

  public async check(scope: ExternalTestScope): Promise<ExternalTestResult[]> {
    return (await this.runGateCommand(scope, 'checkCommand')).tests || [];
  }

  public async startRun(scope: ExternalTestScope): Promise<ExternalTestStartResult> {
    return this.runGateCommand(scope, 'runCommand');
  }

  // The command already waited (or only started the tests): its result is final
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async waitForRuns(_scope: ExternalTestScope, _runs: ExternalTestRunRef[], _timeoutMinutes: number): Promise<ExternalTestResult[]> {
    return [];
  }

  // The commands of the gate and whether its tests need an org, before which tests it runs
  protected getGateParameterFields(when: ExternalTestWhen): ExternalTestGateField[] {
    const runCommand: ExternalTestGateField = {
      key: 'parameters.runCommand',
      group: 'essential',
      kind: 'command',
      label: 'Run command',
      description:
        when === 'post-deploy'
          ? 'Starts the tests after the deployment, run in the CI/CD job. Reads SFDX_HARDIS_EXTERNAL_TEST_* variables.'
          : 'Runs the tests and prints their results (CTRF or JUnit report, or a JSON line), run in the CI/CD job. Reads SFDX_HARDIS_EXTERNAL_TEST_* variables.',
      placeholder: 'npx aer test --suite unit',
    };
    if (when === 'post-deploy') {
      return [runCommand];
    }
    return [
      {
        key: 'parameters.checkCommand',
        group: 'essential',
        kind: 'command',
        label: 'Check command',
        description: 'Prints the latest results of the tests, without running them (CTRF or JUnit report, or a JSON line).',
        showWhen: { key: 'mode', values: ['check'] },
      },
      { ...runCommand, showWhen: { key: 'mode', values: ['run'] } },
      {
        key: 'parameters.needsOrg',
        group: 'essential',
        kind: 'boolean',
        default: true,
        label: 'Needs an org',
        description: 'Off when the tests run on the sources (aer...): they then also run for feature branches, which have no org.',
      },
    ];
  }

  protected getGateFieldDescriptions(): Record<string, string> {
    return {
      suites: 'Given to the commands in SFDX_HARDIS_EXTERNAL_TEST_SUITES.',
      tickets: 'Given to the commands in SFDX_HARDIS_EXTERNAL_TEST_TICKETS, instead of the tickets of the deployment.',
      environment: 'Given to the commands in SFDX_HARDIS_EXTERNAL_TEST_ENVIRONMENT.',
    };
  }

  private async runGateCommand(scope: ExternalTestScope, commandName: 'checkCommand' | 'runCommand'): Promise<ExternalTestStartResult> {
    const command = String(scope.gate.parameters?.[commandName] || '');
    // Ex: a post-deployment gate (runCommand only) read by external-test:check. An empty command would exit 0 and pass
    if (!command.trim()) {
      throw new SfError(t('externalTestGenericCommandMissing', { id: scope.gate.id, parameter: `parameters.${commandName}` }));
    }
    const tempDir = await createTempDir();
    const reportFile = path.join(tempDir, 'test-run-report');
    try {
      const pipelineContext = await buildPipelineContext({ checkOnly: scope.checkOnly, when: scope.when, targetBranch: scope.environment.branch });
      const env: Record<string, string> = {
        ...pipelineContextToEnvVars(pipelineContext),
        SFDX_HARDIS_EXTERNAL_TEST_ID: scope.gate.id,
        SFDX_HARDIS_EXTERNAL_TEST_WHEN: scope.when,
        SFDX_HARDIS_EXTERNAL_TEST_MODE: scope.when === 'post-deploy' ? 'trigger' : scope.gate.mode || 'check',
        SFDX_HARDIS_EXTERNAL_TEST_TICKETS: scope.tickets.join(','),
        SFDX_HARDIS_EXTERNAL_TEST_SUITES: scope.suites.join(','),
        SFDX_HARDIS_EXTERNAL_TEST_ENVIRONMENT: scope.environment.name,
        SFDX_HARDIS_EXTERNAL_TEST_BRANCH: scope.environment.branch,
        SFDX_HARDIS_EXTERNAL_TEST_ORG_URL: scope.environment.orgUrl || '',
        SFDX_HARDIS_EXTERNAL_TEST_USERNAME: scope.environment.username || '',
        SFDX_HARDIS_EXTERNAL_TEST_MAX_AGE_DAYS: scope.maxAgeDays ? String(scope.maxAgeDays) : '',
        SFDX_HARDIS_EXTERNAL_TEST_REPORT_FILE: reportFile,
      };
      // execCommand throws on a non-zero exit code (fail: false only applies to --json commands):
      // failing tests usually exit 1, and their report or last line must still be read
      let stdout = '';
      let errorOutput = '';
      let exitCode = 0;
      try {
        const result = await execCommand(command, null, { fail: false, output: true, env });
        stdout = String(result?.stdout || '');
        errorOutput = String(result?.stderr || result?.errorMessage || '');
        exitCode = typeof result?.status === 'number' ? result.status : 0;
      } catch (e) {
        const error = e as any;
        stdout = String(error?.stdout || '');
        errorOutput = String(error?.stderr || error?.message || '');
        exitCode = typeof error?.code === 'number' && error.code !== 0 ? error.code : 1;
      }
      const reportContent = fs.existsSync(reportFile) ? await fs.readFile(reportFile, 'utf8') : null;
      return parseGenericExternalTestResult({
        stdout,
        exitCode,
        reportContent,
        fallbackName: scope.gate.label || scope.gate.id,
        errorOutput,
      });
    } finally {
      await removeTempDir(tempDir);
    }
  }
}

/** Result of a generic command: report file, then last line JSON, then exit code. */
export function parseGenericExternalTestResult(input: {
  stdout: string;
  exitCode: number;
  reportContent: string | null;
  fallbackName: string;
  errorOutput?: string;
}): ExternalTestStartResult {
  if (input.reportContent && input.reportContent.trim()) {
    const fromReport = parseTestReport(input.reportContent);
    // A report without any test (a command that crashed before its tests) proves nothing: the exit code decides
    if (fromReport && fromReport.length > 0) {
      return { runs: [], tests: fromReport };
    }
  }
  const lastLine = readLastLineJson(input.stdout);
  if (lastLine.kind === 'object') {
    const value = lastLine.value;
    const runs: ExternalTestRunRef[] = Array.isArray(value.runs)
      ? value.runs.filter((run: any) => run?.id || run?.url).map((run: any) => ({ id: String(run.id || run.url), url: run.url, label: run.label }))
      : [];
    if (Array.isArray(value.tests)) {
      return {
        runs,
        tests: value.tests.map((test: any) => ({
          name: String(test?.name || input.fallbackName),
          status: normalizeStatus(test?.status),
          ticket: test?.ticket ? String(test.ticket) : undefined,
          suite: test?.suite ? String(test.suite) : undefined,
          run: test?.url ? { id: String(test.id || test.url), url: test.url } : undefined,
          finishedAt: test?.finishedAt,
          message: test?.message,
        })),
      };
    }
    if (value.status) {
      return { runs, tests: [{ name: input.fallbackName, status: normalizeStatus(value.status), message: value.message }] };
    }
    if (runs.length > 0) {
      return { runs };
    }
  }
  return {
    runs: [],
    tests: [
      {
        name: input.fallbackName,
        status: input.exitCode === 0 ? 'passed' : 'failed',
        message: input.exitCode === 0 ? undefined : lastLines(input.errorOutput || input.stdout, 5),
      },
    ],
  };
}

/** A CTRF JSON report or a JUnit XML report. Null when the content is neither. */
export function parseTestReport(content: string): ExternalTestResult[] | null {
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    try {
      const report = JSON.parse(trimmed);
      const tests = report?.results?.tests;
      if (Array.isArray(tests)) {
        return tests.map((test: any) => ({
          name: String(test?.name || 'test'),
          status: normalizeStatus(test?.status),
          suite: test?.suite ? String(test.suite) : undefined,
          message: test?.message,
        }));
      }
    } catch {
      return null;
    }
    return null;
  }
  if (trimmed.startsWith('<')) {
    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      isArray: (name) => ['testsuite', 'testcase'].includes(name),
    });
    const xml = parser.parse(trimmed);
    const suites: any[] = xml?.testsuites?.testsuite || xml?.testsuite || [];
    const results: ExternalTestResult[] = [];
    for (const suite of suites) {
      for (const testCase of suite?.testcase || []) {
        const failed = testCase?.failure !== undefined || testCase?.error !== undefined;
        const skipped = testCase?.skipped !== undefined;
        const failure = testCase?.failure || testCase?.error;
        results.push({
          name: [testCase?.['@_classname'], testCase?.['@_name']].filter(Boolean).join('.') || 'test',
          status: failed ? 'failed' : skipped ? 'skipped' : 'passed',
          suite: suite?.['@_name'],
          message: failed ? String(failure?.['@_message'] || (typeof failure === 'string' ? failure : '')).slice(0, 500) || undefined : undefined,
        });
      }
    }
    return results;
  }
  return null;
}

/** Statuses of CTRF, JUnit tools and common test runners to the neutral ones. */
function normalizeStatus(status: unknown): ExternalTestStatus {
  const value = String(status || '').toLowerCase();
  if (['passed', 'pass', 'success', 'succeeded', 'ok', 'green'].includes(value)) {
    return 'passed';
  }
  if (['skipped', 'skip', 'pending', 'ignored'].includes(value)) {
    return 'skipped';
  }
  if (['running', 'executing', 'queued', 'in-progress', 'started', 'triggered'].includes(value)) {
    return 'running';
  }
  if (['missing', 'not-run', 'notrun'].includes(value)) {
    return 'missing';
  }
  return 'failed';
}

function lastLines(text: string, count: number): string | undefined {
  const lines = String(text || '').trim().split(/\r?\n/).filter((line) => line.trim() !== '');
  return lines.length > 0 ? lines.slice(-count).join('\n') : undefined;
}
