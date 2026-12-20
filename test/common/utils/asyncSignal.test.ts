import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function probe(command: string, mode: string) {
  const root = mkdtempSync(join(tmpdir(), 'async-signal-'));
  try {
    const worker = fileURLToPath(new URL('./asyncSignalWorker.ts', import.meta.url));
    const child = spawnSync(process.execPath, ['--import', 'tsx/esm', worker, root, command, mode], {
      encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL',
      env: { ...process.env, HOME: root, SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true' },
    });
    assert.ifError(child.error);
    assert.equal(child.signal, null, child.stderr);
    return { status: child.status, events: readFileSync(join(root, 'events'), 'utf8'), stderr: child.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('native async command interruption', () => {
  for (const [command, signal] of [
    ['project/deploy/start', 'SIGINT'], ['project/deploy/validate', 'SIGTERM'],
    ['project/deploy/smart', 'SIGHUP'], ['org/init', 'SIGBREAK'],
    ['scratch/create', 'SIGINT'], ['package/install', 'SIGINT'],
  ]) {
    const simulated = signal === 'SIGBREAK' || process.platform === 'win32';
    it(command + ' finalizes after ' + (simulated ? 'simulated ' : '') + signal, () => {
      const result = probe(command, signal);
      assert.equal(result.status, 130, result.stderr);
      assert.equal(result.events, 'submit\nbefore\nafter\nlate\nfinally\nExitError:EEXIT: 130\n');
    });
  }

  for (const code of [130, 69]) {
    it('preserves ordinary SfCommand.exit(' + code + ')', () => {
      const control = probe('control', 'exit' + code);
      assert.match(control.events, /^finally\n/);
      assert.deepEqual(probe('project/deploy/start', 'exit' + code), control);
    });
  }
});
