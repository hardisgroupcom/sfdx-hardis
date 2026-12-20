import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

describe('keyed package submission interrupts', () => {
  for (const [mode, signal, status] of [
    ['single', 'SIGINT', 130], ['single', 'SIGTERM', 130], ['double', 'SIGINT', 130],
    ['legacy', 'SIGINT', 130], ['legacy', 'SIGTERM', 143],
  ] as const) {
    it(mode + ' ' + signal + ' cleans the key and preserves command exit semantics', () => {
      const root = mkdtempSync(join(tmpdir(), 'key-signal-'));
      try {
        const worker = fileURLToPath(new URL('./installationKeySignalWorker.ts', import.meta.url));
        const child = spawnSync(process.execPath, ['--import', 'tsx/esm', worker, root, mode, signal], {
          encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL',
          env: { ...process.env, HOME: root, TMPDIR: root, TEMP: root, TMP: root,
            SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true' },
        });
        assert.ifError(child.error);
        assert.ok(!(child.stdout + child.stderr).includes('fixture-install-key'));
        assert.equal(child.status, status, child.stderr);
        assert.ok(!existsSync(readFileSync(join(root, 'key-dir'), 'utf8')));
        assert.equal(existsSync(join(root, 'unwound')), mode === 'single');
        if (mode === 'single') {
          const receipts = readdirSync(root, { recursive: true, withFileTypes: true }).filter(file => file.name === 'job');
          assert.equal(receipts.length, 1);
          assert.equal(readFileSync(join(receipts[0].parentPath, 'job'), 'utf8'), '0Hf000000000001AAA');
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
