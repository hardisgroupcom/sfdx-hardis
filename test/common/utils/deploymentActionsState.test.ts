/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import {
  buildDeploymentActionsCommentBody,
  buildManualActionCheckboxMarker,
  checkManualActionCheckboxInBody,
  parseDeploymentActionsCommentBody,
  parseManualActionCheckboxes,
  syncManualActionCheckboxes,
  upsertActionInState,
  type ActionDef,
  type DeploymentActionStateEntry,
} from '../../../src/common/utils/deploymentActionsStateUtils.js';
import { GitProvider } from '../../../src/common/gitProvider/index.js';

function entry(overrides: Partial<DeploymentActionStateEntry>): DeploymentActionStateEntry {
  return {
    actionId: 'action-1',
    actionLabel: 'Enable the feature',
    orgBranch: 'integration',
    when: 'pre-deploy',
    executionOrder: 0,
    status: 'success',
    jobId: '1234',
    jobUrl: 'https://ci.example.com/1234',
    date: '2026-08-14T05:00:00.000Z',
    output: '',
    ...overrides,
  };
}

describe('Deployment Actions state comment (matrix format)', () => {
  it('round-trips entries through build and parse', () => {
    const entries = [
      entry({}),
      entry({ orgBranch: 'uat', status: 'manual', jobId: '5678', jobUrl: 'https://ci.example.com/5678' }),
      entry({ actionId: 'action-2', actionLabel: 'Publish the community', when: 'post-deploy', executionOrder: 2, status: 'failed' }),
    ];
    const body = buildDeploymentActionsCommentBody(entries, undefined, 42);
    const parsed = parseDeploymentActionsCommentBody(body);

    expect(parsed).to.have.length(3);
    const first = parsed.find((e) => e.actionId === 'action-1' && e.orgBranch === 'integration');
    expect(first).to.exist;
    expect(first!.status).to.equal('success');
    expect(first!.when).to.equal('pre-deploy');
    expect(first!.executionOrder).to.equal(0);
    expect(first!.actionLabel).to.equal('Enable the feature');
    expect(first!.jobId).to.equal('1234');
    expect(first!.jobUrl).to.equal('https://ci.example.com/1234');
    expect(first!.date).to.equal('2026-08-14');

    const manualEntry = parsed.find((e) => e.actionId === 'action-1' && e.orgBranch === 'uat');
    expect(manualEntry).to.exist;
    expect(manualEntry!.status).to.equal('manual');

    const failedEntry = parsed.find((e) => e.actionId === 'action-2');
    expect(failedEntry).to.exist;
    expect(failedEntry!.status).to.equal('failed');
    expect(failedEntry!.when).to.equal('post-deploy');
    expect(failedEntry!.executionOrder).to.equal(2);
  });

  it('shows one column per org branch and a pending manual actions checklist', () => {
    const entries = [
      entry({}),
      entry({ orgBranch: 'uat', status: 'manual' }),
    ];
    const body = buildDeploymentActionsCommentBody(entries, undefined, 42);

    expect(body).to.contain('| Action | When | integration | uat |');
    // The developer orgs column is labelled, its key stays dev-sandboxes in the hidden rows
    const withDevOrg = buildDeploymentActionsCommentBody([...entries, entry({ orgBranch: 'dev-sandboxes', status: 'manual', jobId: '', jobUrl: '' })], undefined, 42);
    expect(withDevOrg).to.match(/\| Action \| When \|.* Developer orgs \|/);
    expect(withDevOrg).to.not.match(/\| Action \| When \|.* dev-sandboxes \|/);
    expect(parseDeploymentActionsCommentBody(withDevOrg).some((e) => e.orgBranch === 'dev-sandboxes')).to.be.true;
    expect(body).to.contain('#### Needs you');
    expect(body).to.contain('### In uat: 👋 1 to do by hand');
    expect(body).to.contain('- [ ] <!-- sfdx-hardis-manual-action id:action-1 org:uat pr:42 when:pre-deploy --> 👋 ');
    expect(body).to.contain('*Legend:');
    expect(body).to.match(/\*Updated [A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2} UTC\*/);
  });

  it('escapes pipes and newlines in labels and round-trips them intact', () => {
    const entries = [
      entry({ actionLabel: 'Update queue A | queue B\nsecond line', status: 'manual' }),
    ];
    const body = buildDeploymentActionsCommentBody(entries, undefined, 42);

    // No raw pipe or newline may reach the table row or the checklist line
    expect(body).to.contain('Update queue A &#124; queue B second line');
    const reparsed = parseDeploymentActionsCommentBody(body);
    expect(reparsed).to.have.length(1);
    expect(reparsed[0].actionLabel).to.equal('Update queue A | queue B second line');
    expect(reparsed[0].orgBranch).to.equal('integration');
  });

  it('does not fabricate a date from a date-stamped job URL', () => {
    const entries = [
      entry({ date: '', jobUrl: 'https://ci.example.com/builds/2026-08-14/1234' }),
    ];
    const body = buildDeploymentActionsCommentBody(entries, undefined, 42);
    const reparsed = parseDeploymentActionsCommentBody(body);
    expect(reparsed).to.have.length(1);
    expect(reparsed[0].date).to.equal('');
    expect(reparsed[0].jobUrl).to.equal('https://ci.example.com/builds/2026-08-14/1234');
  });

  it('round-trips a warning entry (failed, allowed to fail) through build and parse', () => {
    const entries = [entry({ status: 'warning' })];
    const body = buildDeploymentActionsCommentBody(entries, undefined, 42);
    expect(body).to.contain('⚠️');
    expect(body).to.contain('⚠️ warning (failed, allowed to fail)');

    const parsed = parseDeploymentActionsCommentBody(body);
    expect(parsed).to.have.length(1);
    expect(parsed[0].status).to.equal('warning');
  });

  // A failure allowed to fail did not block the deployment: the comment must not turn red
  it('does not show the error banner for a warning entry', () => {
    const warningBody = buildDeploymentActionsCommentBody([entry({ status: 'warning' })], undefined, 42);
    expect(warningBody).to.contain('pr-banner-actions-completed');
    expect(warningBody).to.not.contain('pr-banner-actions-error');

    const failedBody = buildDeploymentActionsCommentBody([entry({ status: 'failed' })], undefined, 42);
    expect(failedBody).to.contain('pr-banner-actions-error');

    const mixedBody = buildDeploymentActionsCommentBody([entry({ status: 'warning' }), entry({ actionId: 'action-2', status: 'manual' })], undefined, 42);
    expect(mixedBody).to.contain('pr-banner-actions-pending');
  });

  describe('verdict line', () => {
    function deployOnlyDef(id: string, overrides: Partial<ActionDef> = {}): ActionDef {
      return { id, label: id, type: 'command', command: 'echo hello', context: 'process-deployment-only', when: 'post-deploy', executionOrder: 0, ...overrides };
    }

    it('says Nothing to do when every action is done or skipped for good', () => {
      const defs = new Map<string, ActionDef>([['action-2', deployOnlyDef('action-2', { excludeTargetBranches: ['integration'] })]]);
      const body = buildDeploymentActionsCommentBody([
        entry({}),
        entry({ actionId: 'action-2', status: 'skipped' }),
        // A skip with no definition to read cannot be told apart from a final one
        entry({ actionId: 'action-3', status: 'skipped' }),
      ], defs, 42);
      expect(body).to.contain('### ✅ Nothing to do: every deployment action is done or skipped');
    });

    // Training walk 2026-10-08, O-1: a validation skips the deployment-only actions, which run at the merge
    it('names the actions a validation left for the deployment job instead of Nothing to do', () => {
      const defs = new Map<string, ActionDef>([
        ['action-2', deployOnlyDef('action-2')],
        ['action-3', deployOnlyDef('action-3', { type: 'run-batch', context: 'all' })],
        ['action-4', deployOnlyDef('action-4')],
      ]);
      const body = buildDeploymentActionsCommentBody([
        entry({}),
        entry({ actionId: 'action-2', status: 'skipped' }),
        entry({ actionId: 'action-3', status: 'skipped' }),
        entry({ actionId: 'action-4', status: 'skipped' }),
      ], defs, 42);
      expect(body).to.contain('### In integration: ✅ nothing to do now · 🕒 3 after the merge\n');
      expect(body).to.not.contain('Nothing to do:');
      // Nothing to tick: the checklist stays out
      expect(body).to.not.contain('#### Needs you');
      // The matrix and its markers do not change
      expect(parseDeploymentActionsCommentBody(body).filter((e) => e.status === 'skipped')).to.have.length(3);
    });

    it('adds the actions run after the merge to an org that needs someone', () => {
      const defs = new Map<string, ActionDef>([['action-2', deployOnlyDef('action-2')]]);
      const body = buildDeploymentActionsCommentBody([
        entry({ status: 'manual' }),
        entry({ actionId: 'action-2', status: 'skipped' }),
        entry({ actionId: 'action-2', orgBranch: 'uat', status: 'skipped' }),
      ], defs, 42);
      expect(body).to.contain('### In integration: 👋 1 to do by hand · 🕒 1 after the merge / In uat: ✅ nothing to do now · 🕒 1 after the merge\n');
    });

    it('reads the project and branch actions recorded in the comment, which no Pull Request file defines', () => {
      const configDefs = new Map<string, Map<string, ActionDef>>([
        ['', new Map([['project-action', deployOnlyDef('project-action')]])],
        ['uat', new Map([['uat-action', deployOnlyDef('uat-action')]])],
      ]);
      const body = buildDeploymentActionsCommentBody([
        entry({}),
        entry({ actionId: 'project-action', status: 'skipped' }),
        entry({ actionId: 'uat-action', orgBranch: 'uat', status: 'skipped' }),
        // A branch definition only counts in its own org
        entry({ actionId: 'uat-action', status: 'skipped' }),
      ], new Map(), 42, null, configDefs);
      expect(body).to.contain('### In integration: ✅ nothing to do now · 🕒 1 after the merge / In uat: ✅ nothing to do now · 🕒 1 after the merge\n');
    });

    it('stops counting an action once the deployment job ran it', () => {
      const defs = new Map<string, ActionDef>([['action-2', deployOnlyDef('action-2')]]);
      const body = buildDeploymentActionsCommentBody([entry({}), entry({ actionId: 'action-2', status: 'success' })], defs, 42);
      expect(body).to.contain('### ✅ Nothing to do: every deployment action is done or skipped');
    });
  });

  describe('Action Details section', () => {
    function actionDef(overrides: Partial<ActionDef>): ActionDef {
      return {
        id: 'action-1',
        label: 'Enable the feature',
        type: 'command',
        command: 'echo hello',
        context: 'all',
        when: 'pre-deploy',
        executionOrder: 0,
        ...overrides,
      };
    }

    // The former layout was a single line of "**Key:** value | **Key:** value" pairs and italic
    // one-liners per org: hard to scan once an action has several parameters or ran in several orgs.
    it('renders the action properties as a two-column table', () => {
      const defs = new Map<string, ActionDef>([['action-1', actionDef({ runOnlyOnceByOrg: false, allowFailure: true, customUsername: 'admin@example.com' })]]);
      const body = buildDeploymentActionsCommentBody([entry({})], defs, 42);

      expect(body).to.contain('| Property | Value |');
      expect(body).to.contain('| ID | `action-1` |');
      expect(body).to.contain('| Type | command |');
      expect(body).to.contain('| Context | all |');
      expect(body).to.contain('| Run only once per org | no |');
      expect(body).to.contain('| Allow failure | yes |');
      expect(body).to.contain('| Custom username | `admin@example.com` |');
      expect(body).to.contain('| Command | `echo hello` |');
      expect(body).to.not.contain('**ID:**');
    });

    it('renders the results by org as a table, with the output below it', () => {
      const entries = [
        entry({ output: 'Items removed: 1' }),
        entry({ orgBranch: 'uat', status: 'manual', jobId: '5678', jobUrl: 'https://ci.example.com/5678', date: '2026-08-15T05:00:00.000Z' }),
      ];
      const body = buildDeploymentActionsCommentBody(entries, undefined, 42);

      expect(body).to.contain('**Results by org**');
      expect(body).to.contain('| Org branch | Status | Date | Job |');
      expect(body).to.contain('| integration | \u2705 success | 2026-08-14 | [1234](https://ci.example.com/1234) |');
      expect(body).to.contain('| uat | \ud83d\udc4b to do by hand | 2026-08-15 | [5678](https://ci.example.com/5678) |');
      expect(body).to.contain('**Output - integration**\n\n```\nItems removed: 1\n```');
      expect(body).to.not.contain('**Output - uat**');
      expect(body).to.not.contain('*integration - ');
    });

    it('renders a warning entry with its label in the results table', () => {
      const body = buildDeploymentActionsCommentBody([entry({ status: 'warning' })], undefined, 42);
      expect(body).to.contain('| integration | \u26a0\ufe0f warning (failed, allowed to fail) | 2026-08-14 |');
    });

    // Numbered, multi-line steps do not read in a table cell: they stay a block under the table
    it('keeps the manual instructions as a block below the properties table', () => {
      const instructions = '1. Open Setup.\n2. Turn the feature on.\nExpected result: the toggle is on.';
      const defs = new Map<string, ActionDef>([['action-1', actionDef({ type: 'manual', command: '', parameters: { instructions } })]]);
      const body = buildDeploymentActionsCommentBody([entry({ status: 'manual' })], defs, 42);

      expect(body).to.contain('| Type | manual |');
      expect(body).to.contain('**Instructions**\n\n' + instructions + '\n\n');
      expect(body).to.not.contain('| Instructions |');
    });

    it('lists the type-specific parameters and the target branches as rows', () => {
      const defs = new Map<string, ActionDef>([['action-1', actionDef({
        type: 'schedule-batch',
        command: '',
        includeTargetBranches: ['integration', 'uat'],
        parameters: { className: 'MyBatch', cronExpression: '0 0 4 ? * SAT', jobName: 'MyBatch_Schedule' },
      })]]);
      const body = buildDeploymentActionsCommentBody([entry({})], defs, 42);

      expect(body).to.contain('| Include target branches | integration, uat |');
      expect(body).to.contain('| Class name | `MyBatch` |');
      expect(body).to.contain('| Cron expression | `0 0 4 ? * SAT` |');
      expect(body).to.contain('| Job name | MyBatch_Schedule |');
    });

    it('lists the run-batch parameters as rows', () => {
      const defs = new Map<string, ActionDef>([['action-1', actionDef({
        type: 'run-batch',
        command: '',
        parameters: { className: 'MyBatch', runMode: 'wait', batchSize: 50, waitTimeoutMinutes: 30, successEvenIfBatchErrors: true },
      })]]);
      const body = buildDeploymentActionsCommentBody([entry({})], defs, 42);

      expect(body).to.contain('| Class name | `MyBatch` |');
      expect(body).to.contain('| Run mode | wait |');
      expect(body).to.contain('| Batch size | 50 |');
      expect(body).to.contain('| Wait timeout (minutes) | 30 |');
      expect(body).to.contain('| Success even if batch errors | true |');
      expect(body).to.not.contain('| runMode |');
    });

    // A pipe would end the cell. Inside inline code the HTML entity is not decoded, so the
    // backslash escape is used there; plain text keeps the entity like the matrix labels.
    it('escapes pipes in property values without breaking the table', () => {
      const defs = new Map<string, ActionDef>([['action-1', actionDef({
        command: 'cat file | grep x',
        parameters: { note: 'a | b' },
      })]]);
      const body = buildDeploymentActionsCommentBody([entry({})], defs, 42);

      expect(body).to.contain('| Command | `cat file \\| grep x` |');
      expect(body).to.contain('| note | a &#124; b |');
    });

    it('still shows the ID when the action definition is not available', () => {
      const body = buildDeploymentActionsCommentBody([entry({})], undefined, 42);
      expect(body).to.contain('| ID | `action-1` |');
      expect(body).to.contain('| Properties | *not available - YAML file not found* |');
    });
  });

  describe('upsertActionInState()', () => {
    afterEach(() => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
    });

    // Seen on a promotion: a ticked check-only manual action was recorded success by the checkbox
    // sync, then the deployment job's context skip overwrote the entry with skipped, so the next
    // job's sync recorded the tick again - forever.
    it('keeps a success entry when a skip of the same action and org is tracked afterwards', () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status: 'success', jobId: '111', date: '2026-08-23T20:01:00.000Z' }), 483);
      upsertActionInState(entry({ status: 'skipped', jobId: '222', date: '2026-08-23T20:35:00.000Z' }), 483);

      const state = (globalThis as any)._deploymentActionsMultiPrState;
      const kept = state.entriesByPr.get(483).find((e: DeploymentActionStateEntry) => e.actionId === 'action-1');
      expect(kept.status).to.equal('success');
      expect(kept.jobId).to.equal('111');
    });

    it('still lets a real outcome replace a success, and a skip replace a skip', () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status: 'success' }), 483);
      upsertActionInState(entry({ status: 'failed', jobId: '333' }), 483);
      let state = (globalThis as any)._deploymentActionsMultiPrState;
      expect(state.entriesByPr.get(483)[0].status).to.equal('failed');

      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status: 'skipped', jobId: '444' }), 483);
      upsertActionInState(entry({ status: 'skipped', jobId: '555' }), 483);
      state = (globalThis as any)._deploymentActionsMultiPrState;
      expect(state.entriesByPr.get(483)[0].jobId).to.equal('555');
      // and a success replaces a skip (the checkbox sync path)
      upsertActionInState(entry({ status: 'success', jobId: '666' }), 483);
      expect(state.entriesByPr.get(483)[0].status).to.equal('success');
    });

    // Seen on the Bitbucket end to end run: a manual action of a story still waiting to be
    // performed in uat. Any later job whose scope holds that Pull Request skips the action as
    // "already run in this org", which used to overwrite the manual entry with a skip. The action
    // then disappeared from the "Pending manual actions" list, so the release manager had no
    // checkbox left to tick and the org branch showed a skip for a step nobody had performed.
    it('keeps a manual action waiting when a later job skips it', () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status: 'manual', jobId: '111', date: '2026-09-07T21:01:00.000Z' }), 483);
      upsertActionInState(entry({ status: 'skipped', jobId: '222', date: '2026-09-07T21:57:00.000Z' }), 483);

      const state = (globalThis as any)._deploymentActionsMultiPrState;
      const kept = state.entriesByPr.get(483).find((e: DeploymentActionStateEntry) => e.actionId === 'action-1');
      expect(kept.status).to.equal('manual');
      expect(kept.jobId).to.equal('111');
    });

    it('keeps a failure when a later job skips the same action', () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status: 'failed', jobId: '111' }), 483);
      upsertActionInState(entry({ status: 'skipped', jobId: '222' }), 483);

      const state = (globalThis as any)._deploymentActionsMultiPrState;
      expect(state.entriesByPr.get(483)[0].status).to.equal('failed');
    });

    it('still lets a manual action become a success once it is ticked', () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status: 'manual', jobId: '111' }), 483);
      upsertActionInState(entry({ status: 'success', jobId: '222' }), 483);

      const state = (globalThis as any)._deploymentActionsMultiPrState;
      expect(state.entriesByPr.get(483)[0].status).to.equal('success');
    });

    it('records a skip normally when the action has no entry yet for the org', () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      upsertActionInState(entry({ status: 'skipped', orgBranch: 'uat' }), 483);
      const state = (globalThis as any)._deploymentActionsMultiPrState;
      expect(state.entriesByPr.get(483)[0].status).to.equal('skipped');
    });
  });

  describe('syncManualActionCheckboxes()', () => {
    const originalList = GitProvider.tryListPullRequestCommentsByMarker;
    const originalGetBody = GitProvider.tryGetDeploymentActionsCommentBodyForPr;

    afterEach(() => {
      GitProvider.tryListPullRequestCommentsByMarker = originalList;
      GitProvider.tryGetDeploymentActionsCommentBodyForPr = originalGetBody;
      delete (globalThis as any)._deploymentActionsMultiPrState;
    });

    // Seen on a promotion: the validation comment of Pull Request 483 carried a ticked checkbox of
    // an action owned by Pull Request 444, outside the scope. On every job scanning that comment,
    // the tick was recorded again with the job's date, and 444's comment rewritten.
    it('does not re-record a tick already stored on a Pull Request outside the scope', async () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      const marker = buildManualActionCheckboxMarker('enable-feature', 'integration', 444, 'pre-deploy');
      const foreignDone = entry({ actionId: 'enable-feature', actionLabel: 'Enable the feature', orgBranch: 'integration', jobId: '960332', jobUrl: 'https://ci.example.com/960332', date: '2026-07-26T09:00:00.000Z' });
      const bodies: Record<number, string> = {
        444: buildDeploymentActionsCommentBody([foreignDone], undefined, 444),
        483: buildDeploymentActionsCommentBody([], undefined, 483),
      };
      const loadedPrs: number[] = [];
      GitProvider.tryGetDeploymentActionsCommentBodyForPr = async (prNumber: number) => {
        loadedPrs.push(prNumber);
        return bodies[prNumber] ?? null;
      };
      GitProvider.tryListPullRequestCommentsByMarker = async (_marker: string, prNumber?: number) =>
        prNumber === 483 ? [{ prNumber: 483, ref: 1, body: `- [x] ${marker} Enable the feature` }] : [];

      await syncManualActionCheckboxes([483], () => { throw new Error("unchanged checkbox claimed"); });

      // The out-of-scope Pull Request state was loaded on demand, and its entry left untouched
      expect(loadedPrs).to.include(444);
      const state = (globalThis as any)._deploymentActionsMultiPrState;
      const kept = state.entriesByPr.get(444).find((e: DeploymentActionStateEntry) => e.actionId === 'enable-feature');
      expect(kept.date).to.equal('2026-07-26');
      expect(kept.jobId).to.equal('960332');
      expect(state.dirtyPrs.has(444)).to.equal(false);
    });

    it('still records a tick whose action has no state yet', async () => {
      delete (globalThis as any)._deploymentActionsMultiPrState;
      const marker = buildManualActionCheckboxMarker('enable-feature', 'uat', 483, 'pre-deploy');
      GitProvider.tryGetDeploymentActionsCommentBodyForPr = async () => null;
      GitProvider.tryListPullRequestCommentsByMarker = async (_marker: string, prNumber?: number) =>
        prNumber === 483 ? [{ prNumber: 483, ref: 1, body: `- [x] ${marker} Enable the feature` }] : [];

      let claims = 0;
      await syncManualActionCheckboxes([483], () => { claims++; });
      expect(claims).to.equal(1);

      const state = (globalThis as any)._deploymentActionsMultiPrState;
      const recorded = state.entriesByPr.get(483).find((e: DeploymentActionStateEntry) => e.actionId === 'enable-feature' && e.orgBranch === 'uat');
      expect(recorded.status).to.equal('success');
      expect(recorded.output).to.contain('ticked checkbox');
    });
  });

  it('shows the banner in place of the title heading, with the title as alt text', () => {
    const body = buildDeploymentActionsCommentBody([entry({})], undefined, 42);
    expect(body).to.contain('![🛠️ Deployment Actions](');
    expect(body).to.not.contain('## 🛠️ Deployment Actions');
  });

  it('keeps the title heading when banners are disabled', () => {
    process.env.SFDX_HARDIS_PR_COMMENT_BANNERS = 'false';
    try {
      const body = buildDeploymentActionsCommentBody([entry({})], undefined, 42);
      expect(body).to.contain('## 🛠️ Deployment Actions');
      expect(body).to.not.contain('pr-banner-');
    } finally {
      delete process.env.SFDX_HARDIS_PR_COMMENT_BANNERS;
    }
  });

  it('keeps the previous navigation when the process does not know the comment links', () => {
    const previousBody = [
      '<!-- sfdx-hardis deployment-actions-state -->',
      '<!-- sfdx-hardis nav-start -->',
      '[🔍 Validation](https://git.example.com/pr/42#c1) | **🛠️ Actions**',
      '<!-- sfdx-hardis nav-end -->',
      '',
      'old content',
    ].join('\n');
    const body = buildDeploymentActionsCommentBody([entry({})], undefined, 42, previousBody);
    expect(body).to.contain('[🔍 Validation](https://git.example.com/pr/42#c1) | **🛠️ Actions**');
  });

  it('still parses the legacy one-row-per-org format', () => {
    const legacyBody = `<!-- sfdx-hardis deployment-actions-state -->
## Deployment Actions

| Action | Org branch | When | Status | Job |
|--------|------------|------|--------|-----|
| <!-- actionId:legacy-1 order:1 --> Old action | uat_mercury | post-deploy | ✅ success (2026-07-22) | [36720](https://ci.example.com/36720) |
`;
    const parsed = parseDeploymentActionsCommentBody(legacyBody);
    expect(parsed).to.have.length(1);
    expect(parsed[0].actionId).to.equal('legacy-1');
    expect(parsed[0].orgBranch).to.equal('uat_mercury');
    expect(parsed[0].status).to.equal('success');
    expect(parsed[0].date).to.equal('2026-07-22');
    expect(parsed[0].jobId).to.equal('36720');
  });
});

describe('Manual action checkboxes', () => {
  const marker = buildManualActionCheckboxMarker('action-1', 'uat', 42);
  const body = `#### Manual Actions to perform after deployment:

- [ ] ${marker} Create the inbound Email Service ([42](https://git.example.com/pr/42))
- [x] ${buildManualActionCheckboxMarker('action-2', 'uat', 43)} Assign the permission sets
`;

  it('parses ticked and unticked items', () => {
    const items = parseManualActionCheckboxes(body);
    expect(items).to.have.length(2);
    expect(items[0]).to.include({ actionId: 'action-1', orgBranch: 'uat', prNumber: 42, checked: false });
    expect(items[1]).to.include({ actionId: 'action-2', orgBranch: 'uat', prNumber: 43, checked: true });
  });

  it('ticks the right checkbox and reports the change', () => {
    const res = checkManualActionCheckboxInBody(body, 'action-1', 'uat');
    expect(res.changed).to.be.true;
    expect(res.body).to.contain(`- [x] ${marker}`);
    const again = checkManualActionCheckboxInBody(res.body, 'action-1', 'uat');
    expect(again.changed).to.be.false;
  });

  it('ticks a checkbox on a star-bulleted line too', () => {
    const starBody = `* [ ] ${marker} Create the inbound Email Service\n`;
    const res = checkManualActionCheckboxInBody(starBody, 'action-1', 'uat');
    expect(res.changed).to.be.true;
    expect(res.body).to.contain(`* [x] ${marker}`);
  });

  it('does not touch checkboxes of another org branch', () => {
    const res = checkManualActionCheckboxInBody(body, 'action-1', 'integration');
    expect(res.changed).to.be.false;
    expect(res.body).to.equal(body);
  });

  it('round-trips an action id containing whitespace', () => {
    const spacedId = 'enable feature X';
    const spacedMarker = buildManualActionCheckboxMarker(spacedId, 'uat', 42);
    const spacedBody = `- [x] ${spacedMarker} Enable feature X\n`;
    const items = parseManualActionCheckboxes(spacedBody);
    expect(items).to.have.length(1);
    expect(items[0]).to.include({ actionId: spacedId, orgBranch: 'uat', prNumber: 42, checked: true });
    const untickedBody = `- [ ] ${spacedMarker} Enable feature X\n`;
    const res = checkManualActionCheckboxInBody(untickedBody, spacedId, 'uat');
    expect(res.changed).to.be.true;
  });
});

/**
 * The whole state round-trips through the markdown of the Pull Request comment, so outputs that
 * are not serialized there are lost between two jobs. Without this, a runOnlyOnceByOrg action
 * would replay nothing and every later deployment would break the actions consuming its outputs.
 */
describe('Deployment Actions state comment - custom function outputs', () => {
  it('round-trips the outputs of an action through build and parse', () => {
    const entries = [entry({ outputs: { accountId: '001xx000003DHPl', count: 3 } })];
    const parsed = parseDeploymentActionsCommentBody(
      buildDeploymentActionsCommentBody(entries, undefined, 42)
    );
    expect(parsed).to.have.length(1);
    expect(parsed[0].outputs).to.deep.equal({ accountId: '001xx000003DHPl', count: 3 });
  });

  it('keeps the other cell values readable next to the outputs marker', () => {
    const entries = [entry({ outputs: { accountId: '001' } })];
    const parsed = parseDeploymentActionsCommentBody(
      buildDeploymentActionsCommentBody(entries, undefined, 42)
    );
    expect(parsed[0].status).to.equal('success');
    expect(parsed[0].date).to.equal('2026-08-14');
    expect(parsed[0].jobId).to.equal('1234');
    expect(parsed[0].jobUrl).to.equal('https://ci.example.com/1234');
  });

  it('hides the marker from the rendered comment', () => {
    const body = buildDeploymentActionsCommentBody([entry({ outputs: { a: 'b' } })], undefined, 42);
    // An HTML comment renders as nothing, and must not break the markdown table
    expect(body).to.match(/<!-- outputs:[A-Za-z0-9+/=]+ -->/);
    expect(body.split('\n').filter((line) => line.includes('outputs:'))).to.have.length(1);
  });

  it('writes no marker when the action returned no output', () => {
    const body = buildDeploymentActionsCommentBody([entry({})], undefined, 42);
    expect(body).to.not.match(/outputs:/);
    expect(parseDeploymentActionsCommentBody(body)[0].outputs).to.equal(undefined);
  });

  it('drops outputs too large to belong in a Pull Request comment', () => {
    const body = buildDeploymentActionsCommentBody(
      [entry({ outputs: { blob: 'x'.repeat(5000) } })],
      undefined,
      42
    );
    expect(body).to.not.match(/outputs:/);
  });

  it('survives a value containing the characters that would break the table', () => {
    const outputs = { tricky: 'a | b\nc --> d "e"' };
    const parsed = parseDeploymentActionsCommentBody(
      buildDeploymentActionsCommentBody([entry({ outputs })], undefined, 42)
    );
    expect(parsed[0].outputs).to.deep.equal(outputs);
  });
});
