import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { AnyJson } from '@salesforce/ts-types';
import { Messages, SfError } from '@salesforce/core';
import c from 'chalk';
import { isCI, uxLog } from '../../../../common/utils/index.js';
import { t } from '../../../../common/utils/i18n.js';
import { CONSTANTS } from '../../../../config/index.js';
import { promptExternalTestGate, resolveExternalTestPullRequest, runExternalTestOfBranch, runExternalTestOfPullRequest } from '../../../../common/utils/externalTestCommandUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class ExternalTestRun extends SfCommand<any> {
  public static title = 'Run an external test';

  public static description = `
## Command Behavior

**Runs one external test of a Pull Request, or of a branch, now, in its test tool.**

- A pre-deployment external test runs its tests on the org of the source branch of the Pull Request and waits for their results, even when its \`mode\` is \`check\`: use it when its latest results are red or missing.
- A post-deployment external test starts its tests on the org of the target branch and does not wait for them.
- With \`--branch\`, a pre-deployment external test of the next steps of the branch whose tests run on the sources (generic command with \`needsOrg: false\`) runs on that branch, its source. The branch must be checked out: its sources are the working copy. The VS Code DevOps Pipeline offers it in the External tests tab of the branch.
- With a Pull Request, the result is kept in its **External tests** comment, in the column of its target branch: a started run is replaced by its final result when it is read again (check command, next validation, release notes).
- Without \`--id\`, the command asks which external test to run.
- Only providers that can start tests can run (TestZeus, generic command). Xray and Azure DevOps Test Plans only store results.

See [External tests](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-external-tests/).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:external-test:run --agent --pr 123 --id e2e-tickets --json
\`\`\`

Required in agent mode: \`--id\`. Without \`--pr\` nor \`--branch\`, the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- The external test is found among the pre-deployment external tests, then the post-deployment ones, of the project, of the target branch and of the Pull Request.
- No credential of an org is sent to a test tool: the external test only names the environment of the tool, which holds its own.
- A pre-deployment external test waits at most \`timeoutMinutes\` (default 60).
- With \`--json\`, \`result\` holds the result of the external test: \`status\`, \`tests\`, and \`runs\` with their links in the test tool.
</details>
`;

  public static examples = [
    '$ sf hardis:project:external-test:run',
    '$ sf hardis:project:external-test:run --pr 123 --id e2e-tickets',
    '$ sf hardis:project:external-test:run --agent --pr 123 --id e2e-tickets --json',
    '$ sf hardis:project:external-test:run --agent --branch integration --id apex-aer',
  ];

  public static flags: any = {
    pr: Flags.string({
      description: 'Number of the Pull Request',
      exclusive: ['branch'],
    }),
    branch: Flags.string({
      description: 'Branch whose pre-deployment external test runs on its sources (checked out)',
      exclusive: ['pr'],
    }),
    id: Flags.string({
      description: 'Id of the external test to run',
    }),
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    debug: Flags.boolean({
      char: 'd',
      default: false,
      description: messages.getMessage('debugMode'),
    }),
    websocket: Flags.string({
      description: messages.getMessage('websocket'),
    }),
    skipauth: Flags.boolean({
      description: 'Skip authentication check when a default username is required',
    }),
  };

  public static requiresProject = true;

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(ExternalTestRun);
    const headless = flags.agent === true || isCI;
    if (flags.branch) {
      if (!flags.id) {
        throw new SfError(t('missingRequiredFlag', { flag: 'id' }));
      }
      uxLog('action', this, c.cyan(t('externalTestRunningGateOfBranch', { id: flags.id, branch: flags.branch })));
      const branchResult = await runExternalTestOfBranch(flags.branch, flags.id);
      for (const run of branchResult.runs.filter((candidate) => candidate.url)) {
        uxLog('log', this, c.grey(`- ${run.label || run.id}: ${run.url}`));
      }
      return { status: 0, branch: flags.branch, result: branchResult } as unknown as AnyJson;
    }
    const pullRequest = await resolveExternalTestPullRequest(flags.pr, headless);
    if (!pullRequest) {
      throw new SfError(t('externalTestNoPullRequest'));
    }
    let gateId: string | undefined = flags.id;
    if (!gateId) {
      if (headless) {
        throw new SfError(t('missingRequiredFlag', { flag: 'id' }));
      }
      gateId = await promptExternalTestGate(pullRequest);
    }
    uxLog('action', this, c.cyan(t('externalTestRunningGate', { id: gateId, pr: pullRequest.idStr })));
    // The evaluation already logged the result of the gate: only its runs are added here
    const result = await runExternalTestOfPullRequest(pullRequest, gateId);
    for (const run of result.runs.filter((candidate) => candidate.url)) {
      uxLog('log', this, c.grey(`- ${run.label || run.id}: ${run.url}`));
    }
    return { status: 0, pullRequest: { id: pullRequest.idNumber }, result } as unknown as AnyJson;
  }
}
