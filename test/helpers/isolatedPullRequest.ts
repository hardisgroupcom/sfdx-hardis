import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The scope cache can be frozen for the lifetime of a CLI process.
// Start each scenario in a fresh process, with its own project and branch.
export function isolatedPullRequest(name: 'cacheReset' | 'promotionReset', title: string) {
  it(title, () => {
    const home = mkdtempSync(join(tmpdir(), 'pr-scope-'))
    try {
      const cwd = join(home, 'project')
      const env = {
        PATH: process.env.PATH, HOME: home, TMPDIR: home, CI: 'true', NO_OPEN: 'true', BROWSER: 'false',
        SF_USE_GENERIC_UNIX_KEYCHAIN: 'true', SF_DISABLE_TELEMETRY: 'true', SFDX_DISABLE_TELEMETRY: 'true',
        SKIP_TECHNICAL_ORG: 'true', GIT_CONFIG_NOSYSTEM: '1',
        ...(process.env.NODE_OPTIONS ? { NODE_OPTIONS: process.env.NODE_OPTIONS } : {}),
      }
      mkdirSync(join(cwd, 'config', 'branches'), { recursive: true })
      writeFileSync(join(cwd, 'config', 'branches', '.sfdx-hardis.integration.yml'), 'mergeTargets: [main]\n', { flag: 'wx' })
      const promotion = name === 'promotionReset' ? 'enablePromotionBranches: true\n' : ''
      writeFileSync(join(cwd, 'config', '.sfdx-hardis.yml'), 'projectName: contract\n' + promotion, { flag: 'wx' })
      const git = (...args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args],
        { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
      git('init', '-q', '--template=', '-b', 'feature/pr-actions')
      git('add', 'config')
      git('-c', 'user.email=a@example.invalid', '-c', 'user.name=a', 'commit', '-q', '-m', 'init')
      assert.equal(git('symbolic-ref', '--short', 'HEAD'), 'feature/pr-actions')
      assert.match(git('rev-parse', '--verify', 'HEAD'), /^[0-9a-f]{40}$/)
      assert.equal(git('remote'), '')

      const output = join(home, 'result.json')
      const fixture = fileURLToPath(new URL('../common/utils/' + name + '.fixture.ts', import.meta.url))
      const child = spawnSync(process.execPath, [
        '--import', import.meta.resolve('tsx/esm'), fileURLToPath(import.meta.resolve('mocha/bin/_mocha')),
        '--no-config', '--no-package', '--require', fileURLToPath(new URL('../mocha-setup.mjs', import.meta.url)),
        '--timeout', '600000', '--fail-zero', '--forbid-pending', '--reporter', 'json', '--reporter-option', 'output=' + output, fixture,
      ], { cwd, env, timeout: 720000, stdio: 'ignore' })
      assert.ifError(child.error)
      assert.equal(child.signal, null)
      assert.equal(child.status, 0, name + ' isolated fixture failed')
      const result = JSON.parse(readFileSync(output, 'utf8'))
      assert.equal(result.stats.tests, 1)
      assert.equal(result.stats.passes, 1)
      assert.equal(result.stats.pending, 0)
      assert.equal(result.stats.failures, 0)
      assert.equal(result.passes[0].title, title)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
}
