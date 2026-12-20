import assert from 'node:assert/strict'
import { GitProvider } from '../../../src/common/gitProvider/index.js'
import {
  freezePullRequestScopedConfigs, getPullRequestScopeInfo,
  listAllPullRequestsForCurrentScope as list,
} from '../../../src/common/utils/pullRequestUtils.js'

it('reuses only matching windows and clears inherited actions before lookup', async () => {
  const pr = { idStr: '1', idNumber: 1, sourceBranch: 'feature/pr-actions', targetBranch: 'integration', description: '' }
  let available = true, calls = 0
  const original = GitProvider.getInstance
  const provider = { getPullRequestInfo: async () => pr }
  Object.assign(GitProvider, { getInstance: async () => {
    calls++
    return available ? provider : null
  } })
  try {
    const check = await list(true)
    assert.deepEqual(check, [pr])
    assert.strictEqual(await list(true), check)
    assert.equal(calls, 1)
    GitProvider.inheritedCustomBehaviors = {}
    GitProvider.inheritedCustomBehaviorsPrId = 1
    available = false
    await assert.doesNotReject(async () => { await list(false) })
    assert.equal(calls, 2)
    assert.equal(getPullRequestScopeInfo(), null)
    assert.equal(GitProvider.inheritedCustomBehaviors, null)
    assert.equal(GitProvider.inheritedCustomBehaviorsPrId, null)
    available = true
    const deploy = await list(false)
    assert.deepEqual(deploy, [pr])
    assert.equal(calls, 3)
    assert.strictEqual(await list(false), deploy)
    assert.equal(calls, 3)
    available = false
    assert.deepEqual(await list(true), [])
    assert.equal(calls, 4)
    await freezePullRequestScopedConfigs([])
    available = true
    assert.deepEqual(await list(true), [])
    assert.equal(calls, 4)
  } finally {
    GitProvider.getInstance = original
  }
})
