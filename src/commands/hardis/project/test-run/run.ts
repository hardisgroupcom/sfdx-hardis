import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { AnyJson } from '@salesforce/ts-types';
import { Messages, SfError } from '@salesforce/core';
import c from 'chalk';
import { isCI, uxLog } from '../../../../common/utils/index.js';
import { t } from '../../../../common/utils/i18n.js';
import { CONSTANTS } from '../../../../config/index.js';
import { describeTestRunOutcome } from '../../../../common/testRunProvider/testRunFormat.js';
import { promptTestRunGate, resolveTestRunPullRequest, runTestRunOfPullRequest } from '../../../../common/utils/testRunCommandUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class TestRunRun extends SfCommand<any> {
  public static title = 'Run a test run gate';

  public static description = `
## Command Behavior

**Runs the tests of one test run gate of a Pull Request now, in its test tool.**

- A pre-deployment gate runs its tests on the org of the source branch of the Pull Request and waits for their results, even when its \`mode\` is \`check\`: use it when its latest results are red or missing.
- A post-deployment gate starts its tests on the org of the target branch and does not wait for them.
- Without \`--gate\`, the command asks which gate to run.
- Only providers that can start tests can run (TestZeus, generic command). Xray and Azure DevOps Test Plans only store results.

See [Test run gates](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-test-runs/).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:test-run:run --agent --pr 123 --gate e2e-tickets --json
\`\`\`

Required in agent mode: \`--gate\`. Without \`--pr\`, the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- The gate is found among the pre-deployment gates, then the post-deployment gates, of the project, of the target branch and of the Pull Request.
- No credential of an org is sent to a test tool: the gate only names the environment of the tool, which holds its own.
- A pre-deployment gate waits at most \`timeoutMinutes\` (default 60).
- With \`--json\`, \`result\` holds the result of the gate: \`status\`, \`tests\`, and \`runs\` with their links in the test tool.
</details>
`;

  public static examples = [
    '$ sf hardis:project:test-run:run',
    '$ sf hardis:project:test-run:run --pr 123 --gate e2e-tickets',
    '$ sf hardis:project:test-run:run --agent --pr 123 --gate e2e-tickets --json',
  ];

  public static flags: any = {
    pr: Flags.string({
      description: 'Number of the Pull Request',
    }),
    gate: Flags.string({
      description: 'Id of the gate to run',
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
    const { flags } = await this.parse(TestRunRun);
    const headless = flags.agent === true || isCI;
    const pullRequest = await resolveTestRunPullRequest(flags.pr, headless);
    if (!pullRequest) {
      throw new SfError(t('testRunNoPullRequest'));
    }
    let gateId: string | undefined = flags.gate;
    if (!gateId) {
      if (headless) {
        throw new SfError(t('missingRequiredFlag', { flag: 'gate' }));
      }
      gateId = await promptTestRunGate(pullRequest);
    }
    uxLog('action', this, c.cyan(t('testRunRunningGate', { id: gateId, pr: pullRequest.idStr })));
    const result = await runTestRunOfPullRequest(pullRequest, gateId);
    const summary = `${result.label} (${result.environment}): ${describeTestRunOutcome(result)}`;
    if (result.status === 'passed' || result.status === 'triggered') {
      uxLog('success', this, c.green(summary));
    } else {
      uxLog('warning', this, c.yellow(summary));
    }
    for (const run of result.runs.filter((candidate) => candidate.url)) {
      uxLog('log', this, c.grey(`- ${run.label || run.id}: ${run.url}`));
    }
    return { status: 0, pullRequest: { id: pullRequest.idNumber }, result } as unknown as AnyJson;
  }
}
