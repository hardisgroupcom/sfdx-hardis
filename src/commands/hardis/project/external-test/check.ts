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
  buildExternalTestResultRows,
  checkExternalTestsOfBranch,
  checkExternalTestsOfPullRequest,
  logNoExternalTestGates,
  resolveExternalTestPullRequest,
} from '../../../../common/utils/externalTestCommandUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class ExternalTestCheck extends SfCommand<any> {
  public static title = 'Check external tests';

  public static description = `
## Command Behavior

**Reads the latest results of the external tests of a Pull Request, or of a branch, from the test tools.**

Nothing is started: this is the status a validation job would see now. Outside CI/CD, an external test whose test tool is not connected is \`unknown\`, never blocking, with how to connect the tool.

- With \`--pr\` (or the Pull Request of the current branch):
  - the pre-deployment external tests are read on the org of the source branch, and the result says which ones would block its validation;
  - the post-deployment external tests are read on the org of the target branch: the tests started by the latest deployments there.
- With \`--branch\`, the external tests that name their tests (suites, or a written list of tickets) are read on the org of that branch: the pre-deployment external tests of its next steps (\`mergeTargets\` of its branch config), and its own post-deployment external tests. The VS Code DevOps Pipeline shows it on the branch.
- An external test whose results only come from running its tests (a generic command with no \`checkCommand\`) is skipped: use [hardis:project:external-test:run](${CONSTANTS.DOC_URL_ROOT}/hardis/project/external-test/run/).
- \`--id\` limits the check to some external tests, by id.
- An external test whose tests are linked to tickets uses the tickets found in the title, description and branch name of the Pull Request.
- With a Pull Request, the results are kept in its **External tests** comment, one column per org: the runs a deployment only started are read again from the tool and their final results replace them, and the pre-deployment results of an open Pull Request are recorded. Release notes read them there.

See [External tests](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-external-tests/).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:external-test:check --agent --pr 123 --json
\`\`\`

No flag is required: without \`--pr\` nor \`--branch\` the command uses the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- Each external test is evaluated in check mode, whatever its \`mode\`: the provider reads the latest run of each test on the environment of the org (\`externalTestEnvironment\` of the branch config, or the \`environment\` of the external test, or the branch name).
- No credential of an org is sent to a test tool: the tool keeps its own.
- The blocking rule is the one of a validation job: a failed, missing or still running result blocks, unless the external test has \`allowFailure: true\` or the Pull Request is a draft.
- The command always ends with exit code 0: with \`--json\`, \`preDeploy\` and \`postDeploy\` hold one result per external test (\`status\`, \`blocking\`, \`tests\`, \`runs\` with links), \`blocking\` counts the blocking ones, and \`recorded\` holds the results the Pull Request comment keeps (one per external test, phase and org, with the tests the tool ran: name, status, suite or ticket, link, duration).
- A started run is replaced only when the tool reports it passed or failed, and not with a run that finished before it was started.
</details>
`;

  public static examples = [
    '$ sf hardis:project:external-test:check',
    '$ sf hardis:project:external-test:check --pr 123',
    '$ sf hardis:project:external-test:check --branch integration',
    '$ sf hardis:project:external-test:check --agent --pr 123 --json',
  ];

  public static reports: CommandReport[] = [
    {
      file: 'external-test-results',
      title: 'External test results',
      description: 'One row per external test: its environment, its status, how many tests passed or failed, and a link to the run in the test tool.',
    },
  ];

  public static flags: any = {
    pr: Flags.string({
      description: 'Number of the Pull Request',
    }),
    branch: Flags.string({
      description: 'Branch whose org is checked, without a Pull Request',
    }),
    id: Flags.string({
      description: 'Comma-separated ids of the external tests to check (default: all)',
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
    const { flags } = await this.parse(ExternalTestCheck);
    const gateIds = flags.id ? String(flags.id).split(',').map((id: string) => id.trim()).filter(Boolean) : undefined;
    if (flags.branch) {
      const results = await checkExternalTestsOfBranch(flags.branch, gateIds);
      await this.logResults(results, flags.branch);
      return { status: 0, branch: flags.branch, results, blocking: 0 } as unknown as AnyJson;
    }
    const pullRequest = await resolveExternalTestPullRequest(flags.pr, true);
    if (!pullRequest) {
      throw new SfError(t('externalTestNoPullRequest'));
    }
    const { preDeploy, postDeploy, recorded } = await checkExternalTestsOfPullRequest(pullRequest, gateIds);
    await this.logResults([...preDeploy, ...postDeploy], `#${pullRequest.idStr}`);
    return {
      status: 0,
      pullRequest: { id: pullRequest.idNumber, sourceBranch: pullRequest.sourceBranch, targetBranch: pullRequest.targetBranch },
      preDeploy,
      postDeploy,
      recorded,
      blocking: preDeploy.filter((result) => result.blocking).length,
    } as unknown as AnyJson;
  }

  private async logResults(results: any[], subject: string): Promise<void> {
    if (results.length === 0) {
      logNoExternalTestGates(this, subject);
      return;
    }
    const blocking = results.filter((result) => result.blocking).length;
    uxLog('action', this, c.cyan(t('externalTestCheckDone', { count: results.length, subject })));
    await uxLogTableWithReport(this, buildExternalTestResultRows(results), ['label', 'when', 'provider', 'environment', 'status', 'result', 'link'], {
      fileNamePrefix: 'external-test-results',
      fileTitle: 'External test results',
    });
    if (blocking > 0) {
      uxLog('warning', this, c.yellow(t('externalTestCheckBlocking', { count: blocking })));
    }
  }
}
