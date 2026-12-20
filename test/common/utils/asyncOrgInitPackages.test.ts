import { strict as assert } from 'node:assert';
import { getEventListeners } from 'node:events';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AuthInfo, Connection } from '@salesforce/core';
import sinon from 'sinon';
import { MetadataUtils } from '../../../src/common/metadata-utils/index.js';
import { runAsyncOrgInit, runOrgInitToCompletion } from '../../../src/common/utils/asyncOrgInit.js';
import { commandSignal } from '../../../src/common/utils/commandSignal.js';
import { withInstallationKey } from '../../../src/common/utils/installationKey.js';
import { runOrgInitSteps, type OrgInitRunOptions } from '../../../src/common/utils/orgInitUtils.js';
import { setupTmpDir } from './actionTestHelper.js';

describe('package requests in async org initialization', () => {
  const tmp = setupTmpDir('async-init-packages');
  const first = '04t000000000001AAA';
  const second = '04t000000000002AAA';
  const record = { Id: '0Hf000000000001AAA', SubscriberPackageVersionKey: first, Status: 'SUCCESS' };
  const row = (SubscriberPackageVersionId: string) => ({ SubscriberPackageVersionId });
  const submit = sinon.stub();
  const retrieve = sinon.stub();
  const query = sinon.stub();
  let list: sinon.SinonStub;
  let options: OrgInitRunOptions;
  const run = (id?: string) => runAsyncOrgInit('test', options, id ? { id } : undefined, tmp.getDir(), submit);
  beforeEach(() => {
    options = {
      orgUsername: 'target', orgType: 'scratch', phase: 'all',
      config: {
        orgInitSteps: [{ id: 'packages', type: 'install-packages',
          waitFor: [{ soql: 'SELECT Id FROM Account', until: 'has-rows' }] }],
        installedPackages: [{ installOnScratchOrgs: false }, { ...row(first), SecurityType: 'AllUsers', installationkey: 'fixture-key' }, row(second)],
      },
    };
    sinon.stub(AuthInfo, 'create').resolves({} as any);
    sinon.stub(Connection, 'create').resolves({ tooling: { retrieve }, query } as any);
    sinon.stub(MetadataUtils, 'installPackagesOnOrg').rejects(new Error('blocking action'));
    list = sinon.stub(MetadataUtils, 'listInstalledPackages').resolves([]);
    submit.reset();
    submit.resolves({ status: 0, stdout: JSON.stringify({ status: 0, result: record }) });
    retrieve.reset();
    retrieve.resolves(record);
    query.reset();
    query.resolves({ totalSize: 1, records: [], done: true });
  });
  afterEach(() => sinon.restore());

  it('keeps ordinary package handling targeted without holding global state or saving keys', async () => {
    const previous = globalThis.jsForceConn;
    const target = process.env.SF_TARGET_ORG;
    let keptConnection = false;
    let keptTarget = false;
    const install = MetadataUtils.installPackagesOnOrg as sinon.SinonStub;
    install.callsFake(async (packages, username, _provider, context) => {
      assert.equal(packages, options.config.installedPackages);
      assert.equal(username, options.orgUsername);
      assert.equal(context, 'scratch');
      keptConnection = globalThis.jsForceConn === previous;
      keptTarget = process.env.SF_TARGET_ORG === target;
      assert.equal(query.callCount, 0);
      for (const file of readdirSync(tmp.getDir(), { recursive: true, withFileTypes: true })) {
        if (file.isFile()) assert.doesNotMatch(readFileSync(join(file.parentPath, file.name), 'utf8'), /fixture-key|target/);
      }
    });
    const results = await runOrgInitToCompletion('test', options, await Connection.create({} as any), tmp.getDir());
    assert.equal(results[0].status, 'success');
    assert.equal(install.callCount, 1);
    assert.ok(keptConnection, 'package installation replaced the global connection');
    assert.ok(keptTarget, 'package installation changed SF_TARGET_ORG');
    assert.equal(query.callCount, 1);
  });

  it('removes the key directory and process listeners when installation rejects', async () => {
    const listeners = () => ['exit', 'SIGINT', 'SIGTERM'].map(event => process.listeners(event));
    const before = listeners();
    let keyDir = '';
    await assert.rejects(withInstallationKey('fixture-key', async dir => {
      keyDir = dir;
      throw new Error('installation failed');
    }), /installation failed/);
    assert.ok(keyDir);
    assert.equal(existsSync(keyDir), false);
    assert.deepEqual(listeners(), before);
  });

  it('leaves the request available for resume when already interrupted', async () => {
    const { id } = await run();
    const signal = AbortSignal.abort();
    await assert.rejects(commandSignal.run(signal, () => run(id)), error => error === signal.reason);
    assert.equal(retrieve.callCount, 0);
    retrieve.resolves({ ...record, Status: 'IN_PROGRESS' });
    assert.equal((await run(id)).done, false);
    assert.equal(retrieve.callCount, 1);
    assert.equal(submit.callCount, 1);
  });

  it('detaches the abort listener after package submission', async () => {
    const { signal } = new AbortController();
    await commandSignal.run(signal, () => run());
    assert.equal(getEventListeners(signal, 'abort').length, 0);
  });

  it('restores the scratch environment after package failure', async () => {
    const previous = globalThis.jsForceConn;
    const keys = ['SF_TARGET_ORG', 'SFDX_HARDIS_ORG_USERNAME', 'SFDX_HARDIS_ORG_TYPE'];
    const before = keys.map(key => process.env[key]);
    await assert.rejects(runOrgInitSteps(options), /blocking action/);
    for (const [index, key] of keys.entries()) {
      assert.ok(process.env[key] === before[index], `${key} was not restored`);
    }
    assert.ok(globalThis.jsForceConn === previous, 'global connection was not restored');
  });

  it('verifies each request before advancing and defers waitFor until all pins succeed', async () => {
    const { id, done } = await run();
    assert.equal(done, false);
    const args = submit.firstCall.args[1];
    assert.equal(args[args.indexOf('--security-type') + 1], 'AllUsers');
    assert.equal(args[args.indexOf('--wait') + 1], '0');
    assert.equal(existsSync(args.at(-1)), false);
    assert.ok(!args.includes('fixture-key'));
    for (const file of readdirSync(tmp.getDir(), { recursive: true, withFileTypes: true })) {
      if (file.isFile()) assert.doesNotMatch(readFileSync(join(file.parentPath, file.name), 'utf8'), /fixture-key|target/);
    }
    await assert.rejects(run());
    assert.equal(retrieve.callCount, 0);
    retrieve.resolves({ ...record, Status: 'IN_PROGRESS' });
    await run(id);
    retrieve.resolves({ ...record, SubscriberPackageVersionKey: second });
    await assert.rejects(run(id));
    retrieve.resolves(record);
    await assert.rejects(run(id));
    list.resolves([row(first.slice(0, 15))]);
    await run(id);
    assert.equal(submit.callCount, 1);
    assert.equal(retrieve.callCount, 4);
    const next = { ...record, Id: '0Hf000000000002AAA', SubscriberPackageVersionKey: second };
    submit.resolves({ status: 0, stdout: JSON.stringify({ status: 0, result: next }) });
    await run(id);
    assert.ok(submit.secondCall.args[1].includes(second));
    retrieve.resolves(next);
    list.resolves([row(first), row(second)]);
    await run(id);
    assert.equal(query.callCount, 0);
    assert.equal((await run(id)).success, true);
    assert.equal(query.callCount, 1);
    assert.equal(submit.callCount, 2);
  });

  it('keeps a failed client receipt separate from the interrupted init claim', async () => {
    submit.resolves({ status: 130, stdout: JSON.stringify({ status: 0, result: record }), stderr: '' });
    await assert.rejects(run(), error => !String(error).includes(record.Id));
    const running = readdirSync(tmp.getDir()).find(name => name.endsWith('.running'));
    assert.ok(running);
    const candidate = join(tmp.getDir(), running + '.candidate');
    assert.ok(existsSync(candidate), 'expected the interrupted submission receipt');
    assert.equal(readFileSync(candidate, 'utf8'), record.Id);
    await assert.rejects(runAsyncOrgInit('test', options, {}, tmp.getDir(), submit), /interrupted/);
    assert.equal(submit.callCount, 1);
  });

  it('holds ambiguous submissions even when failure is allowed', async () => {
    options.config.orgInitSteps[0].allowFailure = true;
    submit.resolves({ status: 1, stdout: 'fixture-key' });
    await assert.rejects(run(), error => !String(error).includes('fixture-key'));
    await assert.rejects(runAsyncOrgInit('test', options, {}, tmp.getDir(), submit), /interrupted/);
    assert.equal(submit.callCount, 1);
  });

  it('rejects invalid later pins before reserving or submitting', async () => {
    options.config.installedPackages.push(row('invalid'));
    await assert.rejects(run(), /version ID/);
    assert.deepEqual(readdirSync(tmp.getDir()), []);
    assert.equal(list.callCount, 0);
  });

  it('does not submit on inventory failure and resumes safely after a read error', async () => {
    list.onFirstCall().rejects(new Error('offline'));
    await assert.rejects(run(), /offline/);
    assert.equal(submit.callCount, 0);
    const { id } = await runAsyncOrgInit('test', options, {}, tmp.getDir(), submit);
    retrieve.onFirstCall().rejects(new Error('offline'));
    await assert.rejects(run(id), /offline/);
    list.resolves([row(first), row(second)]);
    await run(id);
    assert.equal((await run(id)).success, true);
    assert.equal(submit.callCount, 1);
  });

  it('keeps sandbox pins and skips exact installed versions', async () => {
    options.orgType = 'sandbox';
    options.config.installedPackages = [{ ...row(first), installOnScratchOrgs: false }, row(second)];
    list.resolves([row(second)]);
    const { id } = await run();
    assert.ok(submit.firstCall.args[1].includes(first));
    list.resolves([row(first), row(second)]);
    await run(id);
    assert.equal((await run(id)).success, true);
    assert.equal(submit.callCount, 1);
  });

  for (const allowFailure of [true, false]) {
    it(`handles terminal errors with allowFailure=${allowFailure} and skips waitFor`, async () => {
      options.config.orgInitSteps[0].allowFailure = allowFailure;
      const { id } = await run();
      retrieve.resolves({ ...record, Status: 'ERROR' });
      if (allowFailure) assert.equal((await run(id)).success, true);
      else await assert.rejects(run(id));
      assert.equal(query.callCount, 0);
      assert.equal(submit.callCount, 1);
    });
  }
});
