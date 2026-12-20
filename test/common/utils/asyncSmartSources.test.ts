import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reserveSmartSources } from '../../../src/common/utils/asyncSmartDeploy.js';

describe('Smart checkout ownership', () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'smart-test-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const reserve = () => reserveSmartSources(root, 0, root);
  const lock = () => join(root, readdirSync(root)[0]);
  const marker = () => readdirSync(lock())[0];

  function interrupted(foreign = false) {
    const child = spawnSync(process.execPath, ['--version']);
    assert.equal(child.status, 0);
    const name = marker();
    const next = name.replace('-' + process.pid + '-', '-' + child.pid + '-');
    assert.notEqual(next, name);
    renameSync(join(lock(), name), join(lock(), foreign ? next.replace(/^[a-f0-9]{64}/, '0'.repeat(64)) : next));
  }

  it('reclaims only a clean checkout after local process exit', async () => {
    const release = await reserve();
    interrupted();
    const successor = await reserve();
    release();
    await assert.rejects(reserve(), /Smart checkout/);
    successor();
    assert.deepEqual(readdirSync(root), []);
  });

  it('retains interrupted staging even with a dead owner', async () => {
    const release = await reserve();
    release.staging();
    interrupted();
    const original = marker();
    await assert.rejects(reserve(), /restore/);
    assert.equal(marker(), original);
  });

  it('allows recovery during upload when staging made no changes', async () => {
    const release = await reserve();
    release.staging();
    release.staging(false);
    interrupted();
    (await reserve())();
  });

  it('leaves malformed ownership evidence intact', async () => {
    await reserve();
    renameSync(join(lock(), marker()), join(lock(), 'unknown.clean'));
    await assert.rejects(reserve(), /restore/);
    assert.deepEqual(readdirSync(lock()), ['unknown.clean']);
  });

  it('protects a foreign owner even if its PID is absent here', async () => {
    await reserve();
    interrupted(true);
    const original = marker();
    await assert.rejects(reserve(), /Smart checkout/);
    assert.equal(marker(), original);
  });

  it('protects active staging until restoration', async () => {
    const release = await reserve();
    release.staging();
    await assert.rejects(reserve(), /Smart checkout/);
    release();
    (await reserve())();
  });

  it('reports an ownerless legacy directory without removing it', async () => {
    const release = await reserve();
    const dir = lock();
    release();
    mkdirSync(dir);
    await assert.rejects(reserve(), /restore/);
    assert.deepEqual(readdirSync(dir), []);
  });
});
