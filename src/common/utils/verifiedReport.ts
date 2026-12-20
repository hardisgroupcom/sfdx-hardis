import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { EOL } from 'node:os';
import { join, resolve } from 'node:path';
import { getReportDirectory } from '../../config/index.js';
import { ComponentSet, DeployResult, type MetadataApiDeployStatus } from '@salesforce/source-deploy-retrieve';
import type { readDeployStatus } from './asyncDeployPoll.js';
import { CoverageReporter, DefaultReportOptions, JUnitReporter,
  type CoverageReportFormats, type ApexTestResultOutcome } from '@salesforce/apex-node';

type Options = {
  resultsDir: string;
  junit?: boolean;
  coverage: string[];
  testLevel?: string;
  apiVersion?: number;
  warn: (message: string) => Promise<void>;
};
const list = <T>(v?: T | T[]): T[] => v == null ? [] : Array.isArray(v) ? v : [v];
const integer = (s: string) => Number.parseInt(s, 10);

type Snapshot = NonNullable<Awaited<ReturnType<typeof readDeployStatus>>>;

function coverageRecords(tests: MetadataApiDeployStatus['details']['runTestResult'], apiVersion = 0) {
  return list(tests?.codeCoverage).map(c => {
    const uncoveredLines = list(c.locationsNotCovered).map(l => integer(l.line));
    const start = uncoveredLines.length ? Math.min(...uncoveredLines) : 1;
    const total = integer(c.numLocations);
    const coveredLines = apiVersion >= 68 && c.locationsCovered !== undefined
      ? list(c.locationsCovered).map(l => integer(l.line))
      : Array.from(Array(total).keys(), i => start + i).filter(line => !uncoveredLines.includes(line));
    return { ApexClassOrTrigger: { Id: c.id, Name: c.name }, NumLinesCovered: total,
      NumLinesUncovered: integer(c.numLocationsNotCovered), Coverage: { coveredLines, uncoveredLines } };
  });
}

export async function verifiedPluginCoverage(snapshot: Snapshot, apiVersion: number) {
  const tests = (snapshot as unknown as MetadataApiDeployStatus).details?.runTestResult;
  if (!(Number(tests?.numTestsRun) > 0)) return;
  const records = coverageRecords(tests, apiVersion);
  if (!records.length) return;
  // Results directories and even deployment IDs can be shared across targets.
  const dir = mkdtempSync(resolve(await getReportDirectory(), 'validation-'));
  const file = 'apex-coverage-results.json';
  try {
    new CoverageReporter({ done: true, totalSize: records.length, records }, dir, 'no-map',
      { reportFormats: ['json'], reportOptions: { json: { file } } }).generateReports();
    return join(dir, file);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

export async function verifiedReport(snapshot: Snapshot, opts: Options) {
  // SDR types use SOAP strings where jsforce can return numbers. The reporters parse both.
  const deploy = new DeployResult(snapshot as unknown as MetadataApiDeployStatus, new ComponentSet());
  const { response, replacements } = deploy;
  const files = deploy.getFileResponses().slice().sort((a,b) => {
    if (a.type !== b.type || !a.filePath || !b.filePath) return a.type > b.type ? 1 : -1;
    if (a.filePath !== b.filePath) return a.filePath > b.filePath ? 1 : -1;
    return a.fullName > b.fullName ? 1 : -1;
  });
  const { resultsDir } = opts;
  const coverage = opts.coverage.map(name => {
    if (!Object.hasOwn(DefaultReportOptions, name)) throw new Error('Unsupported coverage formatter');
    return name as CoverageReportFormats;
  });
  const identity = { hostname: '***', orgId: '***', username: '***', userId: '***' };
  const tests = response.details?.runTestResult;
  if ((!response.numberTestsTotal && !opts.testLevel) || opts.testLevel === 'NoTestRun') {
    const warnings: string[] = [];
    if (coverage.length) warnings.push('`--coverage-formatters` was specified but no tests ran.');
    if (opts.junit) warnings.push('`--junit` was specified but no tests ran.');
    if (warnings.length) await opts.warn([...warnings,
      'You can ensure tests run by specifying `--test-level` and setting it to `RunSpecifiedTests`, `RunLocalTests` or `RunAllTestsInOrg`.'].join(EOL));
  }
  if (coverage.length) {
    const records = coverageRecords(tests, opts.apiVersion);
    const reportOptions = Object.fromEntries(coverage.map(name => {
      const defaults = DefaultReportOptions[name];
      const key = 'subdir' in defaults ? 'subdir' : 'file' in defaults ? 'file' : undefined;
      return [name, key ? { ...defaults, [key]: join('coverage', Reflect.get(defaults, key)) } : defaults];
    }));
    mkdirSync(resultsDir, { recursive: true });
    new CoverageReporter({ done: true, totalSize: records.length, records }, resultsDir, 'no-map',
      { reportFormats: coverage, reportOptions }).generateReports();
  }
  if (opts.junit) {
    if (!tests) throw new Error('No test results found');
    const testsRan = integer(tests.numTestsRun);
    const failing = integer(tests.numFailures);
    const time = Number.parseFloat(tests.totalTime);
    if (testsRan > 0) {
      const xml = new JUnitReporter().format({
        summary: {
          commandTimeInMs: 0, failRate: (failing / testsRan * 100).toFixed(2) + '%', failing,
          hostname: identity.hostname, orgId: identity.orgId, outcome: '',
          passRate: failing ? ((1 - failing / testsRan) * 100).toFixed(2) + '%' : '100%',
          passing: testsRan - failing, skipRate: '', skipped: 0, testExecutionTimeInMs: time,
          testRunId: '', testStartTime: new Date().toISOString(), testTotalTimeInMs: time,
          testsRan, userId: identity.userId, username: identity.username,
        },
        tests: [...list(tests.successes), ...list(tests.failures)].map(row => {
          const message = 'message' in row && typeof row.message === 'string' && row.message || null;
          return { id: row.id, apexClass: { id: row.id, name: row.name, fullName: row.name, namespacePrefix: '' },
            apexLogId: '', asyncApexJobId: '', fullName: row.name, methodName: row.methodName, message,
            outcome: (message ? 'Fail' : 'Pass') as ApexTestResultOutcome,
            queueItemId: '', runTime: integer(row.time), stackTrace: 'stackTrace' in row && typeof row.stackTrace === 'string' ? row.stackTrace : null,
            testTimestamp: '' };
        }),
      });
      mkdirSync(join(resultsDir, 'junit'), { recursive: true });
      writeFileSync(join(resultsDir, 'junit', 'junit.xml'), xml);
    }
  }
  return { ...response, files, ...(replacements?.size ? { replacements: Object.fromEntries(replacements) } : {}) };
}
