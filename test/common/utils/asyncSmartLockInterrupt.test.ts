import { strict as assert } from 'node:assert';
import { getEventListeners } from 'node:events';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commandSignal } from '../../../src/common/utils/asyncCommand.js';
import { reserveSmartSources } from '../../../src/common/utils/asyncSmartDeploy.js';

describe('Smart checkout interruption', () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'smart-interrupt-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('does not acquire a free checkout after cancellation', async () => {
    const signal = AbortSignal.abort();
    await assert.rejects(commandSignal.run(signal, () => reserveSmartSources(root, 0, root)),
      error => error === signal.reason);
    assert.deepEqual(readdirSync(root), []);
  });

  it('interrupts the retry timer and preserves the staging owner', async () => {
    const release = await reserveSmartSources(root, 0, root);
    release.staging();
    const lock = join(root, readdirSync(root)[0]);
    const markers = readdirSync(lock);
    const controller = new AbortController();
    const { signal } = controller;
    const waiter = commandSignal.run(signal, () => reserveSmartSources(root, 1000, root));
    // Wait for the retry delay to start, including on hosts that query the boot ID asynchronously.
    const timer = setInterval(() => {
      if (getEventListeners(signal, 'abort').length) controller.abort();
    }, 5);
    try {
      await assert.rejects(waiter, error => signal.aborted && error === signal.reason);
      assert.deepEqual(getEventListeners(signal, 'abort'), []);
      assert.deepEqual(readdirSync(lock), markers);
    } finally {
      clearInterval(timer);
      release();
    }
    assert.deepEqual(readdirSync(root), []);
  });
});
