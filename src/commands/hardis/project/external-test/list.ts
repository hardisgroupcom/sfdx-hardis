import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { AnyJson } from '@salesforce/ts-types';
import { Messages } from '@salesforce/core';
import c from 'chalk';
import { uxLog } from '../../../../common/utils/index.js';
import { t } from '../../../../common/utils/i18n.js';
import { CONSTANTS } from '../../../../config/index.js';
import { uxLogTableWithReport } from '../../../../common/utils/filesUtils.js';
import type { CommandReport } from '../../../../common/docBuilder/commandScreenshots.js';
import { listDeclaredExternalTestProviders, listExternalTestGatesForCommand, logNoExternalTestGates, resolveExternalTestPullRequest } from '../../../../common/utils/externalTestCommandUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class ExternalTestList extends SfCommand<any> {
  public static title = 'List external tests';

  public static description = `
## Command Behavior

**Lists the external tests that apply to a Pull Request, or to a target branch.**

External tests are tests run by a test tool outside Salesforce (TestZeus, Xray, Azure DevOps Test Plans, a command of your own). They must be green before a deployment (\`externalTestsPreDeploy\`), or they are started after a deployment (\`externalTestsPostDeploy\`). They are declared in \`.sfdx-hardis.yml\`, in the config of a branch, and in the \`scripts/actions/.sfdx-hardis.<PR>.yml\` file of a Pull Request, and the three levels add up.

- With \`--pr\`, the external tests of the project, of the target branch of the Pull Request and of the Pull Request itself.
- With \`--target-branch\` and no Pull Request, the external tests of the project and of that branch.
- Without either, the Pull Request of the current branch, or the external tests of the current branch.
- An external test may only use a test tool declared in \`externalTestProviders\` of the project config: \`--json\` returns them in \`providers\`, each with \`gateFields\`: the fields of an external test of that tool for each phase, in the order the VS Code editor shows them (the settings of the tool included), \`null\` when the tool cannot be used in that phase.
- Nothing is read from the test tools: see [hardis:project:external-test:check](${CONSTANTS.DOC_URL_ROOT}/hardis/project/external-test/check/) for the results.

See [External tests](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-external-tests/).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:external-test:list --agent --pr 123 --json
\`\`\`

No flag is required: without \`--pr\` the command uses the Pull Request of the current branch, or the current branch itself.

<details markdown="1">
<summary>Technical explanations</summary>

- External tests are read in order: project config, branch config file of the target branch, then the Pull Request config (\`scripts/actions/.sfdx-hardis.<PR>.yml\`, or a YAML block of its description).
- An \`externalTestUsername\` written in a Pull Request config applies to the external tests of that Pull Request only.
- With \`--json\`, the result holds \`preDeploy\` and \`postDeploy\`: the external test definitions, each with its \`origin\` (project, branch, pull-request), \`pullRequestId\` and \`canRun\` (its tool can start its tests, not only read their results).
- A git provider token is needed to read a Pull Request by number.
</details>
`;

  public static examples = [
    '$ sf hardis:project:external-test:list',
    '$ sf hardis:project:external-test:list --pr 123',
    '$ sf hardis:project:external-test:list --target-branch uat',
    '$ sf hardis:project:external-test:list --agent --pr 123 --json',
  ];

  public static reports: CommandReport[] = [
    {
      file: 'external-tests',
      title: 'External tests',
      description: 'One row per external test: its phase, its test tool, what it tests and where it was declared.',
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
    const { flags } = await this.parse(ExternalTestList);
    const pullRequest = flags['target-branch'] && !flags.pr ? null : await resolveExternalTestPullRequest(flags.pr, true);
    const { preDeploy, postDeploy } = await listExternalTestGatesForCommand(pullRequest, flags['target-branch'] || null);
    const subject = pullRequest ? `#${pullRequest.idStr}` : flags['target-branch'] || '';
    if (preDeploy.length + postDeploy.length === 0) {
      logNoExternalTestGates(this, subject);
    } else {
      uxLog('action', this, c.cyan(t('externalTestGatesListed', { count: preDeploy.length + postDeploy.length, subject })));
      const rows = [...preDeploy, ...postDeploy].map((gate) => ({
        id: gate.id,
        label: gate.label || '',
        when: gate.when || '',
        provider: gate.provider,
        mode: gate.when === 'post-deploy' ? 'trigger' : gate.mode || 'check',
        tests: gate.scope === 'suites' ? (gate.suites || []).join(', ') : (gate.tickets || []).join(', ') || t('externalTestTicketsOfDeployment'),
        origin: gate.pullRequestId ? `${gate.origin} #${gate.pullRequestId}` : gate.origin || '',
      }));
      await uxLogTableWithReport(this, rows, ['id', 'label', 'when', 'provider', 'mode', 'tests', 'origin'], { fileNamePrefix: 'external-tests', fileTitle: 'External tests' });
    }
    return {
      status: 0,
      pullRequest: pullRequest ? { id: pullRequest.idNumber, sourceBranch: pullRequest.sourceBranch, targetBranch: pullRequest.targetBranch } : null,
      providers: await listDeclaredExternalTestProviders(),
      preDeploy,
      postDeploy,
    } as unknown as AnyJson;
  }
}
