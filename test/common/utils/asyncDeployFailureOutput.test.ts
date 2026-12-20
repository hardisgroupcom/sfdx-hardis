import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { t } from '../../../src/common/utils/i18n.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { AiProvider } from '../../../src/common/aiProvider/index.js';

const id = '0Af000000000001AAA';
const compileError = { componentType: 'ApexClass', fullName: 'Example', problem: 'Compile error', success: false, problemType: 'Error' };

async function check(report: object, flags: object, resume = false) {
  const dir = mkdtempSync(join(tmpdir(), 'raw-failure-'));
  const previous = process.exitCode;
  const previousNoTruncate = process.env.NO_TRUNCATE_LOGS;
  const available = AiProvider.isAiAvailable;
  const logs: string[] = [];
  try {
    delete process.env.NO_TRUNCATE_LOGS;
    AiProvider.isAiAvailable = async () => false;
    const org = { getUsername: () => 'fixture@example.invalid', getOrgId: () => 'synthetic-org',
      getConnection: () => ({ getApiVersion: () => '66.0', metadata: { checkDeployStatus: async () => ({ id, done: true, checkOnly: true, success: false, status: 'Failed', ...report }) } }) };
    const invoke = (extra: object) => runAsyncDeploy({ argv: [], ux: { log: (line: string) => logs.push(line) } } as any, 'validate',
      { 'target-org': org, json: false, 'metadata-dir': 'fixture.zip', ...flags, ...extra } as any,
      new AsyncJob<any>('fixture', 'validate', (value: string) => value === id, dir), async () => ({ id }), {
        emitDeploymentStartEvent: async () => {}, buildCheckDeployCommitSummary: async () => {}, setPullRequestData: () => {},
        executePrePostCommands: async () => {}, emitSalesforceRunEvent: async () => {}, checkDeploymentOrgCoverage: async () => assert.fail(),
        handlePostDeploymentNotifications: async () => assert.fail(), comment: async () => {},
      }, async () => assert.fail('native report'), async () => assert.fail('shared coverage'), 1, () => assert.fail('cache'));
    let result = await invoke({ async: resume });
    if (resume) result = await invoke({ resume: true, 'job-id': id });
    assert.equal(process.exitCode, 1);
    return { result, logs: logs.map(stripVTControlCharacters) };
  } finally {
    if (previousNoTruncate === undefined) delete process.env.NO_TRUNCATE_LOGS;
    else process.env.NO_TRUNCATE_LOGS = previousNoTruncate;
    AiProvider.isAiAvailable = available;
    process.exitCode = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('local check-only failure output', () => {
  it('keeps analysed component errors when deployment tips recognise them', async () => {
    const { result } = await check({ details: { componentSuccesses: [], componentFailures: [compileError] } }, { junit: false });
    const output = stripVTControlCharacters(result.outputstring);
    assert.match(output, /ApexClass Example: Compile error/);
    assert.match(output, /^Deployment check summary for metadata-deployment\n/);
    assert.doesNotMatch(output, /^Example: Compile error$/m);
  });
  it('renders the analysed summary, never the raw report, when no error can be identified', async () => {
    const { result } = await check({ details: { componentSuccesses: [], componentFailures: [] } }, { junit: false });
    const output = stripVTControlCharacters(result.outputstring);
    assert.match(output, /^Deployment check summary for metadata-deployment\n/);
    assert.match(output, /\nStatus: Failed\n/);
    assert.doesNotMatch(output, /"status"\s*:/);
  });
  it('logs the local report failure when an asynchronous check is resumed', async () => {
    const { result, logs } = await check({ details: { componentSuccesses: [], componentFailures: [compileError] } },
      { junit: true, 'results-dir': '' }, true);
    assert.equal(result.reportError, t('asyncJobLocalReportFailed'));
    assert.equal(logs.filter(line => line === '[sfdx-hardis] ' + t('asyncJobLocalReportFailed')).length, 1);
  });
});
