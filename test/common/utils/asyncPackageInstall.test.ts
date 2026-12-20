import { rejects } from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Org } from '@salesforce/core';
import { expect } from 'chai';
import sinon from 'sinon';
import { t } from '../../../src/common/utils/i18n.js';
import { runAsyncPackageInstall, submitPackageInstall } from '../../../src/common/utils/asyncPackageInstall.js';
import { runSilentCommand } from '../../../src/common/utils/silentCommandUtils.js';

describe('asynchronous package installation', () => {
  const version = '04t000000000001AAA';
  const id = '0Hf000000000001AAA';
  const start = { package: version, approve: true, async: true };
  const resume = { resume: true };
  const record = { Id: id, SubscriberPackageVersionKey: version, Status: 'IN_PROGRESS' };
  const rows = [{ SubscriberPackageVersionId: version.slice(0, 15) }];
  const retrieve = sinon.stub();
  const org = {
    getUsername: () => 'target',
    getOrgId: () => 'test-org',
    getConnection: () => ({ tooling: { retrieve } }),
  } as unknown as Org;
  const list = sinon.stub();
  const finish = sinon.stub();
  const run = sinon.stub();
  let root: string;
  const invoke = (flags: object, interactive = true) =>
    runAsyncPackageInstall(org, flags, interactive, list, finish, root, run);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'async-install-'));
    list.reset();
    list.resolves([]);
    finish.reset();
    retrieve.reset();
    retrieve.resolves(record);
    run.reset();
    run.resolves({ status: 0, stdout: JSON.stringify({ status: 0, result: record }) });
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('rejects duplicate request IDs even when parsing yields the expected package request', async () => {
    const stdout = JSON.stringify({ status: 0, result: record })
      .replace('"Id":', '"Id":"0Hf000000000002AAA","Id":');
    expect(JSON.parse(stdout).result).to.deep.equal(record);
    run.onFirstCall().resolves({ status: 0, stdout });
    await rejects(submitPackageInstall('target', version, run), { message: t('asyncJobUnknown') });

    // The same request in an unambiguous receipt must retain its exact ID.
    expect(await submitPackageInstall('target', version, run)).to.deep.equal(record);
  });

  it('keeps package logging overrides while requesting plain JSON', async () => {
    const quiet = { SF_LOG_LEVEL: 'fatal', FORCE_COLOR: '2' };
    await submitPackageInstall('target', version, run, undefined, quiet);
    const { env } = run.firstCall.args[2];
    expect(env.FORCE_COLOR).to.equal('0');
    expect(env.SF_LOG_LEVEL).to.equal('fatal');
    expect(env.PATH).to.equal(process.env.PATH);
    expect(quiet.FORCE_COLOR).to.equal('2');
  });

  for (const keyed of [false, true]) {
    it(`allows a delayed install receipt with a bounded timeout (keyed=${keyed})`, async () => {
      run.callsFake(async (_sf, _args, options) => {
        const deadline = options.timeoutMs ?? 30000;
        if (deadline < 31000) return { status: 1, stdout: '' };
        return { status: 0, stdout: JSON.stringify({ status: 0, result: record }) };
      });
      expect(await invoke(keyed ? { ...start, installationkey: 'fixture-key' } : start)).to.include({ id });
      expect(run.firstCall.args[2].timeoutMs).to.equal(120000);
    });
  }

  it('removes the key and refuses to replay a timed-out submission', async () => {
    run.callsFake((_sf, _args, options) =>
      runSilentCommand(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { ...options, timeoutMs: 200 }));
    await rejects(invoke({ ...start, installationkey: 'fixture-key' }));
    expect(await run.firstCall.returnValue).to.deep.equal({ status: 1, stdout: '', stderr: '' });
    const args = run.firstCall.args[1];
    expect(args.at(-2)).to.equal('--flags-dir');
    expect(existsSync(args.at(-1))).to.equal(false);
    await rejects(invoke(start));
    expect(run.callCount).to.equal(1);
  });

  it('requires approval and a valid version, then skips only an exact match', async () => {
    await rejects(invoke({ ...start, approve: false }));
    await rejects(invoke({ ...start, package: '04t' }));
    await rejects(invoke({ ...start, installationkey: 'invalid\nkey' }));
    expect(list.callCount).to.equal(0);
    list.resolves(rows);
    expect(await invoke(start)).to.deep.equal({ id: null, status: 'AlreadyInstalled', done: true, success: true });
    expect(run.callCount).to.equal(0);
    expect(readdirSync(root)).to.deep.equal([]);
  });

  it('submits once without waiting, keeps the key out of arguments and state and blocks duplicate submissions', async () => {
    const key = 'fixture-key';
    expect(await invoke({ ...start, installationkey: key })).to.deep.equal({ id, status: 'IN_PROGRESS', done: false });
    const args = run.firstCall.args[1];
    expect(args.slice(0, -2)).to.deep.equal(['package', 'install', '--package', version, '--target-org', 'target',
      '--security-type', 'AdminsOnly', '--no-prompt', '--wait', '0', '--publish-wait', '0', '--json']);
    expect(args.at(-2)).to.equal('--flags-dir');
    expect(existsSync(args.at(-1))).to.equal(false);
    for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (file.isFile()) expect(readFileSync(join(file.parentPath, file.name), 'utf8')).not.to.include(key);
    }
    await rejects(invoke(start));
    expect(run.callCount).to.equal(1);
    expect(finish.callCount).to.equal(0);
  });

  it('reports once per resume, retries stale inventory and finishes only after exact verification', async () => {
    await invoke(start);
    for (const Status of ['IN_PROGRESS', 'UNKNOWN']) {
      retrieve.resolves({ ...record, Status });
      expect(await invoke(resume)).to.include({ status: Status, done: false });
    }
    expect(retrieve.callCount).to.equal(2);
    expect(retrieve.firstCall.args).to.deep.equal(['PackageInstallRequest', id]);
    expect(list.callCount).to.equal(1);
    retrieve.resolves({ ...record, Status: 'SUCCESS' });
    list.resolves([{ SubscriberPackageVersionId: '04t000000000002AAA' }]);
    await rejects(invoke(resume));
    expect(finish.callCount).to.equal(0);
    list.resolves(rows);
    expect(await invoke(resume)).to.deep.equal({ id, status: 'SUCCESS', done: true, success: true });
    expect(finish.firstCall.args).to.deep.equal([rows, version, true]);
    await rejects(invoke(resume));
    expect(finish.callCount).to.equal(1);
    expect(run.callCount).to.equal(1);
  });

  it('redacts a lost receipt and refuses recovery or replay even with a successful matching request', async () => {
    run.resolves({ status: 1, stdout: 'private-output' });
    const unknown = { message: t('asyncJobUnknown') };
    await rejects(invoke(start, false), unknown);
    const pending = join(root, readdirSync(root)[0]);
    const state = join(pending, 'state.json');
    const { token } = JSON.parse(readFileSync(state, 'utf8'));
    const reconcile = { message: 'package:install ' + t('asyncJobReconcile', { pending, token }) };
    retrieve.resolves({ ...record, Status: 'SUCCESS' });
    list.resolves(rows);
    await rejects(invoke({ ...resume, 'job-id': id }), reconcile);
    await rejects(invoke(resume), reconcile);
    await rejects(invoke(start, false), unknown);
    expect(JSON.parse(readFileSync(state, 'utf8')).token).to.equal(token);
    expect(existsSync(join(pending, token, 'job'))).to.equal(false);
    expect(run.callCount).to.equal(1);
    expect(retrieve.callCount).to.equal(0);
    expect(list.callCount).to.equal(1);
    expect(finish.callCount).to.equal(0);
  });

  it('checks the saved request and version before completing an agent install once without configuration', async () => {
    await invoke(start, false);
    const recovery = { ...resume, 'job-id': id };
    await rejects(invoke({ ...resume, 'job-id': '0Hf000000000002AAA' }), { message: t('asyncJobMissing') });
    expect(retrieve.callCount).to.equal(0);
    retrieve.resolves({ ...record, SubscriberPackageVersionKey: '04t000000000002AAA' });
    await rejects(invoke(recovery), { message: t('asyncJobMissing') });
    expect(retrieve.callCount).to.equal(1);
    expect(finish.callCount).to.equal(0);
    retrieve.resolves({ ...record, Status: 'SUCCESS' });
    list.resolves(rows);
    expect(await invoke(recovery)).to.deep.equal({ id, status: 'SUCCESS', done: true, success: true });
    await rejects(invoke(recovery));
    expect(retrieve.callCount).to.equal(2);
    expect(list.callCount).to.equal(2);
    expect(run.callCount).to.equal(1);
    expect(finish.callCount).to.equal(1);
    expect(finish.firstCall.args).to.deep.equal([rows, version, false]);
  });

  it('rejects a different successful request for the same version and preserves the reservation', async () => {
    await invoke(start);
    list.resolves(rows);
    retrieve.resolves({ ...record, Id: '0Hf000000000002AAA', Status: 'SUCCESS' });
    await rejects(invoke(resume));
    expect(list.callCount).to.equal(1);
    expect(finish.callCount).to.equal(0);
    retrieve.resolves({ ...record, Status: 'SUCCESS' });
    expect(await invoke(resume)).to.include({ id, done: true, success: true });
    expect(run.callCount).to.equal(1);
  });

  it('releases terminal failures without refreshing inventory or saving configuration', async () => {
    await invoke(start);
    retrieve.resolves({ ...record, Status: 'ERROR', Errors: ['private-output'] });
    expect(await invoke(resume)).to.deep.equal({ id, status: 'ERROR', done: true, success: false });
    expect(list.callCount).to.equal(1);
    expect(finish.callCount).to.equal(0);
    expect(readdirSync(root)).to.deep.equal([]);
  });
});
