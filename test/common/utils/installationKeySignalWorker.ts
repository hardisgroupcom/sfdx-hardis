import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Org } from '@salesforce/core';
import { withInstallationKey } from '../../../src/common/utils/installationKey.js';

const [root, mode, signal] = process.argv.slice(2) as [string, string, 'SIGINT' | 'SIGTERM'];
const key = 'fixture-install-key';
const interrupt = () => process.emit(signal, signal);
const record = (dir: string) => {
  assert.ok(readFileSync(join(dir, 'installation-key'), 'utf8') === key);
  // A replay must fail even if the second submission returns the same request ID.
  writeFileSync(join(root, 'key-dir'), dir, { flag: 'wx' });
};

if (mode === 'legacy') {
  await withInstallationKey(key, async dir => {
    record(dir);
    if (process.platform === 'win32') return interrupt();
    // Keep the key in scope until the OS delivers the signal.
    process.kill(process.pid, signal);
    await delay(5000);
  });
  assert.fail('Expected a hard exit');
}

// Legacy installs do not need to boot the Salesforce command framework.
const { AsyncCommand } = await import('../../../src/common/utils/asyncCommand.js');
const { runAsyncPackageInstall } = await import('../../../src/common/utils/asyncPackageInstall.js');

class Probe extends AsyncCommand {
  public static requiresProject = false;

  public async run() {
    const org = { getUsername: () => 'target', getOrgId: () => 'fixture' } as unknown as Org;
    const flags = { package: '04t000000000001AAA', approve: true, installationkey: key };
    return runAsyncPackageInstall(org, flags, false, async () => [], async () => {}, root, async (_, args) => {
      const dir = args[args.indexOf('--flags-dir') + 1];
      record(dir);
      interrupt();
      if (mode === 'double') interrupt();
      assert.ok(existsSync(dir));
      return { status: 0, stdout: JSON.stringify({ status: 0, result: { Id: '0Hf000000000001AAA', Status: 'IN_PROGRESS' } }), stderr: '' };
    });
  }
}

try {
  await Probe.run([], { root: process.cwd() });
  assert.fail('Expected an interrupt');
} catch (error: any) {
  assert.equal(error.oclif?.exit, 130);
  assert.ok(!existsSync(readFileSync(join(root, 'key-dir'), 'utf8')));
  writeFileSync(join(root, 'unwound'), '');
  process.exitCode = 130;
}
