import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { AnyJson } from '@salesforce/ts-types';
import { Messages, SfError } from '@salesforce/core';
import c from 'chalk';
import { uxLog } from '../../../../common/utils/index.js';
import { t } from '../../../../common/utils/i18n.js';
import { CONSTANTS } from '../../../../config/index.js';
import { uxLogTableWithReport } from '../../../../common/utils/filesUtils.js';
import type { CommandReport } from '../../../../common/docBuilder/commandScreenshots.js';
import {
  buildTestRunResultRows,
  checkTestRunsOfBranch,
  checkTestRunsOfPullRequest,
  logNoTestRunGates,
  resolveTestRunPullRequest,
} from '../../../../common/utils/testRunCommandUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class TestRunCheck extends SfCommand<any> {
  public static title = 'Check test run gates';

  public static description = `
## Command Behavior

**Reads the latest results of the test run gates of a Pull Request, or of a branch, from the test tools.**

Nothing is started: this is the status a validation job would see now.

- With \`--pr\` (or the Pull Request of the current branch):
  - the pre-deployment gates are read on the org of the source branch, and the result says which ones would block its validation;
  - the post-deployment gates are read on the org of the target branch: the tests started by the latest deployments there.
- With \`--branch\`, the gates that name their tests (suites, or a written list of tickets) are read on the org of that branch: the pre-deployment gates of its next steps (\`mergeTargets\` of its branch config), and its own post-deployment gates. The VS Code DevOps Pipeline shows it on the branch.
- A gate whose results only come from running its tests (a generic command with no \`checkCommand\`) is skipped: use [hardis:project:test-run:run](${CONSTANTS.DOC_URL_ROOT}/hardis/project/test-run/run/).
- \`--gate\` limits the check to some gates.
- A gate whose tests are linked to tickets uses the tickets found in the title, description and branch name of the Pull Request.

See [Test run gates](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-test-runs/).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:test-run:check --agent --pr 123 --json
\`\`\`

No flag is required: without \`--pr\` nor \`--branch\` the command uses the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- Each gate is evaluated in check mode, whatever its \`mode\`: the provider reads the latest run of each test on the environment of the org (\`testRunEnvironment\` of the branch config, or the \`environment\` of the gate, or the branch name).
- No credential of an org is sent to a test tool: the tool keeps its own.
- The blocking rule is the one of a validation job: a failed, missing or still running result blocks, unless the gate has \`allowFailure: true\` or the Pull Request is a draft.
- The command always ends with exit code 0: with \`--json\`, \`preDeploy\` and \`postDeploy\` hold one result per gate (\`status\`, \`blocking\`, \`tests\`, \`runs\` with links), and \`blocking\` counts the blocking ones.
</details>
`;

  public static examples = [
    '$ sf hardis:project:test-run:check',
    '$ sf hardis:project:test-run:check --pr 123',
    '$ sf hardis:project:test-run:check --branch integration',
    '$ sf hardis:project:test-run:check --agent --pr 123 --json',
  ];

  public static reports: CommandReport[] = [
    {
      file: 'test-run-results',
      title: 'Test run results',
      description: 'One row per test run gate: its environment, its status, how many tests passed or failed, and a link to the run in the test tool.',
    },
  ];

  public static flags: any = {
    pr: Flags.string({
      description: 'Number of the Pull Request',
    }),
    branch: Flags.string({
      description: 'Branch whose org is checked, without a Pull Request',
    }),
    gate: Flags.string({
      description: 'Comma-separated ids of the gates to check (default: all)',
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
    const { flags } = await this.parse(TestRunCheck);
    const gateIds = flags.gate ? String(flags.gate).split(',').map((id: string) => id.trim()).filter(Boolean) : undefined;
    if (flags.branch) {
      const results = (await checkTestRunsOfBranch(flags.branch)).filter((result) => !gateIds || gateIds.includes(result.id));
      await this.logResults(results, flags.branch);
      return { status: 0, branch: flags.branch, results, blocking: 0 } as unknown as AnyJson;
    }
    const pullRequest = await resolveTestRunPullRequest(flags.pr, true);
    if (!pullRequest) {
      throw new SfError(t('testRunNoPullRequest'));
    }
    const { preDeploy, postDeploy } = await checkTestRunsOfPullRequest(pullRequest, gateIds);
    await this.logResults([...preDeploy, ...postDeploy], `#${pullRequest.idStr}`);
    return {
      status: 0,
      pullRequest: { id: pullRequest.idNumber, sourceBranch: pullRequest.sourceBranch, targetBranch: pullRequest.targetBranch },
      preDeploy,
      postDeploy,
      blocking: preDeploy.filter((result) => result.blocking).length,
    } as unknown as AnyJson;
  }

  private async logResults(results: any[], subject: string): Promise<void> {
    if (results.length === 0) {
      logNoTestRunGates(this, subject);
      return;
    }
    const blocking = results.filter((result) => result.blocking).length;
    uxLog('action', this, c.cyan(t('testRunCheckDone', { count: results.length, subject })));
    await uxLogTableWithReport(this, buildTestRunResultRows(results), ['gate', 'when', 'provider', 'environment', 'status', 'result', 'link'], {
      fileNamePrefix: 'test-run-results',
      fileTitle: 'Test run results',
    });
    if (blocking > 0) {
      uxLog('warning', this, c.yellow(t('testRunCheckBlocking', { count: blocking })));
    }
  }
}
