import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { AnyJson } from '@salesforce/ts-types';
import { Messages } from '@salesforce/core';
import c from 'chalk';
import { uxLog } from '../../../../common/utils/index.js';
import { t } from '../../../../common/utils/i18n.js';
import { CONSTANTS } from '../../../../config/index.js';
import { uxLogTableWithReport } from '../../../../common/utils/filesUtils.js';
import type { CommandReport } from '../../../../common/docBuilder/commandScreenshots.js';
import { listDeclaredTestRunProviders, listTestRunGatesForCommand, logNoTestRunGates, resolveTestRunPullRequest } from '../../../../common/utils/testRunCommandUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class TestRunList extends SfCommand<any> {
  public static title = 'List test run gates';

  public static description = `
## Command Behavior

**Lists the test run gates that apply to a Pull Request, or to a target branch.**

Test run gates check that external tests are green before a deployment (\`testRunsPreDeploy\`), or start external tests after a deployment (\`testRunsPostDeploy\`). They are declared in \`.sfdx-hardis.yml\`, in the config of a branch, and in the \`scripts/actions/.sfdx-hardis.<PR>.yml\` file of a Pull Request, and the three levels add up.

- With \`--pr\`, the gates of the project, of the target branch of the Pull Request and of the Pull Request itself.
- With \`--target-branch\` and no Pull Request, the gates of the project and of that branch.
- Without either, the Pull Request of the current branch, or the gates of the current branch.
- A gate may only use a test tool declared in \`testRunProviders\` of the project config: \`--json\` returns them in \`providers\`.
- Nothing is read from the test tools: see [hardis:project:test-run:check](${CONSTANTS.DOC_URL_ROOT}/hardis/project/test-run/check/) for the results.

See [Test run gates](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-test-runs/).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:test-run:list --agent --pr 123 --json
\`\`\`

No flag is required: without \`--pr\` the command uses the Pull Request of the current branch, or the current branch itself.

<details markdown="1">
<summary>Technical explanations</summary>

- Gates are read in order: project config, branch config file of the target branch, then the Pull Request config (\`scripts/actions/.sfdx-hardis.<PR>.yml\`, or a YAML block of its description).
- A \`testUsername\` written in a Pull Request config applies to the gates of that Pull Request only.
- With \`--json\`, the result holds \`preDeploy\` and \`postDeploy\`: the gate definitions, each with its \`origin\` (project, branch, pull-request) and \`pullRequestId\`.
- A git provider token is needed to read a Pull Request by number.
</details>
`;

  public static examples = [
    '$ sf hardis:project:test-run:list',
    '$ sf hardis:project:test-run:list --pr 123',
    '$ sf hardis:project:test-run:list --target-branch uat',
    '$ sf hardis:project:test-run:list --agent --pr 123 --json',
  ];

  public static reports: CommandReport[] = [
    {
      file: 'test-run-gates',
      title: 'Test run gates',
      description: 'One row per test run gate: its phase, its test tool, what it tests and where it was declared.',
    },
  ];

  public static flags: any = {
    pr: Flags.string({
      description: 'Number of the Pull Request',
    }),
    'target-branch': Flags.string({
      description: 'Target branch, when there is no Pull Request',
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
    const { flags } = await this.parse(TestRunList);
    const pullRequest = flags['target-branch'] && !flags.pr ? null : await resolveTestRunPullRequest(flags.pr, true);
    const { preDeploy, postDeploy } = await listTestRunGatesForCommand(pullRequest, flags['target-branch'] || null);
    const subject = pullRequest ? `#${pullRequest.idStr}` : flags['target-branch'] || '';
    if (preDeploy.length + postDeploy.length === 0) {
      logNoTestRunGates(this, subject);
    } else {
      uxLog('action', this, c.cyan(t('testRunGatesListed', { count: preDeploy.length + postDeploy.length, subject })));
      const rows = [...preDeploy, ...postDeploy].map((gate) => ({
        id: gate.id,
        label: gate.label || '',
        when: gate.when || '',
        provider: gate.provider,
        mode: gate.when === 'post-deploy' ? 'trigger' : gate.mode || 'check',
        tests: gate.scope === 'suites' ? (gate.suites || []).join(', ') : (gate.tickets || []).join(', ') || t('testRunTicketsOfDeployment'),
        origin: gate.pullRequestId ? `${gate.origin} #${gate.pullRequestId}` : gate.origin || '',
      }));
      await uxLogTableWithReport(this, rows, ['id', 'label', 'when', 'provider', 'mode', 'tests', 'origin'], { fileNamePrefix: 'test-run-gates', fileTitle: 'Test run gates' });
    }
    return {
      status: 0,
      pullRequest: pullRequest ? { id: pullRequest.idNumber, sourceBranch: pullRequest.sourceBranch, targetBranch: pullRequest.targetBranch } : null,
      providers: await listDeclaredTestRunProviders(),
      preDeploy,
      postDeploy,
    } as unknown as AnyJson;
  }
}
