import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(import.meta.url);
if (process.argv[1] === worker) {
  const [name, mode] = process.argv.slice(2);
  const Command = (await import('../../../src/commands/hardis/project/deploy/' + name + '.js')).default;
  // Exercise the native success and error envelopes without contacting Salesforce.
  class Probe extends Command {
    public static requiresProject = false;

    public async run() {
      if (mode === 'failure') throw new Error('fixture failure');
      if (mode === 'human') this.logJson({ status: 'Ready' });
      return { status: 'Ready' };
    }
  }

  try {
    await Probe.run(mode === 'human' ? [] : ['--json'], { root: process.cwd() });
  } catch (error: any) {
    if (!error.oclif?.exit) throw error;
    process.exitCode = error.oclif.exit;
  }
} else {
  describe('deploy command output with forced colour', () => {
    for (const name of ['start', 'validate', 'quick']) {
      for (const color of ['2', '0']) {
        for (const mode of ['success', 'failure', 'human']) {
          it(name + ' ' + mode + ' with FORCE_COLOR=' + color, () => {
            const home = mkdtempSync(join(tmpdir(), 'deploy-color-'));
            try {
              const child = spawnSync(process.execPath, ['--import', 'tsx/esm', worker, name, mode], {
                encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL',
                env: {
                  ...process.env, HOME: home, SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true',
                  NO_COLOR: undefined, NODE_DISABLE_COLORS: undefined, TERM: 'xterm-256color', FORCE_COLOR: color,
                },
              });
              assert.ifError(child.error);
              assert.equal(child.status, mode === 'failure' ? 1 : 0, child.stderr);
              if (mode === 'human') {
                assert.match(child.stdout, /Ready/);
                assert.equal(child.stdout.includes('\u001b['), color === '2');
              } else {
                const output = JSON.parse(child.stdout);
                assert.equal(output.status, child.status);
                if (mode === 'failure') assert.equal(output.message, 'fixture failure');
                else assert.deepEqual(output.result, { status: 'Ready' });
              }
            } finally {
              rmSync(home, { recursive: true, force: true });
            }
          });
        }
      }
    }
  });
}
