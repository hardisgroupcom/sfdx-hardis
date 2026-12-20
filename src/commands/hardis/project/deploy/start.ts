import { reserveOrg, type Reservation } from '../../../../common/utils/deployJob.js';
/* jscpd:ignore-start */
import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { AnyJson } from "@salesforce/ts-types";
import { wrapSfdxCoreCommand } from "../../../../common/utils/wrapUtils.js";
import { emitDeploymentStartEvent, emitWrappedDeployRunEvent } from "../../../../common/utils/pluginEventUtils.js";
import { checkDeploymentOrgCoverage, extractOrgCoverageFromLog } from '../../../../common/utils/deployUtils.js';
import { GitProvider } from '../../../../common/gitProvider/index.js';
import { buildCheckDeployCommitSummary, handlePostDeploymentNotifications } from '../../../../common/utils/gitUtils.js';
import { setConnectionVariables } from '../../../../common/utils/orgUtils.js';
import { executePrePostCommands } from '../../../../common/utils/prePostCommandUtils.js';

export default class ProjectDeployStart extends SfCommand<any> {
  public static description = `sfdx-hardis wrapper for **sf project deploy start** that displays tips to solve deployment errors.

Note: Use **--json** argument to have better results

[![Assisted solving of Salesforce deployments errors](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/article-deployment-errors.jpg)](https://nicolas.vuillamy.fr/assisted-solving-of-salesforce-deployments-errors-47f3666a9ed0)

[See documentation of Salesforce command](https://developer.salesforce.com/docs/atlas.en-us.sfdx_cli_reference.meta/sfdx_cli_reference/cli_reference_project_commands_unified.htm#cli_reference_project_deploy_start_unified)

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

Before anything reads the local sources, the installed sf plugins that listen to \`sfdx-hardis:validation-start\` (validation) or \`sfdx-hardis:deployment-start\` (deployment) are called, so they can prepare the sources (for example recompose decomposed metadata).

As soon as Salesforce returns the result of the deployment, the installed sf plugins that listen to \`sfdx-hardis:deployment-done\` (\`sfdx-hardis:validation-done\` with \`--dry-run\`) receive it, with the path of the Apex code coverage file, before the code coverage check. [More info](https://sfdx-hardis.cloudity.com/sfdx-hardis-plugins/#react-to-sfdx-hardis-events)

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:deploy:start --agent
\`\`\`

In agent mode, all interactive prompts are skipped and default values are used.

`;

  public static aliases = [
    "hardis:deploy:start"
  ]

  public static flags: any = {
    "api-version": Flags.integer({
      char: "a",
      description: "api-version",
    }),
    async: Flags.boolean({
      description: "async",
      exclusive: ["wait"],
    }),
    "dry-run": Flags.boolean({
      description: "dry-run",
      default: false,
    }),
    "ignore-conflicts": Flags.boolean({
      char: "c",
      description: "ignore-conflicts",
      default: false,
    }),
    "ignore-errors": Flags.boolean({
      char: "r",
      description: "ignore-errors",
      default: false,
    }),
    "ignore-warnings": Flags.boolean({
      char: "g",
      description: "ignore-warnings",
      default: false,
    }),
    manifest: Flags.string({
      char: "x",
      description: "manifest",
    }),
    metadata: Flags.string({
      char: "m",
      description: "metadata",
      multiple: true,
    }),
    "metadata-dir": Flags.string({
      description: "metadata-dir",
    }),
    "single-package": Flags.boolean({
      dependsOn: ["metadata-dir"],
      description: "single-package",
    }),
    "source-dir": Flags.string({
      char: "d",
      description: "source-dir",
      multiple: true,
    }),
    "target-org": Flags.requiredOrg(),
    tests: Flags.string({
      description: "tests",
    }),
    "test-level": Flags.string({
      description: "test-level",
    }),
    wait: Flags.integer({
      char: "w",
      default: 33,
      min: 1,
      description: "wait",
      exclusive: ["async"],
    }),
    "purge-on-delete": Flags.boolean({
      description: "purge-on-delete",
    }),
    "pre-destructive-changes": Flags.string({
      dependsOn: ["manifest"],
      description: "pre-destructive-changes",
    }),
    "post-destructive-changes": Flags.string({
      dependsOn: ["manifest"],
      description: "post-destructive-changes",
    }),
    "coverage-formatters": Flags.string({
      description: "coverage-formatters",
    }),
    junit: Flags.boolean({
      description: "junit",
    }),
    "results-dir": Flags.string({
      description: "results-dir",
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

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(ProjectDeployStart);
    const reservation = await reserveOrg(flags['target-org']);
    try {
      return await this.deploy(flags, reservation);
    } finally {
      reservation.release();
    }
  }

  private async deploy(flags: any, reservation: Reservation): Promise<AnyJson> {
    const checkOnly = flags['dry-run'] === true;
    process.env.SF_TARGET_ORG = flags['target-org'].getUsername();
    await setConnectionVariables(flags['target-org']?.getConnection(), true);
    // The plugins can prepare the local sources (ex: recompose decomposed metadata) before anything reads them
    await emitDeploymentStartEvent(this, { checkOnly: checkOnly, targetUsername: flags['target-org']?.getUsername() || null });
    // Compute data for PR comments & flow diffs
    if (checkOnly) {
      await buildCheckDeployCommitSummary()
    }
    // Run pre deployment commands if defined
    await executePrePostCommands('commandsPreDeploy', { success: true, checkOnly: checkOnly });
    const result = await wrapSfdxCoreCommand("sf project deploy start", this.argv, this, flags.debug, { flags, reservation });
    if (flags.async) return result;
    // The plugins get the result as soon as Salesforce answered, before the coverage check that can throw an error
    await emitWrappedDeployRunEvent(this, { checkOnly: checkOnly, targetUsername: flags['target-org']?.getUsername() || null });
    // Check org coverage if requested
    if (flags['coverage-formatters'] && result.stdout) {
      const orgCoveragePercent = await extractOrgCoverageFromLog(result.stdout + result.stderr || '');
      if (orgCoveragePercent) {
        try {
          await checkDeploymentOrgCoverage(Number(orgCoveragePercent), { check: checkOnly });
        } catch (errCoverage) {
          await GitProvider.managePostPullRequestComment(checkOnly);
          throw errCoverage;
        }
      }
    }
    // Run post deployment commands if defined
    await executePrePostCommands('commandsPostDeploy', { success: process.exitCode === 0, checkOnly: checkOnly });
    // Post comment if deployment check success
    await GitProvider.managePostPullRequestComment(checkOnly);
    // Post success deployment notifications
    if (process.exitCode === 0 && !checkOnly) {
      await handlePostDeploymentNotifications(flags["target-org"], flags["target-org"].getUsername(), false, false, flags["debug"]);
    }
    return result;
  }
}
/* jscpd:ignore-end */
