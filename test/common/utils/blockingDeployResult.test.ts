import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { smartDeploy } from '../../../src/common/utils/deployUtils.js';

const id = '0Af000000000001AAA';

if (process.argv[2] === 'blocking-validation') {
  globalThis.pullRequestData = {};
  globalThis.pullRequestDeploymentId = undefined;
  GitProvider.managePostPullRequestComment = async () => {};
  writeFileSync(
    'package.xml',
    '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types><members>Demo</members><name>ApexClass</name></types><version>65.0</version></Package>'
  );
  // Exercise the real CLI JSON parser with a local executable as the only command on PATH.
  const result = { id, done: true, status: 'Succeeded', success: true, checkOnly: true };
  const response = process.argv[3] === 'missing-status' ? { result } : { status: 0, result };
  writeFileSync('sf', `#!/bin/sh\nprintf '%s\\n' "$*" > args\nprintf '%s\\n' '${JSON.stringify(response)}'\n`, { mode: 0o700 });
  const { deploymentMetrics } = await smartDeploy('package.xml', true, 'NoTestRun', false, null, {
    targetUsername: 'target',
    conn: {},
    testClasses: '',
    replacementRules: false,
  });
  const args = readFileSync('args', 'utf8');
  assert.match(args, /^project deploy start --dry-run .* --wait \d+ .*--json/m);
  assert.doesNotMatch(args, /--async\b/);
  writeFileSync('outcome.json', JSON.stringify({
    success: deploymentMetrics.success,
    metricsId: deploymentMetrics.deployId,
    pullRequestId: globalThis.pullRequestDeploymentId,
  }));
} else {
  describe('blocking Smart validation', () => {
    before(function () {
      if (process.platform === 'win32') this.skip(); // The fixture is a POSIX executable.
    });

    function validate(scenario: 'valid' | 'missing-status') {
      const root = mkdtempSync(join(tmpdir(), 'blocking-'));
      try {
        const child = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx/esm'),
          fileURLToPath(import.meta.url), 'blocking-validation', scenario], {
          cwd: root, encoding: 'utf8', timeout: 90000,
          env: { HOME: root, PATH: root, TMPDIR: root, NO_OPEN: 'true', CI_COMMIT_REF_NAME: 'blocking',
            SF_USE_GENERIC_UNIX_KEYCHAIN: 'true' },
        });
        if (child.error) throw child.error;
        assert.equal(child.status, 0, child.stderr + child.stdout);
        return JSON.parse(readFileSync(join(root, 'outcome.json'), 'utf8'));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }

    it('propagates the structured CLI deployment ID to metrics and the pull request', () => {
      assert.deepEqual(validate('valid'), { success: true, metricsId: id, pullRequestId: id });
    });

    it('does not count a malformed response missing its top-level status as successful', () => {
      assert.equal(validate('missing-status').success, false);
    });
  });
}
