import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

describe('CI deploy authentication without a target username', () => {
  for (const command of ['start', 'validate', 'quick']) {
    for (const mode of ['alias', 'no alias', 'human']) {
      it(`${command} stops before command parsing (${mode})`, function () {
        this.timeout(45000);
        const home = mkdtempSync(join(tmpdir(), 'ci-missing-target-'));
        try {
          mkdirSync(join(home, 'force-app'));
          writeFileSync(join(home, 'sfdx-project.json'), JSON.stringify({
            packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '65.0',
          }));
          const json = mode !== 'human';
          const child = spawnSync(process.execPath, [
            resolve('bin/run.js'), `hardis:project:deploy:${command}`, ...(json ? ['--json'] : []), '--invalid-offline-probe',
          ], {
            cwd: home, encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL',
            env: {
              // Let oclif resolve hooks and commands from src even when lib is stale or absent.
              NODE_ENV: 'test',
              CI: 'true', FORCE_COLOR: '2', ORG_ALIAS: mode === 'no alias' ? undefined : 'fixture-private', HOME: home, TMPDIR: home, PATH: home,
              SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true',
            },
          });
          assert.ifError(child.error);
          assert.equal(child.status, 1, child.stderr);
          assert.match(child.stderr, /targetUsername/);
          if (json) {
            assert.doesNotMatch(child.stderr, /fixture-private/);
            assert.deepEqual(JSON.parse(child.stdout), {
              name: 'MissingTargetUsername', message: 'CI authentication requires targetUsername.', status: 1, exitCode: 1,
            });
          } else {
            assert.doesNotMatch(child.stdout, /MissingTargetUsername/);
            assert.match(child.stderr, /config\/branches/);
          }
        } finally {
          rmSync(home, { recursive: true, force: true });
        }
      });
    }
  }
});
