/* eslint-disable @typescript-eslint/no-unused-expressions */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { expect } from 'chai';
import {
  buildClosedByCheckboxNote,
  buildClosedByHandNote,
  buildMarkedDoneAheadNote,
  buildDeploymentActionsCommentBody,
  buildFailedActionCheckboxMarker,
  buildRunLocallyNote,
  checkManualActionCheckboxInBody,
  decodeMetaMarker,
  encodeMetaMarker,
  getActionStateEntry,
  parseDeploymentActionsCommentBody,
  parseManualActionCheckboxes,
  upsertActionInState,
  type DeploymentActionStateEntry,
} from '../../../src/common/utils/deploymentActionsStateUtils.js';
import { dropActionsMovedToAnotherPullRequest, getEffectiveActionContext, isDraftPullRequest } from '../../../src/common/utils/prePostCommandUtils.js';
import { normalizeMovedFrom, validateMovedFrom } from '../../../src/common/utils/actionUtils.js';
import { forecastAction } from '../../../src/common/utils/deploymentActionForecastUtils.js';
import { buildActionRunOrgChoices, buildCustomUserAlias, buildDevOrgBackpromoteRow, getDevOrgSkipReason, pickBranchOrgUsername, resolveActionRunTarget } from '../../../src/common/utils/deploymentActionRunUtils.js';
import { isUsableAuthorization } from '../../../src/common/utils/authUtils.js';
import { clearListMajorOrgsCache } from '../../../src/common/utils/orgConfigUtils.js';
import type { PrePostCommand } from '../../../src/common/actionsProvider/actionsProvider.js';

function entry(overrides: Partial<DeploymentActionStateEntry>): DeploymentActionStateEntry {
  return {
    actionId: 'action-1',
    actionLabel: 'Assign the crew leads',
    orgBranch: 'integration',
    when: 'post-deploy',
    executionOrder: 0,
    status: 'failed',
    jobId: '1234',
    jobUrl: 'https://ci.example.com/1234',
    date: '2026-10-03T05:00:00.000Z',
    output: '',
    ...overrides,
  };
}

function action(overrides: Partial<PrePostCommand>): PrePostCommand {
  return {
    id: 'action-1',
    label: 'Assign the crew leads',
    type: 'command',
    command: 'echo hello',
    context: 'all',
    ...overrides,
  } as PrePostCommand;
}

describe('Deployment Actions state - not-run and moved statuses', () => {
  it('round-trips not-run and moved entries with their links through build and parse', () => {
    const entries = [
      entry({ stoppedActions: [{ pr: 12, actionId: 'action-2' }, { pr: 13, actionId: 'action-9' }] }),
      entry({ actionId: 'action-2', actionLabel: 'Load the reference data', status: 'not-run', executionOrder: 1, blockedBy: { pr: 12, actionId: 'action-1' } }),
      entry({ actionId: 'action-3', actionLabel: 'Recalculate', status: 'moved', executionOrder: 2, movedTo: 15, note: 'Moved to #15' }),
    ];
    const parsed = parseDeploymentActionsCommentBody(buildDeploymentActionsCommentBody(entries, undefined, 12));
    expect(parsed).to.have.length(3);
    const failed = parsed.find((e) => e.actionId === 'action-1')!;
    expect(failed.status).to.equal('failed');
    expect(failed.stoppedActions).to.deep.equal([{ pr: 12, actionId: 'action-2' }, { pr: 13, actionId: 'action-9' }]);
    const notRun = parsed.find((e) => e.actionId === 'action-2')!;
    expect(notRun.status).to.equal('not-run');
    expect(notRun.blockedBy).to.deep.equal({ pr: 12, actionId: 'action-1' });
    const moved = parsed.find((e) => e.actionId === 'action-3')!;
    expect(moved.status).to.equal('moved');
    expect(moved.movedTo).to.equal(15);
    expect(moved.note).to.equal('Moved to #15');
  });

  it('lists failed and stopped actions as checkboxes, and keeps the banner red for a stopped action', () => {
    const body = buildDeploymentActionsCommentBody([
      entry({ status: 'success', actionId: 'done' }),
      entry({ actionId: 'action-2', actionLabel: 'Load the reference data', status: 'not-run' }),
    ], undefined, 12);
    expect(body).to.contain('#### Needs you');
    expect(body).to.contain('### In integration: ⏸️ 1 waiting');
    expect(body).to.contain(`- [ ] ${buildFailedActionCheckboxMarker('action-2', 'integration', 12, 'post-deploy')} ⏸️ Load the reference data *(org branch: integration)*`);
    expect(body).to.not.contain(buildFailedActionCheckboxMarker('done', 'integration', 12, 'post-deploy'));
    expect(body).to.contain('pr-banner-actions-error');
    expect(body).to.contain('⏸️ waits for a failed action');
  });

  it('never lists a failure in a developer org as a failed action, nor turns the banner red for it', () => {
    const body = buildDeploymentActionsCommentBody([
      entry({ status: 'success' }),
      entry({ orgBranch: 'dev-sandboxes', status: 'failed' }),
    ], undefined, 12);
    expect(body).to.not.contain('#### Needs you');
    expect(body).to.not.contain('pr-banner-actions-error');
    expect(body).to.contain('| dev-sandboxes |');
  });

  it('never lists a manual action of a developer org as pending, nor turns the banner orange for it', () => {
    const body = buildDeploymentActionsCommentBody([
      entry({ status: 'success' }),
      entry({ orgBranch: 'dev-sandboxes', status: 'manual' }),
    ], undefined, 12);
    expect(body).to.not.contain('#### Needs you');
    expect(body).to.not.contain('pr-banner-actions-pending');
  });

  it('shows the note column only when an entry carries a note, and the fix Pull Request of a moved action', () => {
    const withoutNote = buildDeploymentActionsCommentBody([entry({ status: 'success' })], undefined, 12);
    expect(withoutNote).to.contain('| Org branch | Status | Date | Job |\n');
    const withNote = buildDeploymentActionsCommentBody([
      entry({ status: 'success', note: 'Run locally by Jane Doe (jane@acme.com) on 2026-10-03 14:05 UTC.', jobId: 'local', jobUrl: '' }),
      entry({ orgBranch: 'uat', status: 'moved', movedTo: 15, note: 'Moved to #15' }),
    ], undefined, 12);
    expect(withNote).to.contain('| Org branch | Status | Date | Job | Note |');
    // The email address stays in the hidden data of the matrix, not in the visible note
    expect(withNote).to.contain('| integration | ✅ success | 2026-10-03 | local | Run locally by Jane Doe on 2026-10-03 14:05 UTC. |');
    expect(withNote).to.contain('↪️ moved to #15');
    expect(withNote).to.contain('<br/>moved to #15');
  });

  it('writes no meta marker for an entry without recovery details, and ignores a broken one', () => {
    expect(encodeMetaMarker({})).to.equal('');
    expect(decodeMetaMarker('❌ 2026-10-03 <!-- meta:not-base64!! -->')).to.deep.equal({});
    expect(decodeMetaMarker('❌ 2026-10-03')).to.deep.equal({});
  });
});

describe('Deployment Actions state - upsert rules of the recovery statuses', () => {
  afterEach(() => {
    delete (globalThis as any)._deploymentActionsMultiPrState;
  });

  it('never lets a not-run entry hide a success, a manual action or a moved action', () => {
    for (const status of ['success', 'manual', 'moved'] as const) {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status }), 12);
      upsertActionInState(entry({ status: 'not-run', jobId: '999' }), 12);
      expect(getActionStateEntry(12, 'action-1', 'integration')!.status).to.equal(status);
    }
  });

  it('lets a not-run entry replace a failure, and a moved entry replace a failure but not a success', () => {
    upsertActionInState(entry({ status: 'failed' }), 12);
    upsertActionInState(entry({ status: 'not-run' }), 12);
    expect(getActionStateEntry(12, 'action-1', 'integration')!.status).to.equal('not-run');
    upsertActionInState(entry({ status: 'moved', movedTo: 15 }), 12);
    expect(getActionStateEntry(12, 'action-1', 'integration')!.status).to.equal('moved');

    delete (globalThis as any)._deploymentActionsMultiPrState;
    upsertActionInState(entry({ status: 'success' }), 12);
    upsertActionInState(entry({ status: 'moved', movedTo: 15 }), 12);
    expect(getActionStateEntry(12, 'action-1', 'integration')!.status).to.equal('success');
  });

  it('keeps the stopped actions on the entry of a retry that succeeds, so the next ones can be found', () => {
    upsertActionInState(entry({ stoppedActions: [{ pr: 12, actionId: 'action-2' }] }), 12);
    upsertActionInState(entry({ status: 'success', jobId: 'local', note: 'Run locally by Jane Doe' }), 12);
    const retried = getActionStateEntry(12, 'action-1', 'integration')!;
    expect(retried.status).to.equal('success');
    expect(retried.stoppedActions).to.deep.equal([{ pr: 12, actionId: 'action-2' }]);
  });

  it('keeps the stopped actions when the failed action is moved to a fix Pull Request', () => {
    upsertActionInState(entry({ stoppedActions: [{ pr: 12, actionId: 'action-2' }] }), 12);
    upsertActionInState(entry({ status: 'moved', movedTo: 15 }), 12);
    expect(getActionStateEntry(12, 'action-1', 'integration')!.stoppedActions).to.deep.equal([{ pr: 12, actionId: 'action-2' }]);
  });

  it('keeps the stopped actions of a failure when the action fails again', () => {
    upsertActionInState(entry({ stoppedActions: [{ pr: 12, actionId: 'action-2' }] }), 12);
    upsertActionInState(entry({ jobId: 'local' }), 12);
    expect(getActionStateEntry(12, 'action-1', 'integration')!.stoppedActions).to.deep.equal([{ pr: 12, actionId: 'action-2' }]);
  });
});

describe('Failed action checkboxes', () => {
  const marker = buildFailedActionCheckboxMarker('action-1', 'integration', 12, 'post-deploy');
  const body = `### Failed actions\n\n- [x] ${marker} Assign the crew leads *(org branch: integration)*\n`;

  it('parses a failed action checkbox with its kind', () => {
    const items = parseManualActionCheckboxes(body);
    expect(items).to.have.length(1);
    expect(items[0]).to.include({ kind: 'failed', actionId: 'action-1', orgBranch: 'integration', prNumber: 12, checked: true, label: 'Assign the crew leads' });
  });

  it('ticks a failed action checkbox', () => {
    const res = checkManualActionCheckboxInBody(body.replace('[x]', '[ ]'), 'action-1', 'integration');
    expect(res.changed).to.be.true;
    expect(res.body).to.contain(`- [x] ${marker}`);
  });
});

describe('Recovery notes', () => {
  it('names the person and the Salesforce user who closed a failed action by hand', () => {
    const note = buildClosedByHandNote('failed', 'Jane Doe', 'jane@acme.com', new Date('2026-10-03T14:05:00.000Z'));
    expect(note).to.equal('Failed in CI, then closed by hand by Jane Doe (jane@acme.com) on 2026-10-03 14:05 UTC.');
  });

  it('says a stopped action was not run, and appends the extra note', () => {
    const note = buildClosedByHandNote('not-run', 'Jane Doe', null, new Date('2026-10-03T14:05:00.000Z'), 'Imported with the data loader.');
    expect(note).to.equal('Not run in CI, then closed by hand by Jane Doe on 2026-10-03 14:05 UTC. Imported with the data loader.');
  });

  it('says who marked a waiting manual action as done', () => {
    const note = buildClosedByHandNote('manual', 'Jane Doe', 'jane@acme.com', new Date('2026-10-03T14:05:00.000Z'));
    expect(note).to.equal('Manual action marked as done by Jane Doe (jane@acme.com) on 2026-10-03 14:05 UTC.');
  });

  it('says an action was marked as done before any deployment reached the org, or after being skipped', () => {
    const date = new Date('2026-10-03T14:05:00.000Z');
    expect(buildMarkedDoneAheadNote('preprod', 'none', 'Jane Doe', 'jane@acme.com.preprod', date)).to.equal(
      'Marked as done by Jane Doe (jane@acme.com.preprod) on 2026-10-03 14:05 UTC, before any deployment to preprod.'
    );
    expect(buildMarkedDoneAheadNote('uat', 'skipped', 'Jane Doe', null, date, 'Done with the data loader.')).to.equal(
      'Skipped in CI, then marked as done by Jane Doe on 2026-10-03 14:05 UTC. Done with the data loader.'
    );
  });

  it('names the Pull Request of a ticked checkbox', () => {
    expect(buildClosedByCheckboxNote('failed', 12)).to.match(/^Failed in CI, then closed by hand via a checkbox in Pull Request #12 \(detected on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\)\.$/);
  });

  it('describes a local run and a run in CI differently', () => {
    expect(buildRunLocallyNote('Jane Doe', 'jane@acme.com', false)).to.match(/^Run locally by Jane Doe \(jane@acme.com\) on /);
    expect(buildRunLocallyNote(null, 'jane@acme.com', true)).to.match(/^Retried by sf hardis:project:action:run as \(jane@acme.com\) on /);
    // A manual action is reached, not run: it stays to do by hand in that org
    expect(buildRunLocallyNote('Jane Doe', 'jane@acme.com', false, 'manual')).to.match(/^Reached by sf hardis:project:action:run as Jane Doe \(jane@acme.com\) on .*: still to do by hand there\.$/);
  });
});

describe('Moved actions', () => {
  it('drops the original copy of an action moved to a fix Pull Request', () => {
    const original = action({ pullRequest: { idNumber: 12, idStr: '12' } as any });
    const copy = action({ movedFrom: 12, pullRequest: { idNumber: 15, idStr: '15' } as any });
    const other = action({ id: 'action-2', pullRequest: { idNumber: 12, idStr: '12' } as any });
    expect(dropActionsMovedToAnotherPullRequest([original, other, copy])).to.deep.equal([other, copy]);
  });

  it('keeps an action with the same id in another Pull Request than the one it was moved from', () => {
    const unrelated = action({ pullRequest: { idNumber: 11, idStr: '11' } as any });
    const copy = action({ movedFrom: 12, pullRequest: { idNumber: 15, idStr: '15' } as any });
    expect(dropActionsMovedToAnotherPullRequest([unrelated, copy])).to.deep.equal([unrelated, copy]);
  });

  it('reads a movedFrom written as a quoted number', () => {
    const original = action({ pullRequest: { idNumber: 12, idStr: '12' } as any });
    const copy = action({ movedFrom: '12' as any, pullRequest: { idNumber: 15, idStr: '15' } as any });
    expect(dropActionsMovedToAnotherPullRequest([original, copy])).to.deep.equal([copy]);
    expect(copy.movedFrom).to.equal(12);
  });

  it('validates movedFrom', () => {
    expect(validateMovedFrom(action({}), 'project')).to.deep.equal([]);
    expect(validateMovedFrom(action({ movedFrom: 12 }), 'pr', '15')).to.deep.equal([]);
    expect(validateMovedFrom(action({ movedFrom: 0 }), 'pr', '15')).to.have.length(1);
    expect(validateMovedFrom(action({ movedFrom: 12 }), 'branch')).to.have.length(1);
    expect(validateMovedFrom(action({ movedFrom: 12 }), 'pr', '12')).to.have.length(1);
    expect(validateMovedFrom(action({ movedFrom: '12' as any }), 'pr', '15')).to.deep.equal([]);
  });
});

describe('getEffectiveActionContext()', () => {
  it('forces run-batch actions to the deployment job', () => {
    expect(getEffectiveActionContext(action({ type: 'run-batch', context: 'all' }))).to.equal('process-deployment-only');
    expect(getEffectiveActionContext(action({ context: 'check-deployment-only' }))).to.equal('check-deployment-only');
    expect(getEffectiveActionContext(action({ context: undefined as any }))).to.equal('all');
  });

  it('lets the validation job list a manual step to do before the deployment, whatever its context', () => {
    expect(getEffectiveActionContext(action({ type: 'manual', context: 'process-deployment-only' }), 'pre-deploy')).to.equal('all');
    expect(getEffectiveActionContext(action({ type: 'manual', context: 'process-deployment-only', when: 'pre-deploy' }))).to.equal('all');
    expect(getEffectiveActionContext(action({ type: 'manual', context: 'process-deployment-only' }), 'post-deploy')).to.equal('process-deployment-only');
    expect(getEffectiveActionContext(action({ type: 'apex', context: 'process-deployment-only' }), 'pre-deploy')).to.equal('process-deployment-only');
  });
});

describe('Actions tried in a developer org', () => {
  let cwd: string;
  let tmp: string;
  beforeEach(() => {
    cwd = process.cwd();
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hardis-local-state-'));
    process.chdir(tmp);
  });
  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('keeps the results of a draft in config/user, one entry per action and org branch', async () => {
    const { upsertLocalActionState, readLocalActionStates, findLocalActionState, getLocalActionStateFile } = await import('../../../src/common/utils/deploymentActionsLocalState.js');
    upsertLocalActionState('draft', entry({ status: 'failed', orgBranch: 'features/US-1' }));
    upsertLocalActionState('draft', entry({ status: 'success', orgBranch: 'features/US-1' }));
    expect(getLocalActionStateFile('draft')).to.equal(path.join('config', 'user', 'deployment-actions', 'draft.json'));
    expect(readLocalActionStates('draft')).to.have.length(1);
    expect(findLocalActionState('draft', 'action-1', 'features/US-1')!.status).to.equal('success');
    expect(readLocalActionStates('42')).to.deep.equal([]);
  });

  it('skips the actions that only make sense in a deployment, and the ones already done in the org', async () => {
    const { getDevOrgSkipReason } = await import('../../../src/common/utils/deploymentActionRunUtils.js');
    const { upsertLocalActionState } = await import('../../../src/common/utils/deploymentActionsLocalState.js');
    expect(getDevOrgSkipReason(action({ context: 'check-deployment-only' }), 0, 'draft', 'features/US-1', true)).to.be.a('string');
    expect(getDevOrgSkipReason(action({ type: 'remove-packagexml-items' }), 0, 'draft', 'features/US-1', true)).to.be.a('string');
    expect(getDevOrgSkipReason(action({}), 0, 'draft', 'features/US-1', true)).to.equal(null);
    upsertLocalActionState('draft', entry({ status: 'success', orgBranch: 'features/US-1' }));
    expect(getDevOrgSkipReason(action({}), 0, 'draft', 'features/US-1', true)).to.be.a('string');
    expect(getDevOrgSkipReason(action({ runOnlyOnceByOrg: false }), 0, 'draft', 'features/US-1', true)).to.equal(null);
  });
});

describe('isUsableAuthorization()', () => {
  it('keeps an authorization whose expiry is unknown, as most sandboxes report it', () => {
    expect(isUsableAuthorization({ isExpired: 'unknown' })).to.equal(true);
    expect(isUsableAuthorization({ isExpired: false })).to.equal(true);
  });

  it('drops an expired or broken authorization', () => {
    expect(isUsableAuthorization({ isExpired: true })).to.equal(false);
    expect(isUsableAuthorization({ isExpired: false, error: 'bad token' })).to.equal(false);
  });
});

describe('Run in another org', () => {
  it('lists the orgs of the major branches first, in pipeline order, named after their branch', () => {
    const choices = buildActionRunOrgChoices(
      [
        { username: 'zoe@acme.com.dev1', instanceUrl: 'https://acme--dev1.sandbox.my.salesforce.com', aliases: ['dev1'] },
        { username: 'ci@acme.com.uat', instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com' },
        { username: 'jane@acme.com.integ', instanceUrl: 'https://acme--integ.sandbox.my.salesforce.com' },
      ],
      [
        { branchName: 'integration', targetUsername: 'ci@acme.com.integ', instanceUrl: 'https://acme--integ.sandbox.my.salesforce.com' },
        { branchName: 'uat', targetUsername: 'ci@acme.com.uat', instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com' },
      ]
    );
    expect(choices.map((choice) => choice.value)).to.deep.equal(['jane@acme.com.integ', 'ci@acme.com.uat', 'zoe@acme.com.dev1']);
    expect(choices[0].title).to.contain('integration');
    expect(choices[2].title).to.equal('zoe@acme.com.dev1 (dev1)');
  });

  it('writes the Backpromotes row a backpromote of that sandbox would write', () => {
    const date = new Date('2026-10-03T14:05:00.000Z');
    const row = buildDevOrgBackpromoteRow(
      action({ when: 'post-deploy' } as any),
      { instanceUrl: 'https://acme--dev-jane.sandbox.my.salesforce.com', username: 'jane@acme.com.dev-jane' },
      '00D000000000001AAA',
      'success',
      'Jane Doe',
      date
    );
    expect(row).to.deep.equal({
      actionId: 'action-1',
      label: 'Assign the crew leads',
      phase: 'post',
      orgLabel: 'dev-jane',
      sandboxName: 'dev-jane',
      orgId: '00D000000000001AAA',
      date: date.toISOString(),
      status: 'success',
      user: 'Jane Doe',
    });
    const target = { instanceUrl: 'https://acme--dev-jane.sandbox.my.salesforce.com', username: 'jane@acme.com.dev-jane' };
    expect(buildDevOrgBackpromoteRow(action({}), target, 'x', 'warning', 'Jane')!.status).to.equal('failed');
    expect(buildDevOrgBackpromoteRow(action({}), target, 'x', 'manual', 'Jane')!.status).to.equal('pending');
    expect(buildDevOrgBackpromoteRow(action({}), target, 'x', 'skipped', 'Jane')).to.equal(null);
  });

  it('decides "already done here" from the Backpromotes row of this org when there is one', () => {
    const done = { actionId: 'action-1', label: 'x', phase: 'post', sandboxName: 'dev-jane', orgId: '00D', date: '2026-10-01T00:00:00.000Z', status: 'success', user: 'Jane' } as const;
    expect(getDevOrgSkipReason(action({}), 12, '12', 'dev-sandboxes', false, done)).to.be.a('string');
    expect(getDevOrgSkipReason(action({}), 12, '12', 'dev-sandboxes', false, { ...done, status: 'failed' })).to.equal(null);
    // Another developer org ran it: nothing recorded for this one, so it runs
    expect(getDevOrgSkipReason(action({}), 12, '12', 'dev-sandboxes', false, null)).to.equal(null);
    expect(getDevOrgSkipReason(action({ runOnlyOnceByOrg: false } as any), 12, '12', 'dev-sandboxes', false, done)).to.equal(null);
  });
});

describe('pickBranchOrgUsername()', () => {
  const uat = { targetUsername: 'ci@acme.com.uat', instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com' };
  it('names the user of the org of the branch, not the default org', () => {
    const auths = [
      { username: 'jane@acme.com.dev-jane', instanceUrl: 'https://acme--dev-jane.sandbox.my.salesforce.com' },
      { username: 'ci@acme.com.uat', instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com' },
    ];
    expect(pickBranchOrgUsername(auths, uat)).to.equal('ci@acme.com.uat');
  });

  it('falls back to another user of the same instance, then to nobody', () => {
    expect(pickBranchOrgUsername([{ username: 'jane@acme.com.uat', instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com/' }], uat)).to.equal('jane@acme.com.uat');
    expect(pickBranchOrgUsername([{ username: 'jane@acme.com.dev-jane', instanceUrl: 'https://acme--dev-jane.sandbox.my.salesforce.com' }], uat)).to.equal(null);
  });
});

describe('normalizeMovedFrom()', () => {
  it('reads a quoted number as a number, and leaves anything else alone', () => {
    const quoted = action({ movedFrom: '12' as any });
    normalizeMovedFrom(quoted);
    expect(quoted.movedFrom).to.equal(12);
    const text = action({ movedFrom: 'abc' as any });
    normalizeMovedFrom(text);
    expect(text.movedFrom).to.equal('abc');
  });
});

describe('forecastAction()', () => {
  const majors = ['integration', 'uat', 'preprod', 'main'];
  afterEach(() => {
    delete (globalThis as any)._deploymentActionsMultiPrState;
  });
  const forecast = (def: Partial<PrePostCommand>, carried = true) =>
    forecastAction(action({ when: 'post-deploy', ...def } as any), 12, 'preprod', majors, carried);
  const seed = (status: DeploymentActionStateEntry['status']) => upsertActionInState(entry({ orgBranch: 'preprod', status }), 12);

  it('leaves out the Pull Requests the promotion does not carry', () => {
    expect(forecast({}, false).forecast).to.equal('not-in-promotion');
  });

  it('honours the branch filters', () => {
    expect(forecast({ includeTargetBranches: ['integration', 'uat'] } as any).forecast).to.equal('not-for-branch');
  });

  it('says what is done, what waits for someone and what failed in the branch', () => {
    seed('success');
    expect(forecast({}).forecast).to.equal('done');
    delete (globalThis as any)._deploymentActionsMultiPrState;
    expect(forecast({ type: 'manual', when: 'pre-deploy' } as any)).to.include({ forecast: 'waiting', reason: 'manual-before-merge' });
    expect(forecast({ type: 'manual' } as any)).to.include({ forecast: 'after-merge', reason: 'manual-after-merge' });
    seed('failed');
    expect(forecast({}).forecast).to.equal('failed');
  });

  it('tells the validation job from the deployment job', () => {
    expect(forecast({}).forecast).to.equal('runs-at-validation');
    expect(forecast({ context: 'process-deployment-only' } as any)).to.include({ forecast: 'runs-at-deployment', reason: 'deploy-only' });
    seed('skipped');
    expect(forecast({})).to.include({ forecast: 'runs-at-deployment', reason: 'skipped-by-validation' });
    expect(forecast({ context: 'check-deployment-only' } as any)).to.include({ forecast: 'not-for-branch', reason: 'validation-only' });
  });

  it('runs an action at every deployment when runOnlyOnceByOrg is false', () => {
    seed('success');
    expect(forecast({ runOnlyOnceByOrg: false } as any)).to.include({ forecast: 'runs-at-deployment', reason: 'every-deployment' });
  });
});

describe('buildCustomUserAlias()', () => {
  it('gives the login of a custom user an alias of its own, never an org branch name', () => {
    expect(buildCustomUserAlias('Jane.Doe@acme.com.uat')).to.equal('action-user-jane-doe-acme-com-uat');
  });
});

describe('isDraftPullRequest()', () => {
  it('reads the draft flag the git provider sets, and draft in the title', () => {
    expect(isDraftPullRequest({ title: 'US-12 Crew Leads', isDraft: true })).to.equal(true);
    expect(isDraftPullRequest({ title: 'Draft: US-12 Crew Leads', isDraft: false })).to.equal(true);
    expect(isDraftPullRequest({ title: 'US-12 [DRAFT] Crew Leads' })).to.equal(true);
    expect(isDraftPullRequest({ title: 'US-12 Crew Leads', isDraft: false })).to.equal(false);
    expect(isDraftPullRequest(null)).to.equal(false);
  });
});

describe('resolveActionRunTarget()', () => {
  const previousCwd = process.cwd();
  let tmpDir: string;
  const org = (instanceUrl: string, username: string) => ({ getConnection: () => ({ instanceUrl, getUsername: () => username }) }) as any;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'action-run-target-'));
    fs.mkdirSync(path.join(tmpDir, 'config', 'branches'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.preprod.yml'), 'mergeTargets: [main]\n');
    fs.writeFileSync(path.join(tmpDir, 'config', 'branches', '.sfdx-hardis.uat.yml'), 'targetUsername: ci@acme.com.uat\ninstanceUrl: https://acme--uat.sandbox.my.salesforce.com\n');
    process.chdir(tmpDir);
    clearListMajorOrgsCache();
  });
  afterEach(() => {
    process.chdir(previousCwd);
    clearListMajorOrgsCache();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('takes the org passed for a major branch whose config declares no org', async () => {
    const target = await resolveActionRunTarget(org('https://acme.my.salesforce.com', 'me@acme.com'), 'preprod', true);
    expect(target).to.include({ orgBranch: 'preprod', isMajorOrg: true, username: 'me@acme.com' });
  });

  it('asks for the org when the config declares none and none is passed', async () => {
    let message = '';
    try {
      await resolveActionRunTarget(undefined, 'preprod', true);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).to.contain('declares no org');
  });

  it('checks the org passed against the org the config declares', async () => {
    const target = await resolveActionRunTarget(org('https://acme--uat.sandbox.my.salesforce.com', 'ci@acme.com.uat'), 'uat', true);
    expect(target).to.include({ orgBranch: 'uat', isMajorOrg: true });
  });
});
