import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Parser } from '@oclif/core';
import Start from '../../../src/commands/hardis/project/deploy/start.js';
import Validate from '../../../src/commands/hardis/project/deploy/validate.js';
import { runAsyncDeploy, runDeployJson, submissionArgs } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob, NoSubmission } from '../../../src/common/utils/asyncJob.js';

describe('deployment submission diagnostics', () => {
  const originalExit = process.exitCode;
  const org = { getUsername: () => 'fixture@example.invalid' };
  const noop = async () => {};
  const actions = {
    emitDeploymentStartEvent: noop, executePrePostCommands: noop, buildCheckDeployCommitSummary: noop,
    setPullRequestData: noop, emitSalesforceRunEvent: noop, checkDeploymentOrgCoverage: noop,
    handlePostDeploymentNotifications: noop, comment: noop,
  };
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'deploy-submit-')); });
  afterEach(() => {
    process.exitCode = originalExit;
    rmSync(root, { recursive: true, force: true });
  });

  for (const command of ['start', 'validate'] as const) {
    const flags = { ...(command === 'start' ? Start : Validate).flags };
    delete flags['target-org'];
    const parse = (argv: string[]) => Parser.parse(argv, { flags, strict: true });
    it(command + ' forwards decimal and legacy integer overrides and leaves defaults alone', async () => {
      for (const version of ['68.0', '68', 68]) {
        const parsed = typeof version === 'number' ? { 'api-version': version } : (await parse(['-a', version])).flags;
        assert.deepEqual(submissionArgs(command, { ...parsed, 'target-org': org }),
          [command, '--async', '--target-org', org.getUsername(), '--api-version', '68.0']);
      }
      assert.ok(!submissionArgs(command, { ...(await parse([])).flags, 'target-org': org }).includes('--api-version'));
      await assert.rejects(parse(['--api-version', '68.5']));
    });

    for (const asyncMode of [false, true]) {
      it(command + ' stops before spawning sf for a missing manifest, async=' + asyncMode, async () => {
        const result = runAsyncDeploy({ argv: [] } as any, command,
          { 'target-org': org, async: asyncMode, manifest: join(root, 'missing.xml') },
          new AsyncJob<any>('org', command, () => false, root), undefined, actions);
        if (asyncMode) await assert.rejects(result, /ENOENT.*missing\.xml/);
        else assert.match((await result).outputstring, /ENOENT.*missing\.xml/);
        assert.equal(process.exitCode, 1);
        assert.deepEqual(readdirSync(root), []);
      });

      const invoke = (response: any) => runAsyncDeploy({ argv: [] } as any, command,
        { 'target-org': org, async: asyncMode, manifest: 'missing.xml', 'api-version': '68.0' },
        new AsyncJob<any>('org', command, () => false, root),
        (args, warnings) => runDeployJson(args, warnings, async () =>
          ({ status: response.status, stdout: JSON.stringify(response), stderr: '' })), actions);
      it(command + ' preserves local errors and permits retry, async=' + asyncMode, async () => {
        for (const response of [
          { status: 2, exitCode: 2, name: 'InvalidApiVersionError', message: 'Parsing --api-version \n\t68 is not a valid API version.' },
          { status: 2, exitCode: 2, name: 'Error', message: 'Parsing --manifest \n\tNo file found at missing.xml\nSee more help with --help' },
          { status: 1, name: 'SfError', message: 'The specified manifest file could not be found' },
        ]) {
          if (asyncMode) await assert.rejects(invoke(response), { message: response.message });
          else assert.equal((await invoke(response)).outputstring, response.message);
          assert.equal(process.exitCode, response.status);
          assert.deepEqual(readdirSync(root), []);
        }
      });
      it(command + ' holds ambiguous failures with the diagnostic, async=' + asyncMode, async () => {
        const response = { status: 1, name: 'SfError', message: 'Connection lost after upload' };
        if (asyncMode) await assert.rejects(invoke(response), /Connection lost after upload/);
        else assert.match((await invoke(response)).outputstring, /Connection lost after upload/);
        assert.equal(readdirSync(root).length, 1);
        await assert.rejects(invoke(response));
      });
    }
  }

  it('requires a consistent parser failure without a receipt', async () => {
    for (const extra of [{ id: 'unexpected' }, { result: {} }, { status: 1 }, { exitCode: 1 }, { jobId: 'unexpected' }]) {
      await assert.rejects(runDeployJson(['start', '--api-version', '68'], [], async () => ({
        status: 2, stderr: '', stdout: JSON.stringify({ status: 2, exitCode: 2, name: 'InvalidApiVersionError',
          message: 'Parsing --api-version \n\t68 is not a valid API version.', ...extra }),
      })), error => !(error instanceof NoSubmission));
    }
  });
});
