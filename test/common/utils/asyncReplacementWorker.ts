import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReplacementFileBackup } from '../../../src/common/replacementRules/engine/fileBackup.js';
import { AsyncCommand } from '../../../src/common/utils/asyncCommand.js';
import { reserveSmartSources, runSmartCheck } from '../../../src/common/utils/asyncSmartDeploy.js';

const [root, mode] = process.argv.slice(2);
const file = join(root, 'source');
const backup = new ReplacementFileBackup();
async function stage() {
  writeFileSync(file, 'original');
  await backup.backupFile(file);
  writeFileSync(file, 'staged');
}

class Probe extends AsyncCommand {
  public async run() {
    const org = { getOrgId: () => 'fixture', getUsername: () => 'target', getConnection: () => assert.fail() };
    return runSmartCheck(org, { async: true, check: true }, async plan => {
      const release = await reserveSmartSources(root, 0, root);
      release.staging();
      await stage();
      plan.args = ['start'];
      plan.context = { testlevel: 'RunLocalTests', testClasses: '', label: 'check', delta: false, started: 1 };
      plan.restore = () => {
        assert.equal(backup.restore(), 1);
        release();
      };
    }, async () => assert.fail(), undefined, async () => {
      const signal = mode === 'unknown' ? 'SIGTERM' : 'SIGINT';
      process.emit(signal, signal);
      writeFileSync(join(root, 'during'), readFileSync(file));
      if (mode === 'double') process.emit('SIGINT', 'SIGINT');
      if (mode === 'unknown') throw new Error('Lost submission response');
      return { status: 0, stdout: JSON.stringify({ status: 0, result: { id: '0Af000000000001AAA' } }), stderr: '' };
    });
  }
}

if (mode === 'legacy') {
  await stage();
  process.emit('SIGTERM', 'SIGTERM');
  assert.fail('Expected immediate exit');
} else {
  try {
    await Probe.run([], { root: process.cwd() });
    assert.fail('Expected command interruption');
  } catch (error: any) {
    process.exitCode = error.oclif?.exit ?? 1;
  }
}
