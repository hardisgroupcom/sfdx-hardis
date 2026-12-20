/* jscpd:ignore-start */
import { t } from '../../../../common/utils/i18n.js';
import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import { CONSTANTS } from '../../../../config/index.js';
import { cancelRunningDeploymentSimulation } from '../../../../common/utils/deployCancelUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class DeployCancel extends SfCommand<any> {
  public static title = 'Cancel deployment simulation of a cancelled CI job';

  public static description = `
## Command Behavior

**Requests cancellation of the deployment simulation started by the current CI job, when this CI job is cancelled.**

When a CI job running [hardis:project:deploy:smart](${CONSTANTS.DOC_URL_ROOT}/hardis/project/deploy/smart/) with \`--check\` is cancelled (for example when a new commit is pushed on the Merge Request), killing the job does not stop the deployment simulation in the org. Salesforce keeps it running, and the next simulations on the same org wait for it.

Call this command from the cancellation hook of your CI job, after the job has been cancelled:

- GitLab: \`after_script\`, when the job did not succeed and its job id file exists
- GitHub Actions: a step with \`if: cancelled()\`
- Azure Pipelines: a step with \`condition: canceled()\`
- Jenkins: \`post { unsuccessful }\` of the stage that runs the simulation

Bitbucket Pipelines runs no script when a step is stopped or times out, so a stopped simulation cannot be cancelled there.

The default sfdx-hardis CI/CD templates already do it.

Key behaviors:

- **Job ownership** is checked against the current CI job. If several records match, supply \`--org-id\` and \`--job-id\` to select the exact simulation. Outside a recognized CI job both flags are required.
- **After requesting cancellation:** resume the original Hardis job to observe its final status and release its reservation. Cancellation alone does not complete the job.
- **Simulations only:** a real deployment is never cancelled.
- **Never fails:** if there is nothing to cancel, or if the deployment is already completed, it logs the reason and exits with code 0, so it cannot make a CI job fail.

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:deploy:cancel --agent
\`\`\`

This command has no interactive prompt: \`--agent\` changes nothing, it is accepted for consistency with other commands.

<details markdown="1">
<summary>Technical explanations</summary>

- The submitter records the accepted simulation id under \`.cache/sfdx-hardis/running-deployment-simulation-<orgId15>-<jobId>.json\`. Both this record and the Salesforce CLI deploy cache entry must be less than three days old, matching the CLI cache lifetime.
- The hook requires exactly one record matching the CI owner and any supplied IDs. Outside CI, both IDs are required and the record must have no CI owner.
- The CLI cache must match the job ID, username and dry-run flag. The authenticated username and org ID must match the recorded target. A live Salesforce report must confirm that the same job is still running and check-only. The hook rechecks the record and cache before cancellation.
- **Cancellation:** by default runs \`sf project deploy cancel --job-id <id> --target-org <username> --async\`. On GitLab Docker executor, run \`sf hardis:auth:login\` first.
- **GitLab private receipts:** On a dedicated trusted POSIX runner set \`HARDIS_GITLAB_SIMULATION_DIR\` to an absolute directory outside the checkout. Provision it on the runner with mode 0700, hard links and the same owner in both steps. See the GitLab template for a persistent bind mount example. Protect storage and CI variables from untrusted jobs. Windows cannot use receipts.
- Submission requires a fresh matching CLI cache entry and verifies the user through the submitting connection. If identity or directory checks fail, the marker only supports normal cached cancellation. The cache watcher alone cannot issue receipts.
- Once issued, the receipt is mandatory. Only a missing cache file permits recovery. The hook checks the live identity and deployment creator, reports and cancels through the same connection and claims the receipt once even if the response is lost.
- **GitLab timeout:** GitLab runs no \`after_script\` once a job reaches its timeout. The default template sets \`RUNNER_SCRIPT_TIMEOUT\` 5 minutes below the job timeout, so the hook still runs. Raise both together.
- **Result:** returns \`status\` (\`cancel-requested\`, \`canceled\`, \`nothing-to-cancel\`, \`already-completed\`, \`skipped-not-simulation\` or \`failed\`), \`jobId\` and \`targetUsername\`.
- Acknowledged requests return \`cancel-requested\` unless a follow-up report confirms completion. A confirmed \`Canceled\` result returns \`canceled\`. Other terminal outcomes return \`already-completed\` with the Salesforce status in \`message\`.
</details>
`;

  public static examples = ['$ sf hardis:project:deploy:cancel', '$ sf hardis:project:deploy:cancel --agent'];

  public static flags: any = {
    'org-id': Flags.string({ description: t('asyncCancelOrgId') }),
    'job-id': Flags.string({ description: t('asyncCancelJobId') }),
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
  };

  public static requiresProject = false;
  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(DeployCancel);
    const result = await cancelRunningDeploymentSimulation(this, {
      debug: flags.debug === true, orgId: flags['org-id'], jobId: flags['job-id'],
    });
    return result as unknown as AnyJson;
  }
}
