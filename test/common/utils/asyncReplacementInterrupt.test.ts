import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

describe('Smart replacement interruption', () => {
  for (const mode of ['receipt', 'unknown', 'double', 'legacy']) {
    it('restores staged sources with ' + mode + ' interruption handling', () => {
      const root = mkdtempSync(join(tmpdir(), 'smart-replacement-'));
      try {
        const worker = fileURLToPath(new URL('./asyncReplacementWorker.ts', import.meta.url));
        const child = spawnSync(process.execPath, ['--import', 'tsx/esm', worker, root, mode], {
          encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL',
          env: { ...process.env, HOME: root, TMPDIR: root, TEMP: root, TMP: root,
            SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true' },
        });
        assert.ifError(child.error);
        assert.equal(child.signal, null, child.stderr);
        assert.equal(readFileSync(join(root, 'source'), 'utf8'), 'original', child.stderr);
        if (mode !== 'legacy') assert.equal(readFileSync(join(root, 'during'), 'utf8'), 'staged');
        const locked = readdirSync(root).some(name => name.startsWith('hardis-smart-'));
        // A forced exit restores synchronously but cannot certify the entire checkout as clean.
        assert.equal(locked, mode === 'double');
        if (mode === 'legacy' || mode === 'double') {
          assert.equal(child.status, mode === 'legacy' ? 143 : 130);
          return;
        }
        const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
        const marker = files.find(name => basename(name) === (mode === 'receipt' ? 'job' : 'unknown'));
        assert.ok(marker, child.stderr);
        if (mode === 'receipt') {
          assert.equal(readFileSync(join(root, marker), 'utf8'), '0Af000000000001AAA');
          assert.equal(child.status, 130);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
