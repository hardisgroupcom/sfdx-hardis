import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(import.meta.url);
if (process.argv[1] === worker) {
  const [root, mode] = process.argv.slice(2);
  const { AsyncCommand, commandSignal } = await import('../../../src/common/utils/asyncCommand.js');
  const { AsyncJob } = await import('../../../src/common/utils/asyncJob.js');

  class Probe extends AsyncCommand {
    public static requiresProject = false;

    public async run() {
      const job = new AsyncJob('fixture', 'start', id => id === 'saved', join(root, 'jobs'));
      const receipt = await job.start({}, async () => {}, async () => 'saved');
      if (mode === 'success') return receipt;
      process.once('exit', () => writeFileSync(join(root, 'cleanup'), 'done'));
      process.emit('SIGINT', 'SIGINT');
      assert.equal(commandSignal.getStore()?.aborted, true);
      if (mode === 'repeat') {
        process.emit('SIGTERM', 'SIGTERM');
        assert.fail('Second interrupt returned');
      }
      return receipt;
    }
  }

  try {
    await Probe.run(['--json'], { root: process.cwd() });
  } catch (error: any) {
    if (!error.oclif?.exit) throw error;
    process.exitCode = error.oclif.exit;
  }
} else {
  describe('shared async command output', () => {
    for (const mode of ['success', 'late', 'repeat']) {
      it(mode + ' preserves the receipt and agrees with the process status', () => {
        const root = mkdtempSync(join(tmpdir(), 'async-command-'));
        try {
          const child = spawnSync(process.execPath, ['--import', 'tsx/esm', worker, root, mode], {
            encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL',
            env: {
              ...process.env, HOME: root, SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true',
              NO_COLOR: undefined, NODE_DISABLE_COLORS: undefined, TERM: 'xterm-256color', FORCE_COLOR: '2',
            },
          });
          assert.ifError(child.error);
          assert.equal(child.status, mode === 'success' ? 0 : 130, child.stderr);
          const jobs = join(root, 'jobs');
          const receipt = readdirSync(jobs, { recursive: true }).find(file => file.toString().endsWith('job'));
          assert.ok(receipt);
          assert.equal(readFileSync(join(jobs, receipt.toString()), 'utf8'), 'saved');
          if (mode !== 'success') assert.equal(readFileSync(join(root, 'cleanup'), 'utf8'), 'done');
          if (mode === 'repeat') assert.equal(child.stdout, '');
          else {
            const output = JSON.parse(child.stdout);
            assert.equal(output.status, child.status);
            assert.deepEqual(output.result, { id: 'saved', status: 'Queued', done: false });
          }
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      });
    }
  });
}
