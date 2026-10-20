import { expect } from 'chai';
import type { PrePostCommand } from '../../../../src/common/actionsProvider/actionsProvider.js';
import type { PullRequestData } from '../../../../src/common/gitProvider/index.js';
import { buildDeploymentPrCommentSections, humanActionReason } from '../../../../src/common/gitProvider/utils/utilsPrCommentLayout.js';
import { formatShortDate } from '../../../../src/common/gitProvider/utils/utilsPrCommentDates.js';
import { parseManualActionCheckboxes } from '../../../../src/common/utils/deploymentActionsStateUtils.js';
import { fitPrCommentSections } from '../../../../src/common/gitProvider/utils/utilsPrCommentSizeGuard.js';

function command(overrides: Partial<PrePostCommand>): PrePostCommand {
  return {
    id: 'action-1',
    label: 'Load reference data',
    type: 'command',
    command: 'echo ok',
    context: 'all',
    ...overrides,
  } as PrePostCommand;
}

function render(prData: Partial<PullRequestData>, checkOnly: boolean, extra: Record<string, any> = {}): string {
  return buildDeploymentPrCommentSections(prData, { checkOnly, targetBranch: 'integration', prNumber: 12, ...extra })
    .map((section) => section.markdown)
    .join('\n\n');
}

describe('Pull Request comment layout', () => {
  it('opens a successful validation on its verdict and a table of checks', () => {
    const body = render(
      {
        status: 'valid',
        deployStatus: 'valid',
        deploymentMetrics: { deployed: 3, created: 0, updated: 1, deleted: 0, unchanged: 2 },
        coverage: { value: 90.26, target: 80, status: 'valid' },
        testClasses: ['AccountServiceTest', 'InvoiceTest'],
      },
      true,
      { quickDeployReusable: true }
    );
    expect(body.startsWith('### ✅ Ready to merge into `integration`')).to.be.true;
    expect(body).to.contain('| Check | Result |');
    expect(body).to.contain('| Metadata | ✅ 1 component would change (1 updated), 3 validated |');
    expect(body).to.contain('| Apex tests | ✅ Coverage 90.26% (target 80%) · 2 test classes |');
    expect(body).to.contain('| Quick Deploy | ✅ The merge job can reuse this validation');
    expect(body).to.contain('<summary>🧪 Apex test classes (2)</summary>');
    // No link inside a summary, no emoji shortcode
    for (const summary of body.match(/<summary>.*<\/summary>/g) || []) {
      expect(summary).to.not.match(/\]\(/);
    }
    expect(body).to.not.match(/:[a-z_]+:/);
  });

  it('says the metadata was deployed when only a post-deployment action failed', () => {
    const body = render(
      {
        status: 'invalid',
        deployStatus: 'valid',
        deploymentMetrics: { deployed: 4, created: 1, updated: 3, deleted: 0, unchanged: 0 },
        metadataOutcome: 'deployed',
        testsNotRunReason: 'smart-tests',
        postDeployActions: {
          orgBranch: 'integration',
          commands: [
            command({ id: 'flaky', label: 'E2E flaky post-deploy', result: { statusCode: 'failed', output: 'Command failed: node flaky.cjs' } }),
            command({ id: 'after', label: 'E2E after the flaky one', result: { statusCode: 'not-run', skippedCode: 'stopped-by-failure', stoppedByLabel: 'E2E flaky post-deploy' } }),
            command({ id: 'gate', label: 'E2E gate', type: 'manual', result: { statusCode: 'skipped', skippedCode: 'already-run-in-org', skippedReason: 'runOnlyOnceByOrg: already run in org (integration) on 2026-10-07T00:57:37.640Z' } }),
          ],
        },
      },
      false
    );
    expect(body).to.contain('### ⚠️ Deployed to `integration`, but an action failed after the deployment');
    expect(body).to.contain('The org has the new metadata.');
    expect(body).to.contain('| Metadata | ✅ Deployed: 4 components changed (1 created, 3 updated) |');
    expect(body).to.contain('| Apex tests | ⚪ Not needed');
    expect(body).to.contain('| Deployment actions | ❌ 1 failed · ⏸️ 1 not run · ⚪ 1 skipped |');
    expect(body).to.contain('#### ❌ Failed action');
    expect(body).to.contain('Command failed: node flaky.cjs');
    expect(body).to.contain('#### ⏸️ Not run, waiting for the failed action');
    expect(body).to.contain('Already done in integration on Oct 7');
    expect(body).to.not.contain('runOnlyOnceByOrg');
  });

  it('says the metadata was not deployed when the deployment failed', () => {
    const body = render(
      {
        status: 'invalid',
        deployStatus: 'invalid',
        errorCount: 2,
        deployErrorsMarkdownBody: '## Deployment errors\n\n🔨 ApexClass Foo: Variable does not exist: IndustryCode',
      },
      true
    );
    expect(body).to.contain('### ❌ Cannot merge into `integration`: 2 deployment errors');
    expect(body).to.contain('#### ❌ Deployment errors');
    expect(body).to.contain('| Metadata | ❌ 2 errors: nothing was validated |');
    expect(body).to.contain('| Apex tests | ⚪ Not run: the deployment failed first |');
    expect(body).to.not.contain('## Deployment errors');
  });

  it('lists manual actions as checkboxes the next job reads back', () => {
    const body = render(
      {
        status: 'valid',
        preDeployActions: {
          orgBranch: 'integration',
          commands: [
            command({ id: 'setup', label: 'Activate the feature', type: 'manual', when: 'pre-deploy', parameters: { instructions: '1. Open Setup\n2. Click <Activate>' }, pullRequest: { idNumber: 12, idStr: '12', webUrl: 'https://x/12' } as any, result: { statusCode: 'manual' } }),
          ],
        },
      },
      true
    );
    expect(body).to.contain('#### 👋 To do by hand in `integration` before the deployment');
    expect(body).to.contain('  > 2. Click &lt;Activate>');
    const items = parseManualActionCheckboxes(body);
    expect(items).to.have.length(1);
    expect(items[0]).to.include({ actionId: 'setup', orgBranch: 'integration', prNumber: 12, checked: false, kind: 'manual' });
    // The Pull Request being read is not linked again
    expect(body).to.not.contain('https://x/12');
  });

  it('asks for the manual steps and a new run, not a push, when only they stop the validation', () => {
    const body = render(
      {
        status: 'invalid',
        title: '❌ Error: Manual actions to perform before the merge',
        preDeployActions: {
          orgBranch: 'integration',
          commands: [command({ id: 'gate', label: 'Set Email Deliverability', type: 'manual', when: 'pre-deploy', result: { statusCode: 'manual' } })],
        },
      },
      true
    );
    expect(body).to.contain('### ⚠️ Cannot merge into `integration`: Manual actions to perform before the merge');
    expect(body).to.contain('Do the steps below in the org, tick their boxes, then run the validation again.');
    expect(body).to.not.contain('commit and push');
  });

  it('still asks for a fix when the coverage also stops a validation waiting for manual steps', () => {
    const body = render(
      {
        status: 'invalid',
        coverage: { value: 60, target: 75, status: 'invalid' },
        preDeployActions: {
          orgBranch: 'integration',
          commands: [command({ id: 'gate', label: 'Set Email Deliverability', type: 'manual', when: 'pre-deploy', result: { statusCode: 'manual' } })],
        },
      },
      true
    );
    expect(body).to.contain('### ❌ Cannot merge into `integration`: code coverage 60% is under the 75% target');
    expect(body).to.contain('Fix it, commit and push: the validation runs again.');
    expect(body).to.not.contain('Do the steps below in the org');
  });

  it('lists tickets and carried Pull Requests one per line, never the commits', () => {
    const body = render(
      {
        status: 'valid',
        tickets: [{ provider: 'JIRA', id: 'PROJ-1', url: 'https://jira/PROJ-1', subject: 'Invoice reminder', foundOnServer: true }],
        pullRequestsInScope: [
          { idStr: '12', idNumber: 12, title: 'This one' },
          { idStr: '7', idNumber: 7, title: 'Carried', webUrl: 'https://x/7', authorName: 'Mariia' },
        ],
      },
      true
    );
    // "other": the Pull Request being read (#12) is in the scope but not in the list
    expect(body).to.contain('<summary>🎫 1 ticket · 1 other Pull Request</summary>');
    expect(body).to.contain('- [PROJ-1](https://jira/PROJ-1) Invoice reminder');
    expect(body).to.contain('- [#7](https://x/7) Carried, by Mariia');
    expect(body).to.not.contain('This one');
    // Two lists in the fold: one short header each
    expect(body).to.contain('**Tickets**\n\n- [PROJ-1]');
    expect(body).to.contain('**Pull Requests**\n\n- [#7]');
  });

  it('lists the carried Pull Requests in numeric order, whatever the order of the window', () => {
    const body = render(
      {
        status: 'valid',
        pullRequestsInScope: [
          { idStr: '13', idNumber: 13, title: 'Thirteen' },
          { idStr: '4', idNumber: 4, title: 'Four' },
          { idStr: '12', idNumber: 12, title: 'This one' },
          { idStr: '33', idNumber: 33, title: 'Thirty-three' },
          { idStr: '5', idNumber: 5, title: 'Five' },
        ],
      },
      false
    );
    expect(body).to.contain('<summary>🎫 4 other Pull Requests</summary>');
    expect(body).to.contain('- #4 Four\n- #5 Five\n- #13 Thirteen\n- #33 Thirty-three');
    expect(body).to.not.contain('This one');
  });

  it('does not repeat the summary as a header when the fold holds only one list', () => {
    const ticketsOnly = render(
      {
        status: 'valid',
        tickets: [{ provider: 'JIRA', id: 'PROJ-1', url: 'https://jira/PROJ-1', subject: 'Invoice reminder', foundOnServer: true }],
      },
      true
    );
    expect(ticketsOnly).to.contain('<summary>🎫 1 ticket</summary>');
    expect(ticketsOnly).to.contain('- [PROJ-1](https://jira/PROJ-1) Invoice reminder');
    expect(ticketsOnly).to.not.contain('**Tickets**');
    const pullRequestsOnly = render(
      {
        status: 'valid',
        pullRequestsInScope: [{ idStr: '7', idNumber: 7, title: 'Carried', webUrl: 'https://x/7', authorName: 'Mariia' }],
      },
      true
    );
    expect(pullRequestsOnly).to.contain('<summary>🎫 1 Pull Request</summary>');
    expect(pullRequestsOnly).to.contain('- [#7](https://x/7) Carried, by Mariia');
    expect(pullRequestsOnly).to.not.contain('**Pull Requests**');
  });

  it('says how the metadata was deployed: full or delta, with or without Quick Deploy', () => {
    const deployed = (extra: Record<string, any>) =>
      render({ status: 'valid', metadataOutcome: 'deployed', deploymentMetrics: { deployed: 7, created: 1, updated: 6, deleted: 0, unchanged: 0 }, ...extra }, false);
    expect(deployed({ deploymentMode: 'delta' })).to.contain('| Metadata | ✅ Delta deployment: 7 components changed (1 created, 6 updated) |');
    expect(deployed({ deploymentMode: 'full' })).to.contain('| Metadata | ✅ Full deployment: 7 components changed');
    expect(deployed({ deploymentMode: 'delta', usedQuickDeploy: true })).to.contain('| Metadata | ✅ Delta Quick Deploy: 7 components changed');
    expect(deployed({ deploymentMode: 'full', usedQuickDeploy: true })).to.contain('| Metadata | ✅ Full Quick Deploy: 7 components changed');
    // Quick Deploy is said on the Metadata row: no row of its own in a deployment comment
    expect(deployed({ deploymentMode: 'full', usedQuickDeploy: true })).to.not.contain('| Quick Deploy |');
  });

  it('treats Flows as metadata like the others: no Flows row nor section', () => {
    const body = render(
      {
        status: 'valid',
        flowChanges: [
          { name: 'Invoice_Flow', kind: 'diff' },
          { name: 'Legal_Email', kind: 'status-only', statusBefore: 'Active', statusAfter: 'Obsolete' },
        ],
      },
      true
    );
    expect(body).to.not.contain('Flows');
    expect(body).to.not.contain('Legal_Email');
  });

  it('says the metadata is in the org when only the coverage check failed after the deployment', () => {
    const body = render(
      {
        status: 'invalid',
        deployStatus: 'invalid',
        metadataOutcome: 'deployed',
        coverage: { value: 78, target: 80, status: 'invalid' },
      },
      false
    );
    expect(body).to.contain('### ❌ Deployed to `integration`, but code coverage 78% is under the 80% target');
    expect(body).to.contain('| Metadata | ✅ Deployed |');
    expect(body).to.not.contain('is not in the org');
  });

  it('says nothing was deployed when there was no metadata and an action failed', () => {
    const body = render(
      {
        status: 'invalid',
        metadataOutcome: 'nothing-to-deploy',
        deployErrorsMarkdownBody: 'No metadata to deploy: this Pull Request changed no metadata, so nothing was sent to the target org.',
        postDeployActions: { orgBranch: 'integration', commands: [command({ result: { statusCode: 'failed' } })] },
      },
      false
    );
    expect(body).to.contain('### ❌ Nothing to deploy to `integration`, but a post-deployment action failed');
    // The reason stays, and nothing under the red verdict claims that the deployment succeeded
    expect(body).to.contain('this Pull Request changed no metadata');
    expect(body).to.not.contain('succeeded');
  });

  it('shows how to fix a draft deployment actions file', () => {
    const body = render(
      {
        status: 'invalid',
        title: '❌ Error: Draft deployment actions file found',
        blockingIssueMarkdownBody: '#### ❌ Draft deployment actions file\n\nRename .sfdx-hardis.draft.yml into .sfdx-hardis.12.yml.',
      },
      true
    );
    expect(body).to.contain('### ❌ Cannot merge into `integration`: Draft deployment actions file found');
    expect(body).to.contain('Rename .sfdx-hardis.draft.yml into .sfdx-hardis.12.yml.');
  });

  it('keeps the manual actions when hundreds of errors do not fit', () => {
    const errors = Array.from({ length: 300 }, (_, i) => `<details><summary>⛔ Error ${i}</summary>\n\n${'tip '.repeat(60)}\n<details><summary>🤖 AI</summary>\n\nanswer\n</details>\n</details>\n<br/>\n`).join('');
    const sections = buildDeploymentPrCommentSections(
      {
        status: 'invalid',
        errorCount: 300,
        deployErrorsMarkdownBody: `## Deployment errors\n\n${errors}`,
        preDeployActions: {
          orgBranch: 'integration',
          commands: [command({ id: 'gate', label: 'Gate', type: 'manual', when: 'pre-deploy', result: { statusCode: 'manual' } })],
        },
      },
      { checkOnly: true, targetBranch: 'integration', prNumber: 12 }
    );
    const fitted = fitPrCommentSections(sections, 46000, '50,000');
    expect(fitted.markdown.length).to.be.at.most(46000);
    expect(fitted.markdown).to.contain('… and 290 more in the job log');
    expect(parseManualActionCheckboxes(fitted.markdown)).to.have.length(1);
  });

  it('reports a coverage refusal on the Apex tests row, not as a metadata error', () => {
    const body = render(
      {
        status: 'invalid',
        errorCount: 1,
        coverageWarningsCount: 1,
        deployErrorsMarkdownBody: '## Deployment errors\n\n<details><summary>⛔ CmtE2EInvoice - Test coverage of selected Apex Class is 66,667%</summary>\n\ntip\n</details>',
      },
      true
    );
    expect(body).to.contain('### ❌ Cannot merge into `integration`: the Apex code coverage is too low for 1 class');
    expect(body).to.contain('| Metadata | ⚪ No component error: Salesforce refused the validation for the code coverage |');
    expect(body).to.contain('| Apex tests | ❌ Coverage too low for 1 class: see below |');
    expect(body).to.contain('#### ❌ Apex code coverage');
  });

  it('reports a lost connection to Salesforce as a network failure, not as a metadata error', () => {
    const prData: Partial<PullRequestData> = {
      status: 'invalid',
      errorCount: 1,
      networkErrorsCount: 1,
      deployErrorsMarkdownBody: '## Deployment errors\n\n<details><summary>⛔ Connection to Salesforce lost: Connect Timeout Error (attempted address: orgfarm-xxx.my.salesforce.com:443, timeout: 10000ms) [UND_ERR_CONNECT_TIMEOUT]</summary>\n\ntip\n</details>',
    };
    const validation = render(prData, true);
    expect(validation).to.contain('### ❌ Cannot merge into `integration`: the connection to Salesforce was lost');
    expect(validation).to.contain('Nothing points to an error in the metadata: run the validation job again.');
    expect(validation).to.not.contain('Fix it, commit and push');
    expect(validation).to.contain('| Metadata | ⚪ Unknown: the connection to Salesforce was lost during the validation |');
    expect(validation).to.contain('| Apex tests | ⚪ Not run: the connection to Salesforce was lost |');
    expect(validation).to.contain('#### ❌ Connection to Salesforce lost');
    const deployment = render(prData, false);
    expect(deployment).to.contain('### ❌ Deployment to `integration` interrupted: the connection to Salesforce was lost');
    expect(deployment).to.contain('run the deployment job again.');
    // A network error next to a metadata error stays a deployment error
    expect(render({ ...prData, errorCount: 2 }, true)).to.contain('### ❌ Cannot merge into `integration`: 2 deployment errors');
  });

  it('says once what to do when the note of a promotion branch already says to commit and push', () => {
    const body = render(
      {
        status: 'invalid',
        title: 'Git conflict markers in the promotion branch',
        deployErrorsMarkdownBody:
          'Nothing was deployed: the promotion branch `promotion/uat/preprod/2026-10-08-1345` still contains git conflict markers in 2 file(s). Solve them on the branch, then commit and push: the job runs again from there.',
      },
      true
    );
    expect(body).to.contain('Nothing was deployed: the promotion branch');
    expect(body).to.not.contain('Fix it, commit and push');
  });

  it('says how to merge a green validation: squash a User Story, keep the commits of the others', () => {
    const advice = (sourceBranchKind: any, sourceBranch = 'features/US-014-panels') =>
      render({ status: 'valid' }, true, { sourceBranch, sourceBranchKind });
    expect(advice('userStoryBranch')).to.contain('**How to merge:** use **Squash and merge**');
    expect(advice('majorBranch', 'integration')).to.contain('**How to merge:** use a **merge commit**, never squash: `integration` carries');
    expect(advice('promotionBranch')).to.contain('use a **merge commit**, never squash: the promotion branch');
    expect(advice('retrofitBranch')).to.contain('use a **merge commit**, never squash: a retrofit');
    expect(advice('backpromoteBranch')).to.not.contain('How to merge');
    // Only a green validation: a deployment or a red validation gives no advice
    expect(render({ status: 'invalid', errorCount: 1 }, true, { sourceBranchKind: 'userStoryBranch' })).to.not.contain('How to merge');
    expect(render({ status: 'valid' }, false, { sourceBranchKind: 'userStoryBranch' })).to.not.contain('How to merge');
  });

  it('writes skip reasons for people', () => {
    expect(humanActionReason(command({ result: { statusCode: 'skipped', skippedCode: 'context-deployment-only' } }))).to.equal('Runs after the merge only');
    expect(humanActionReason(command({ result: { statusCode: 'skipped', skippedCode: 'branch-not-targeted' } }), 'uat')).to.equal('Not meant for uat');
    expect(formatShortDate('2026-09-12T18:25:32.012Z')).to.equal('Sep 12');
  });
});

describe('Pull Request comment layout - Apex tests run with aer', () => {
  const metrics = { deployed: 3, created: 0, updated: 1, deleted: 0, unchanged: 2 };

  it('shows the aer row next to the org row when both run the tests (aer+org)', () => {
    const body = render(
      {
        status: 'valid',
        deployStatus: 'valid',
        deploymentMetrics: metrics,
        coverage: { value: 82, target: 75, status: 'valid' },
        aerTests: { outcome: 'passed', testsRan: 12, failing: 0, replacesOrgTests: false, coverage: { value: 91.5, target: 75, status: 'valid' } },
      },
      true
    );
    expect(body).to.contain('| Apex tests | ✅ Coverage 82% (target 75%) |');
    expect(body).to.contain('| Apex tests (aer) | ✅ 12 tests passed, coverage of the repository 91.5% (target 75%) |');
  });

  it('says the org runs no test when aer replaces it (aer)', () => {
    const body = render(
      {
        status: 'valid',
        deployStatus: 'valid',
        deploymentMetrics: metrics,
        testsNotRunReason: 'aer',
        aerTests: { outcome: 'passed', testsRan: 1, failing: 0, replacesOrgTests: true },
      },
      true
    );
    expect(body).to.contain('| Apex tests | ⚪ Not run in the org: aer runs them |');
    expect(body).to.contain('| Apex tests (aer) | ✅ 1 test passed |');
  });

  it('says the metadata was not validated in the org with aerSkipOrgValidation, and lets the merge go', () => {
    const body = render(
      {
        status: 'valid',
        deployStatus: 'valid',
        title: '✅ Deployment check success - Not validated in the org',
        metadataOutcome: 'not-validated',
        aerTests: { outcome: 'passed', testsRan: 12, failing: 0, replacesOrgTests: true, coverage: { value: 91.5, target: 75, status: 'valid' } },
      },
      true
    );
    expect(body.startsWith('### ❌')).to.be.false;
    expect(body).to.contain('| Metadata | ⚪ Not validated in the org: aerSkipOrgValidation is set |');
    expect(body).to.contain('| Apex tests | ⚪ Not run in the org: aer runs them |');
    expect(body).to.contain('| Apex tests (aer) | ✅ 12 tests passed, coverage of the repository 91.5% (target 75%) |');
    expect(body).not.to.contain('Quick Deploy');
  });

  it('names the aer test failures in the verdict, the checks and the errors', () => {
    const body = render(
      {
        status: 'invalid',
        deployStatus: 'invalid',
        failedTestsCount: 2,
        aerTests: { outcome: 'testsFailed', testsRan: 12, failing: 2, replacesOrgTests: false },
        deployErrorsMarkdownBody: '## Apex test failures in aer\n\n💥 <b>FooTest.fails</b><br/>AssertException\n\n',
      },
      true
    );
    expect(body.startsWith('### ❌ Cannot merge into `integration`: 2 Apex test failures in aer')).to.be.true;
    expect(body).to.contain('| Apex tests | ⚪ Not run: the aer tests failed first |');
    expect(body).to.contain('| Apex tests (aer) | ❌ 2 test failures out of 12 |');
    expect(body).to.contain('#### 💥 Apex test failures in aer');
  });

  it('says aer could not run the tests, with its error', () => {
    const body = render(
      {
        status: 'invalid',
        deployStatus: 'invalid',
        aerTests: { outcome: 'couldNotRun', testsRan: 0, failing: 0, replacesOrgTests: true },
        deployErrorsMarkdownBody: '## aer could not run the Apex tests\n\nFix the source.\n\n```\nBroken.cls:2:31 mismatched input\n```',
      },
      true
    );
    expect(body.startsWith('### ❌ Cannot merge into `integration`: aer could not run the Apex tests')).to.be.true;
    expect(body).to.contain('| Apex tests (aer) | ❌ aer could not run the tests: see below |');
    expect(body).to.contain('Broken.cls:2:31 mismatched input');
  });

  it('stops on an aer coverage under the target', () => {
    const body = render(
      {
        status: 'invalid',
        deployStatus: 'invalid',
        aerTests: { outcome: 'passed', testsRan: 3, failing: 0, replacesOrgTests: false, coverage: { value: 60, target: 75, status: 'invalid' } },
      },
      true
    );
    expect(body.startsWith('### ❌ Cannot merge into `integration`: aer code coverage 60% is under the 75% target')).to.be.true;
    expect(body).to.contain('| Apex tests (aer) | ❌ 3 tests passed, coverage of the repository 60%, under the 75% target |');
  });

  it('says the tests ran with aer during the validation in the deployment comment', () => {
    const body = render(
      {
        status: 'valid',
        deployStatus: 'valid',
        deploymentMetrics: metrics,
        metadataOutcome: 'deployed',
        testsNotRunReason: 'aer',
      },
      false
    );
    expect(body).to.contain('| Apex tests | ✅ Run with aer during the validation |');
    expect(body).to.not.contain('Apex tests (aer)');
  });
});

describe('Deployment Actions checkbox lines', () => {
  it('reads the label of old and new checkbox lines the same way', () => {
    const body = [
      '- [ ] <!-- sfdx-hardis-failed-action id:a1 org:integration pr:1 when:post-deploy --> E2E flaky *(org branch: integration)*',
      '- [x] <!-- sfdx-hardis-failed-action id:a2 org:integration pr:1 when:post-deploy --> ⏸️ E2E after *(org branch: integration - waits for a failed action)*',
      '- [ ] <!-- sfdx-hardis-manual-action id:a3 org:uat pr:1 when:post-deploy --> 👋 E2E manual *(org branch: uat - to do by hand)*',
    ].join('\n');
    const items = parseManualActionCheckboxes(body);
    expect(items.map((item) => item.label)).to.deep.equal(['E2E flaky', 'E2E after', 'E2E manual']);
    expect(items[1].checked).to.be.true;
  });
});

describe('Manual actions already done', () => {
  const done = command({
    id: 'gate-1',
    label: 'Open the gate',
    type: 'manual',
    result: { statusCode: 'skipped', skippedCode: 'already-run-in-org', skippedReason: 'runOnlyOnceByOrg: already run in uat on 2026-10-14' } as any,
  });
  const pending = command({ id: 'gate-2', label: 'Close the gate', type: 'manual', result: { statusCode: 'manual' } as any });

  // Nothing left to do: the actions table already says "Already done in uat"
  it('shows no "To do by hand" section when every manual action is done', () => {
    const body = render({ status: 'valid', preDeployActions: { commands: [done], orgBranch: 'uat' } }, true, { targetBranch: 'uat' });
    expect(body).to.not.contain('To do by hand in');
    expect(body).to.not.contain('- [x]');
    expect(body).to.contain('Already done in uat');
  });

  // Next to a pending action, the done one stays listed and ticked, so the checkbox sync does not
  // tick it again on every job
  it('keeps the done actions ticked next to the pending ones', () => {
    const body = render({ status: 'invalid', preDeployActions: { commands: [done, pending], orgBranch: 'uat' } }, true, { targetBranch: 'uat' });
    expect(body).to.contain('#### 👋 To do by hand in `uat` before the deployment');
    expect(body).to.contain('- [x]');
    expect(body).to.contain('- [ ]');
  });
});
