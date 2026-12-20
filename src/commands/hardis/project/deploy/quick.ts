/* jscpd:ignore-start */
import { SfError, type Connection, type Org } from '@salesforce/core';
import { Duration } from '@salesforce/kit';
import { MetadataApiDeploy } from '@salesforce/source-deploy-retrieve';
import { generateApexCoverageOutputFile } from '../../../../common/utils/deployUtils.js';
import { analyzeDeployErrorLogs } from "../../../../common/utils/deployTips.js";
import { readSfDeployCache } from '../../../../common/utils/deployCancelUtils.js';
import { quickValidationError } from '../../../../common/utils/asyncSmartDeploy.js';
import { t } from '../../../../common/utils/i18n.js';
import { AsyncCommand, commandSignal } from '../../../../common/utils/asyncCommand.js';
import { AsyncJob } from '../../../../common/utils/asyncJob.js';
import { readDeployStatus } from '../../../../common/utils/asyncDeployPoll.js';
import { Flags } from '@salesforce/sf-plugins-core';
import { AnyJson } from "@salesforce/ts-types";
import { emitWrappedDeployRunEvent } from "../../../../common/utils/pluginEventUtils.js";
import { handlePostDeploymentNotifications } from '../../../../common/utils/gitUtils.js';
import { setConnectionVariables } from '../../../../common/utils/orgUtils.js';
import { withDeployHookTarget } from '../../../../common/utils/deployHookTarget.js';
import { executePrePostCommands } from '../../../../common/utils/prePostCommandUtils.js';

export default class ProjectDeployStart extends AsyncCommand {
  public static description = `Deploy a successful validation on the verified target org using **--job-id** or **--use-most-recent**.

With **--async**, keep the deployment ID. Run **sf hardis:project:deploy:quick --resume --job-id DEPLOYMENT_ID --target-org USERNAME** in the same project and CI context to check once and finish hooks and notifications. Repeat until done.
If polling stops, resume the saved deployment. Never resubmit the validation to recover a job. Quick does not update the CLI cache.

[![Assisted solving of Salesforce deployments errors](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/article-deployment-errors.jpg)](https://nicolas.vuillamy.fr/assisted-solving-of-salesforce-deployments-errors-47f3666a9ed0)

[See documentation of Salesforce command](https://developer.salesforce.com/docs/atlas.en-us.sfdx_cli_reference.meta/sfdx_cli_reference/cli_reference_project_commands_unified.htm#cli_reference_project_deploy_quick_unified)

### Deployment pre or post commands

You can define command lines to run before or after a deployment, with parameters:

- **id**: Unique Id for the command
- **label**: Human readable label for the command
- **allowFailure**: If defined to "true", a failure of this action does not make the deployment job fail
- **context**: Defines the context where the command will be run. Can be **all** (default), **check-deployment-only** or **process-deployment-only**
- **runOnlyOnceByOrg**: If set to true (default), the action runs only once per target org - subsequent deployments skip it. State is tracked in the "Deployment Actions" PR comment.

Post-deployment actions are never run when the metadata deployment failed: they are reported as \`not run\` and are proposed again during the next successful deployment.

After every action runs, its result (✅ success, ❌ failed, 👋 manual) is recorded in a dedicated **"Deployment Actions"** PR comment - ordered by org (integration → uat → preprod → prod) - regardless of \`runOnlyOnceByOrg\`.

When several Pull Requests of the same deployment carry an identical action (same type, phase, user and parameters), it runs once and the other Pull Requests record it as done: see [Identical actions run once](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#identical-actions-run-once).

If the commands are not the same depending on the target org, you can define them into **config/branches/.sfdx-hardis-BRANCHNAME.yml** instead of root **config/.sfdx-hardis.yml**

You can also keep a single definition and restrict it with \`includeTargetBranches\` or \`excludeTargetBranches\` (use \`dev-sandboxes\` for developer sandboxes).

Example:

\`\`\`yaml
commandsPreDeploy:
  - id: 32e7e3d7-eeeb-4162-ae9e-a4013e8439e1
    label: Remove KnowledgeUser right to the user who has it
    command: sf data update record --sobject User --where "UserPermissionsKnowledgeUser='true'" --values "UserPermissionsKnowledgeUser='false'" --json
  - id: bf114a50-8f40-4ac2-bf2b-910139292f76
    label: Assign Knowledge user to the deployment user
    command: sf data update record --sobject User --where "Username='deploy.github@myclient.com'" --values "UserPermissionsKnowledgeUser='true'" --json

commandsPostDeploy:
  - id: ddd0d387-0b84-4ce5-8b0a-a9a370d2ece3
    label: Remove KnowledgeUser right to the user who has it
    command: sf data update record --sobject User --where "UserPermissionsKnowledgeUser='true'" --values "UserPermissionsKnowledgeUser='false'" --json
  - id: 25891b5b-6053-4f91-9416-037e3e3f6e46
    label: Assign Knowledge user to desired username
    command: sf data update record --sobject User --where "Username='admin-yser@myclient.com'" --values "UserPermissionsKnowledgeUser='true'" --json
  - id: a807b752-71dd-4345-a115-413ccd3dbbcc
    label: And to run only if deployment is success
    command: sf sfdmu:run ...
    context: process-deployment-only
    runOnlyOnceByOrg: true
\`\`\`

### Plugin events

When polling or resume confirms a terminal deployment result, the installed sf plugins that listen to \`sfdx-hardis:deployment-done\` receive it, with the path of the Apex code coverage file. [More info](https://sfdx-hardis.cloudity.com/sfdx-hardis-plugins/#react-to-sfdx-hardis-events)

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:deploy:quick --agent --use-most-recent
\`\`\`

In agent mode, all interactive prompts are skipped and default values are used.

`;

  public static aliases = [
    "hardis:deploy:quick"
  ]

  public static flags: any = {
    "api-version": Flags.orgApiVersion({
      char: "a",
      description: "api-version",
    }),
    async: Flags.boolean({
      description: "async",
      exclusive: ["wait", "resume"],
    }),
    "target-org": Flags.requiredOrg(),
    "job-id": Flags.string({
      atLeastOne: ["job-id", "use-most-recent", "resume"],
      char: "i",
      description: "job-id",
    }),
    "use-most-recent": Flags.boolean({
      atLeastOne: ["job-id", "use-most-recent", "resume"],
      exclusive: ["resume", "job-id"],
      char: "r",
      description: "use-most-recent",
    }),
    resume: Flags.boolean({ description: t('asyncDeployResume'), exclusive: ['async', 'wait', 'use-most-recent'] }),
    wait: Flags.integer({
      char: "w",
      default: 33,
      min: 1,
      description: "wait",
      exclusive: ["async"],
    }),
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    debug: Flags.boolean({
      default: false,
      description: "debug",
    }),
    websocket: Flags.string({
      description: 'Websocket host:port for VsCode SFDX Hardis UI integration',
    }),
    skipauth: Flags.boolean({
      description: 'Skip authentication check when a default username is required',
    }),
  };

  public static requiresProject = true;

  protected jobsRoot?: string;
  protected services = {
    readSfDeployCache, setConnectionVariables, executePrePostCommands, generateApexCoverageOutputFile,
    analyzeDeployErrorLogs, emitWrappedDeployRunEvent, handlePostDeploymentNotifications,
    poll: (connection: Connection, id: string, rest: boolean, wait: number) =>
      new MetadataApiDeploy({ id, usernameOrConnection: connection, apiOptions: { rest } }).pollStatus({
        frequency: Duration.seconds(1), timeout: Duration.minutes(wait),
      }),
  };

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(ProjectDeployStart);
    const org: Org = flags['target-org'];
    const username = org.getUsername();
    const orgId = org.getOrgId();
    if (!username || !/^00D[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(orgId)) refuse();
    const connection = org.getConnection(flags['api-version']);
    const verify = async () => {
      const identity = await connection.identity().catch(refuse);
      if (connection.getUsername() !== username || identity.username !== username ||
        identity.organization_id?.slice(0, 15) !== orgId.slice(0, 15)) refuse();
    };
    const job = new AsyncJob<{ validation: string; rest: boolean }>(orgId.slice(0, 15),
      JSON.stringify(['deploy', 'quick', username]), value => jobId.test(value), this.jobsRoot);
    const report = (id: string) => `sf project deploy report --job-id ${id} --target-org ${username}`;
    const resume = (id: string) => `sf hardis:project:deploy:quick --resume --job-id ${id} --target-org ${username}`;
    let requested = flags['job-id'];
    if (flags.resume) {
      if (flags.async || flags['use-most-recent']) refuse();
    } else {
      const options = { validation: '', rest: this.configAggregator.getInfo('org-metadata-rest-deploy')?.value === 'true' };
      let uncertain: SfError | undefined;
      const accepted = await job.start(options, async () => {
        const id = selectValidation(flags, this.services.readSfDeployCache(), username);
        await verify();
        const check = await connection.metadata.checkDeployStatus(id, true).catch(refuse);
        if (!check || typeof check.id !== 'string' || !jobId.test(check.id) || !check.id.startsWith(id) || check.checkOnly !== true) refuse();
        const reason = quickValidationError(check);
        if (reason) throw new SfError(t(reason));
        options.validation = check.id;
        commandSignal.getStore()?.throwIfAborted();
        await this.services.setConnectionVariables(connection, true);
        await withDeployHookTarget({ username, connection: () => connection },
          () => this.services.executePrePostCommands('commandsPreDeploy', { success: true, checkOnly: false }));
        await verify();
      }, async () => {
        const { validation, rest } = options;
        try {
          const deployed = await connection.metadata.deployRecentValidation({ id: validation, rest });
          if (typeof deployed === 'string' && jobId.test(deployed) && deployed.slice(0, 15) !== validation.slice(0, 15)) return deployed;
        } catch (cause) {
          uncertain = submissionUnknown(validation, username, cause);
        }
        uncertain ??= submissionUnknown(validation, username);
        throw uncertain;
      }).catch(error => {
        // AsyncJob has sealed the uncertain generation. Preserve Quick's JSON diagnostics.
        throw uncertain ?? error;
      });
      requested = accepted.id;
      this.log(report(requested));
      this.log(resume(requested));
      if (flags.async) return { outputstring: { id: requested, done: false } };
    }

    let output: AnyJson;
    const outcome = await job.resume(requested, async (id, { validation, rest }) => {
      if (!jobId.test(validation) || validation.slice(0, 15) === id.slice(0, 15) || typeof rest !== 'boolean') refuse();
      await verify();
      const unknown = (cause?: unknown) => SfError.create({
        name: 'QuickDeployStatusUnknown', message: t('asyncQuickPollUnknown', { report: report(id) }) + '\n' + resume(id),
        data: { id, username, validation }, exitCode: 1, cause,
      });
      let response;
      try {
        response = flags.resume ? await readDeployStatus({ getConnection: () => connection }, id, performance.now() + 120000, 0, false)
          : (await this.services.poll(connection, id, rest, flags.wait)).response;
      } catch (cause) {
        throw unknown(cause);
      }
      if (!response || response.id !== id || response.checkOnly !== false || typeof response.success !== 'boolean' ||
        !(flags.resume && response.done === false || response.done === true &&
          ['Succeeded', 'SucceededPartial', 'Failed', 'Canceled', 'FinalizingFailed'].includes(response.status))) throw unknown();
      output = response as unknown as AnyJson;
      return response;
    }, async response => {
      await verify();
      if (flags.resume) await this.services.setConnectionVariables(connection, true);
      this.log(response.status);
      const success = response.success === true && response.status === 'Succeeded';
      process.exitCode = success ? 0 : response.status === 'SucceededPartial' ? 68 : 1;
      await this.services.generateApexCoverageOutputFile();
      if (!success) {
        const { errLog } = await this.services.analyzeDeployErrorLogs(JSON.stringify(response), true, { check: false, label: "metadata-deployment" });
        this.log(errLog);
      }
      await this.services.emitWrappedDeployRunEvent(this, { checkOnly: false, targetUsername: username });
      await withDeployHookTarget({ username, connection: () => connection },
        () => this.services.executePrePostCommands('commandsPostDeploy', { success, checkOnly: false }));
      if (success) await this.services.handlePostDeploymentNotifications(org, username, false, false, flags.debug);
    });
    if (!outcome.done) this.log(resume(outcome.id));
    return { outputstring: output! };
  }
}

/* jscpd:ignore-end */

const jobId = /^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;

function refuse(cause?: unknown): never {
  throw SfError.create({ message: t('asyncQuickUnverified'), cause });
}

// Match the CLI's global three-day cache. Never silently fall back to an older validation.
function latest(cache: Record<string, any>) {
  const now = Date.now();
  let newest = -Infinity;
  let selected: string | undefined;
  for (const [id, entry] of Object.entries(cache)) {
    const time = Date.parse(entry?.timestamp);
    if (!Number.isFinite(time) || time > now) refuse();
    if (now - time > 3 * 86400000 || time < newest) continue;
    selected = time === newest ? undefined : id;
    newest = time;
  }
  return selected;
}

function selectValidation(flags: Record<string, any>, cache: Record<string, any>, username: string): string {
  const recent = flags['use-most-recent'];
  if (!!recent === !!flags['job-id']) refuse();
  const id = recent ? latest(cache) : flags['job-id'];
  if (typeof id !== 'string' || !jobId.test(id)) refuse();
  let matched = false;
  for (const [key, entry] of Object.entries(cache)) {
    if (key.slice(0, 15) !== id.slice(0, 15)) continue;
    if (matched) refuse();
    matched = true;
    if (!jobId.test(key) || entry?.['target-org'] !== username || entry['dry-run'] !== true ||
      (id.length === 18 && key.length === 18 && key !== id)) refuse();
  }

  return id;
}

function submissionUnknown(validation: string, username: string, cause?: unknown) {
  return SfError.create({
    name: 'QuickDeploySubmissionUnknown', message: t('asyncQuickSubmissionUnknown', { validation, username }) + ' ' + t('asyncJobUnknown'),
    data: { validation, username }, exitCode: 1, cause,
  });
}
