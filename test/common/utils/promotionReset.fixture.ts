import assert from 'node:assert/strict'
import { GitProvider } from '../../../src/common/gitProvider/index.js'
import {
  applyPromotionInheritedBehaviors, getPromotionScopeDetails,
  listAllPullRequestsForCurrentScope as list,
} from '../../../src/common/utils/pullRequestUtils.js'

it('drops promoted stories and inherited actions when switching windows', async () => {
  const story = {
    idStr: '1', idNumber: 1, sourceBranch: 'feature/story', targetBranch: 'integration',
    mergedDate: '2026-09-01T10:00:00Z', description: '', customBehaviors: { noDeltaDeployment: true },
  }
  const check = { idStr: '2', idNumber: 2, sourceBranch: 'integration', targetBranch: 'main', description: '' }
  const promotion = {
    idStr: '3', idNumber: 3, mergedDate: '2026-09-06T14:45:00Z', sourceBranch: 'promotion/integration/main/2026-09-06-1430',
    targetBranch: 'main', description: '```yaml\npromotionPullRequests: [1]\n```',
  }
  const { getInstance, getPullRequestInfo, inheritedCustomBehaviors, inheritedCustomBehaviorsPrId } = GitProvider
  let current = check
  const provider = {
    getPullRequestInfo: async () => current,
    listPullRequestsInBranchSinceLastMerge: async () => [story],
    listPullRequests: async () => [promotion],
    getPullRequestById: async (id: number) => id === 1 ? story : null,
  }
  try {
    Object.assign(GitProvider, { getInstance: async () => provider, getPullRequestInfo: provider.getPullRequestInfo })
    await list(true)
    assert.deepEqual(getPromotionScopeDetails().alreadyPromoted, [{ story, promotions: [promotion] }])

    current = promotion
    await applyPromotionInheritedBehaviors(false)
    assert.deepEqual(getPromotionScopeDetails().alreadyPromoted, [])
    assert.deepEqual(getPromotionScopeDetails().inheritedBehaviors.map(item => item.fromPullRequests), [['1']])

    Object.assign(GitProvider, { getInstance: async () => null })
    assert.deepEqual(await list(true), [])
    assert.deepEqual(getPromotionScopeDetails().inheritedBehaviors, [])
  } finally {
    Object.assign(GitProvider, { getInstance, getPullRequestInfo, inheritedCustomBehaviors, inheritedCustomBehaviorsPrId })
  }
})
