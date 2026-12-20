import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { dirname } from 'node:path';
import type { Connection } from '@salesforce/core';
import sinon from 'sinon';
import { MetadataUtils } from '../../../src/common/metadata-utils/index.js';
import { advanceInitPackages, type PackageProgress } from '../../../src/common/utils/asyncOrgInitPackages.js';
import { commandSignal } from '../../../src/common/utils/commandSignal.js';

describe('interrupting async init package submission', () => {
  const version = '04t000000000001AAA';
  const Id = '0Hf000000000001AAA';
  const reply = { status: 0, stdout: JSON.stringify({ status: 0, result: { Id } }) };
  const submit = sinon.stub();
  const release = sinon.spy();
  let inventory: sinon.SinonStub;
  let controller: AbortController;
  let state: PackageProgress;
  const advance = (key = '') => commandSignal.run(controller.signal, () =>
    advanceInitPackages([{ version, key, securityType: 'AdminsOnly' }], state, 'target', release, {} as Connection, submit));

  beforeEach(() => {
    controller = new AbortController();
    state = { index: 0 };
    inventory = sinon.stub(MetadataUtils, 'listInstalledPackages').resolves([]);
    release.resetHistory();
    submit.reset();
    submit.resolves(reply);
  });
  afterEach(() => {
    sinon.restore();
    syncBuiltinESMExports();
  });

  it('releases without reading inventory if interrupted during connection setup', async () => {
    controller.abort();
    await assert.rejects(advance(), error => error === controller.signal.reason);
    sinon.assert.notCalled(inventory);
    sinon.assert.notCalled(submit);
    sinon.assert.calledOnce(release);
  });

  it('stops before preparing a key when inventory completes after interruption', async () => {
    inventory.callsFake(async () => {
      controller.abort();
      return [];
    });
    const write = sinon.spy(fs, 'writeFile');
    syncBuiltinESMExports();
    await assert.rejects(advance('fixture-key'), error => error === controller.signal.reason);
    sinon.assert.notCalled(write);
    sinon.assert.notCalled(submit);
    sinon.assert.calledOnce(release);
    assert.deepEqual(state, { index: 0 });
  });

  it('removes the prepared key and releases the claim without dispatch', async () => {
    const write = fs.writeFile;
    let directory = '';
    sinon.stub(fs, 'writeFile').callsFake(async (file, data, options) => {
      await write(file, data, options);
      directory = dirname(String(file));
      controller.abort();
    });
    syncBuiltinESMExports();
    await assert.rejects(advance('fixture-key'), error => error === controller.signal.reason);
    assert.ok(directory);
    assert.equal(existsSync(directory), false);
    sinon.assert.notCalled(submit);
    sinon.assert.calledOnce(release);
  });

  it('releases a failed key setup before dispatch', async () => {
    sinon.stub(fs, 'writeFile').rejects(new Error('write failed'));
    syncBuiltinESMExports();
    await assert.rejects(advance('fixture-key'));
    sinon.assert.notCalled(submit);
    sinon.assert.calledOnce(release);
  });

  it('keeps the exact receipt after interruption during submission', async () => {
    submit.callsFake(async () => {
      controller.abort();
      return reply;
    });
    assert.equal(await advance('fixture-key'), 'pending');
    assert.deepEqual(state, { index: 0, request: Id });
    sinon.assert.calledOnce(submit);
    sinon.assert.notCalled(release);
  });

  it('holds the claim when dispatch rejects with the abort reason', async () => {
    submit.callsFake(async () => {
      controller.abort();
      throw controller.signal.reason;
    });
    await assert.rejects(advance(), error => error !== controller.signal.reason);
    sinon.assert.calledOnce(submit);
    sinon.assert.notCalled(release);
    assert.deepEqual(state, { index: 0 });
  });
});
