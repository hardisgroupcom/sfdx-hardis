/* jscpd:ignore-start */
/*
To test locally, you can call the command like that:

Gitlab: CI=true CI_SFDX_HARDIS_GITLAB_TOKEN=XXX CI_PROJECT_ID=YYY CI_JOB_TOKEN=xxx NODE_OPTIONS=--inspect-brk sf hardis:project:deploy:smart --target-org nicolas.vuillamy@cloudity.com.demointeg

Azure: CI=true SYSTEM_ACCESSTOKEN=XXX SYSTEM_COLLECTIONURI=https://dev.azure.com/MyAzureCollection/ BUILD_REPOSITORY_ID=XXX CI_JOB_TOKEN=xxx NODE_OPTIONS=--inspect-brk sf hardis:project:deploy:smart --target-org nicolas.vuillamy@cloudity.com.muuuurf

- Before, you need to make a sf alias set myBranch=myUsername
- You can find CI_PROJECT_ID with https://gitlab.com/api/v4/projects?search=YOUR-REPO-NAME

*/

import { AsyncCommand } from '../../../../common/utils/asyncCommand.js';
import { Flags, requiredOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, Org, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import fs from '../../../../common/utils/fsUtils.js';
import * as path from 'path';
import { MetadataUtils } from '../../../../common/metadata-utils/index.js';
import {
  createTempDir,
  getCurrentGitBranch,
  getLatestGitCommit,
  isCI,
  uxLog,
  uxLogTable,
} from '../../../../common/utils/index.js';
import { CONSTANTS, getConfig, getEnvVar } from '../../../../config/index.js';
import { commitContainsDeploymentKeyword } from '../../../../common/utils/deploymentKeywordUtils.js';
import { smartDeploy, finishSmartCheck, stageSmartStep, DeploymentMetrics, removePackageXmlContent, createEmptyPackageXml } from '../../../../common/utils/deployUtils.js';
import { assertSmartFlags, runSmartCheck, SmartPlan } from '../../../../common/utils/asyncSmartDeploy.js';
import { runSmartForeground } from '../../../../common/utils/asyncSmartForeground.js';
import { RUNNING_DEPLOYMENT_SIMULATION_FILE } from '../../../../common/utils/deployCancelUtils.js';
import { isJenkins } from '../../../../common/gitProvider/utils/jenkinsUtils.js';
import { emitDeploymentStartEvent, emitTestSelectionEvent } from '../../../../common/utils/pluginEventUtils.js';
import { extendPackageFileWithDependencies, appendPackageModifications } from '../../../../common/utils/deltaUtils.js';
import { isProductionOrg, promptOrgUsernameDefault, setConnectionVariables } from '../../../../common/utils/orgUtils.js';
import { getApexTestClasses, selectTestClassesFromPullRequests } from '../../../../common/utils/classUtils.js';
import { listMajorOrgs, restoreListViewMine } from '../../../../common/utils/orgConfigUtils.js';
import { GitProvider } from '../../../../common/gitProvider/index.js';
import { buildCheckDeployCommitSummary, callSfdxGitDelta, getGitDeltaScope, handlePostDeploymentNotifications } from '../../../../common/utils/gitUtils.js';
import { parsePackageXmlFile } from '../../../../common/utils/xmlUtils.js';
import { applyPromotionInheritedBehaviors, freezePullRequestScopedConfigs, getPullRequestScopedSfdxHardisConfig, listAllPullRequestsForCurrentScope } from '../../../../common/utils/pullRequestUtils.js';
import { executePrePostCommands, isDeploymentActionsDisabled } from '../../../../common/utils/prePostCommandUtils.js';
import { assertSplitDeploymentJobsAllowed, setActionsPhaseScope } from '../../../../common/utils/deploymentActionsPhaseUtils.js';
import { arePullRequestCommentsDisabled } from '../../../../common/utils/prCommentsConfigUtils.js';
import { assertNoPromotionConflictMarkers, assertPromotionBranchIsNotDeployed } from '../../../../common/utils/promotionCreateUtils.js';
import { FlowDeletionHandler } from '../../../../common/utils/flowDeletionHandler.js';
import { t } from '../../../../common/utils/i18n.js';
import { getTargetOrg, isFlagTyped, resolveTargetUsername } from '../../../../common/utils/targetOrgUtils.js';
import { assertMajorBranchCheckAllowed, enableMajorBranchCheckMode, isMajorBranchCheckMode } from '../../../../common/utils/majorBranchCheckUtils.js';
import { updateDevOrgsAfterMerge } from '../../../../common/utils/devOrgsRegistry.js';
import { NO_METADATA_CHANGES_COMMENT_REASON, resolveMetadataDeploymentSkip } from '../../../../common/utils/metadataChangesUtils.js';
import { handlePostDeploymentReleaseVersion, isReleaseVersioningActive, publishVersionRelease } from '../../../../common/utils/releaseVersionUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class SmartDeploy extends AsyncCommand {
  public static title = 'Smart Deploy sfdx sources to org';

  public static aliases = [
    "hardis:project:deploy:sources:dx"
  ]

  public static description = `Smart deploy of SFDX sources to target org, with many useful options.

## Command Behavior

By default, Hardis waits for each submitted job. Foreground Smart deployments can reserve a local slot for the target org one step at a time. A timeout or Ctrl+C after submission leaves the slot reserved. Salesforce can keep working, and Hardis blocks new tracked deployments to the same org across aliases sharing the same local state.

Run this command on the same org with **--resume --job-id ID** to check the saved job. Repeat while it is pending. For a real foreground deployment or an individually tracked split step, resume reports the outcome only. Reconcile the remaining steps and actions manually.

Use **--async** to submit a deployment or Quick Deploy, or **--check --async** to validate.
Run **--resume --job-id ID** with the latest returned ID to check once. For ordered metadata
packages, a successful step submits the next package and returns its new ID. Keep the same
clean checkout, commit, temporary files, target org, CI context and branch overrides.
Repeat **--agent** or **--major-branch-check** if used. Empty plans finish immediately.
Use synchronous mode for data imports, retries, timed steps, split actions and post actions
that reference pre-action outputs. Real asynchronous deployments also exclude package installation and separate flow deletion steps. Verify uncertain real submissions in Deployment Status.

In case of errors, [tips to fix them](${CONSTANTS.DOC_URL_ROOT}/deployTips/) will be included within the error messages.

> See the [whole sfdx-hardis smart deployment workflow explained in detail](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-smart-deployment/)

### Target org

The deployment goes to one org, chosen in this order:

1. The \`--target-org\` typed on the command line (\`--target-org\`, \`-o\` or the deprecated \`--targetusername\` / \`-u\`).
2. The \`targetUsername\` of the branch config (\`config/branches/.sfdx-hardis.BRANCHNAME.yml\`).
3. The default org of the Salesforce CLI.

Outside CI and agent mode, you are then asked to confirm the org. The deployment actions and the other \`sf\` commands started by the deployment target the same org, through the \`SF_TARGET_ORG\` environment variable of the process: the default org of the project is not changed.

### Quick Deploy

Smart Deploy can reuse a validation ID from a pull request comment. The target org must confirm that the exact ID belongs to a successful, completed check-only validation. A mismatched ID, a deployment instead of a validation, or an unverified, pending or partially successful result stops the command without automatic fallback.

The completion timestamp must include a valid calendar date, time through seconds and an explicit time zone (Z or a numeric offset), for example \`2026-12-18T09:30:00Z\`. The validation must have finished **less than 10 days ago**. Exactly 10 days is too old. Even a few seconds in the future rules out Quick Deploy. Check the runner's clock if the timestamp is ahead.

If the completion time is missing, invalid, expired or in the future, or the validation failed or was canceled, foreground mode falls back to a full deployment with the configured tests before submitting any Quick Deploy. **--async** stops without falling back.

After a refusal, verify the target org and validation ID. To request a full deployment, rerun with \`SFDX_HARDIS_QUICK_DEPLOY=false\` **only after confirming that no deployment was submitted**.

If submission is uncertain, do not rerun. Check Deployment Status in the target org. For a saved Smart job, use **--resume --job-id ID** on the same org with the exact deployment job ID. Never substitute the validation ID. If you cannot identify the job, stop.

- [GitHub Pull Requests comments config](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-integration-github/)
- [Gitlab Merge requests notes config](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-integration-gitlab/)
- [Azure Pull Requests comments config](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-integration-azure/)

### Metadata REST API

Deployments use the Metadata REST API by default, which is faster and accepts larger packages than the SOAP Metadata API used by default by the Salesforce CLI. To deploy with SOAP instead, define property \`useRestDeploy: false\` in \`config/.sfdx-hardis.yml\`, or set env variable \`SFDX_HARDIS_USE_REST_DEPLOY=false\`. When neither is set, a \`SF_ORG_METADATA_REST_DEPLOY\` env variable already defined is kept.

This is the equivalent of \`sf config set org-metadata-rest-deploy=true|false\`, applied only to the deployments started by this command: your sf configuration is left untouched.

### Delta deployments

To activate delta deployments, define property \`useDeltaDeployment: true\` in \`config/.sfdx-hardis.yml\`.

This will activate delta deployments only between minor and major branches (major to major remains full deployment mode)

If you want to force the delta deployment into major orgs (ex: preprod to prod), this is not recommended but you can use env variable ALWAYS_ENABLE_DELTA_DEPLOYMENT=true

### Skip deployments without metadata changes

In a CI job, a Pull Request that changed no metadata deploys no metadata, delta or not. The deployment actions still run, the Pull Request comment says **no metadata to deploy**, and after the merge the release version is still tagged and the notification says that no metadata was deployed.

These changed files count as metadata changes: a file under the \`packageDirectories\` of \`sfdx-project.json\`, anything under \`manifest/\`, the \`.xml\` files directly under \`config/\`, the manifests configured with \`packageXmlToDeploy\`, \`packageXmlToDelete\`, \`packageXmlToDeletePreDeploy\` or \`packageNoOverwritePath\`, \`sfdx-project.json\`, \`.forceignore\`, \`config/.sfdx-hardis.yml\` and the config file of the target branch. A README, a CI file or the deployment actions file of a Pull Request do not.

- The deployment check compares the Pull Request with its target branch, as a delta deployment does. The deployment after the merge compares the merge commit with its first parent: with a rebase or fast-forward merge, only the last commit is seen.
- A merge without metadata does not deploy again what an earlier failed deployment left out: the next merge with metadata deploys it.
- When the changed files can not be listed (no target branch, a shallow clone without the parent commit, a git error), the metadata is deployed as before.
- Local runs, \`--agent\` runs and \`--major-branch-check\` always deploy.

To deploy anyway:

- For one Pull Request: add **FORCE_DEPLOY** to its title or description (or to the latest commit message), or set env variable \`FORCE_DEPLOY=true\` (\`FORCE_DEPLOY_<target branch>=true\` for one target branch)
- For every Pull Request: define \`skipDeploymentWithoutMetadataChanges: false\` in \`config/.sfdx-hardis.yml\` (or in a branch config file), or set env variable \`SKIP_DEPLOYMENT_WITHOUT_METADATA_CHANGES=false\`

### Smart Deployments Tests

Not all metadata updates can break test classes, use Smart Deployment Tests to skip running test classes if ALL the following conditions are met:

- Delta deployment is activated and applicable to the source and target branches
- Delta deployed metadatas are all matching the list of **NOT_IMPACTING_METADATA_TYPES** (see below)
- Target org is not a production org

Activate Smart Deployment tests with:

- env variable \`USE_SMART_DEPLOYMENT_TESTS=true\`
- .sfdx-hardis.yml config property \`useSmartDeploymentTests: true\`

Defaut list for **NOT_IMPACTING_METADATA_TYPES** (can be overridden with comma-separated list on env var NOT_IMPACTING_METADATA_TYPES)

- ActionLinkGroupTemplate
- AiAgentDefinition
- AiAgentDefinitionVersion
- AiAuthoringBundle
- AnalyticSnapshot
- AppMenu
- Audience
- AuraDefinitionBundle
- Bot
- BotVersion
- BrandingSet
- ContentAsset
- CustomApplication
- CustomApplicationComponent
- CustomLabel
- CustomFeedFilter
- CustomHelpMenuSection
- CustomObjectTranslation
- CustomPageWebLink
- CustomSite
- CustomTab
- CustomValueSetTranslation
- Dashboard
- DashboardFolder
- Document
- EmailTemplate
- ExperienceBundle
- FlexiPage
- GlobalValueSetTranslation
- HomePageComponent
- HomePageLayout
- Layout
- Letterhead
- LightningExperienceTheme
- LightningComponentBundle
- LightningMessageChannel
- ListView
- NavigationMenu
- PathAssistant
- QuickAction
- ReportType
- Report
- ReportFolder
- SiteDotCom
- StandardValueSetTranslation
- StaticResource
- Translations
- WebLink

Note: if you want to disable Smart test classes for a PR, add **nosmart** in the text of the latest commit (any case: \`NOSMART\`, \`no_smart\`, \`no-smart\` and \`no smart\` also work).

### Custom Apex Test Classes (optional)

You can force Smart Deploy to run a specific list of Apex Test Classes. This is **not recommended** because best practice is to run all local tests. Enable it only if you have a specific need.

- \`enableDeploymentApexTestClasses\` (boolean, default: false): Activate the custom list.
- \`deploymentApexTestClasses\` (array of strings): The Apex Test Classes to run. Used only when the flag above is true.

Example configuration in \`config/.sfdx-hardis.yml\` (can also be scoped to branches in \`config/branches/.sfdx-hardis-BRANCHNAME.yml\` or in Pull Request description):

\`\`\`yaml
enableDeploymentApexTestClasses: true
deploymentApexTestClasses:
  - MyTestClass1
  - MyTestClass2
\`\`\`

### Dynamic deployment items / Overwrite management

If necessary,you can define the following files:

- \`manifest/package-no-overwrite.xml\`: Every element defined in this file will be deployed only if it is not existing yet in the target org (can be useful with ListView for example, if the client wants to update them directly in production org). The target org content is listed only when an item of the deployment package matches one of its members.
  - Supports \`<members>*</members>\` (all members of a type), exact names, and glob-style patterns such as \`<members>*__dlm</members>\` or \`<members>Prod_*</members>\`.
  - Can be overridden for a branch using .sfdx-hardis.yml property **packageNoOverwritePath** or environment variable PACKAGE_NO_OVERWRITE_PATH (for example, define: \`packageNoOverwritePath: manifest/package-no-overwrite-main.xml\` in config file \`config/.sfdx-hardis.main.yml\`)
- \`manifest/packageXmlOnChange.xml\`: Every element defined in this file will not be deployed if it already has a similar definition in target org (can be useful for SharingRules for example)

When components of the deployment package are protected by \`package-no-overwrite.xml\`, the Pull Request comment has a folded **Protected by package-no-overwrite.xml** section counting the components already in the target org that are not overwritten, and the ones created this once, with a table per metadata type.

See [Overwrite management documentation](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-config-overwrite/)

### Replacement rules

Right before the deployment, \`replacementRules\` change the files of the deployment package for the target org, then the files are put back:

- Set an XML element to the value of the target org (endpoint of a Named Credential, sender of an email alert...), remove an XML element, or find and replace a text in any file.
- A value is the same for every org, one per target branch with a \`default\`, or read from a CI/CD variable (\`secret\`, masked in every log and comment).
- Rules come from \`config/.sfdx-hardis.yml\`, the branch file of the target, and the "sfdx-hardis Replacement Rules" issue of the git provider (no commit needed, read only when opened by a user with write access, never a secret).
- Built-in rules remove the XML elements the deployment API version does not accept (for example Flow \`ends\` below API 68.0): the lowest of the org version, \`sourceApiVersion\` and the package.xml version. They also remove the user permissions of Profiles and Permission Sets the target org does not have, read from the org.
- The Pull Request comment lists the rules applied and their warnings. \`skipReplacementRules: true\` (project or branch config) or \`SFDX_HARDIS_SKIP_REPLACEMENT_RULES=true\` skips them, built-in rules included.

The target branch is \`--target-branch\` when given, else the target of the Pull Request in a check job, else the deployed branch. Quick Deploy reuses the validated package, which got the same changes.

See [Replacement rules documentation](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-config-replacement-rules/) and [hardis:project:replacement:list](${CONSTANTS.DOC_URL_ROOT}/hardis/project/replacement/list/)

### Pull Request comments

The validation and deployment Pull Request comments all read the same way:

- A **verdict** naming the target org: *Ready to merge into integration*, *Cannot merge into integration: 2 deployment errors*, *Deployed to integration, but an action failed after the deployment*... A green validation also says how to merge: **Squash and merge** for a User Story branch, a **merge commit** (never squash) for a major, promotion or retrofit branch.
- A short table of **checks**: Metadata (what changed, and for a deployment how: Full or Delta deployment, Full or Delta Quick Deploy), Apex tests (coverage, failures, or why none ran), Deployment actions (counts per status), and in a validation whether Quick Deploy can reuse it.
- What **needs you**: deployment errors with their tips, failed actions with the end of their output, and the manual actions to perform, as checkboxes.
- The **details**, folded: every deployment action of the job, the components per metadata type, the protected components, the Apex test classes, the tickets and the carried Pull Requests.

![Validation Pull Request comment: verdict, checks and the manual action to do before the deployment](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-pr-comment-validation.png)

When a post-deployment action fails, the deployment comment says the metadata is in the org, and shows the end of the output of the failed action:

![Deployment Pull Request comment: deployed, but a post-deployment action failed](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-pr-comment-deployment-failed-action.png)

Each changed Flow gets a comment of its own, with the changed properties first, then its diagram:

![Visual git diff comment of a Flow](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-pr-comment-flow-diff.png)

Each comment stays under 50,000 characters (30,000 on Bitbucket). Above that, long outputs and lists are shortened, then the biggest folded sections are left out, and the comment says so. A Flow whose only change is its status (activated or deactivated) gets no visual diff comment.

### Deployment components report

The Metadata line of the checks counts the components the deployment creates, updates, deletes or fails to deploy, and a folded table splits them per metadata type.

![Validation Pull Request comment with the components per metadata type and the protected metadata](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-deployment-components-pr-comment.png)

The full list is written to \`hardis-report/deployment-components.csv\` and \`hardis-report/xls/deployment-components.xlsx\`, kept as job artifacts: one row per component with its type, name, status (Failed, Created, Updated, Deleted, Not overwritten, Unchanged) and the package-no-overwrite file protecting it. When a deploy result does not list its components (some Quick Deploy results), the counts per type and the report are left out rather than shown incomplete.

### Packages installation

You can define a list of package to install during deployments using property \`installedPackages\`

- If \`INSTALL_PACKAGES_DURING_CHECK_DEPLOY\` is defined as \`true\` (or \`installPackagesDuringCheckDeploy: true\` in \`.sfdx-hardis.yml\`), packages will be installed even if the command is called with \`--check\` mode
- You can automatically update this property by listing all packages installed on an org using command \`sf hardis:org:retrieve:packageconfig\`

Example:

\`\`\`yaml
installedPackages:
  - Id: 0A35r0000009EtECAU
    SubscriberPackageId: 033i0000000LVMYAA4
    SubscriberPackageName: Marketing Cloud
    SubscriberPackageNamespace: et4ae5
    SubscriberPackageVersionId: 04t6S000000l11iQAA
    SubscriberPackageVersionName: Marketing Cloud
    SubscriberPackageVersionNumber: 236.0.0.2
    installOnScratchOrgs: true                  // true or false depending you want to install this package when creating a new scratch org
    installDuringDeployments: true              // set as true to install package during a deployment using sf hardis:project:deploy:smart
    installationkey: xxxxxxxxxxxxxxxxxxxx       // if the package has a password, write it in this property
    - Id: 0A35r0000009F9CCAU
    SubscriberPackageId: 033b0000000Pf2AAAS
    SubscriberPackageName: Declarative Lookup Rollup Summaries Tool
    SubscriberPackageNamespace: dlrs
    SubscriberPackageVersionId: 04t5p000001BmLvAAK
    SubscriberPackageVersionName: Release
    SubscriberPackageVersionNumber: 2.15.0.9
    installOnScratchOrgs: true
    installDuringDeployments: true
\`\`\`

### Deployment pre or post commands

You can define command lines to run before or after a deployment, with parameters:

- **id**: Unique Id for the command
- **label**: Human readable label for the command
- **allowFailure**: If defined to "true", a failure of this action does not make the deployment job fail
- **context**: Defines the context where the command will be run. Can be **all** (default), **check-deployment-only** or **process-deployment-only**
- **runOnlyOnceByOrg**: If set to true (default), the action runs only once per target org - subsequent deployments skip it. State is tracked in the "Deployment Actions" PR comment.

Post-deployment actions are never run when the metadata deployment failed: they are reported as \`not run\` and are proposed again during the next successful deployment.

Deployment actions and selected Apex test classes are scoped to the Pull Request that has just been merged when it comes from a feature branch. A merge from a major branch (ex: integration -> uat) or from a retrofit branch (ex: retrofit/from-main -> integration) keeps those of every Pull Request merged into the source major branch since its last promotion, and a merge into the production branch keeps those of every Pull Request carried by the go-live merge. Pull Requests merged upstream (ex: a hotfix in main) are included as soon as their commits arrive in the window.

If the deployment job of a feature branch fails, its actions are not picked up by the next merged Pull Request: re-run the failed deployment job, or move the actions to a new Pull Request.

With \`enablePromotionBranches: true\`, a merge from a [promotion branch](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-promotion-branches/) (named \`promotion/<source>/<target>/<YYYY-MM-DD>-<HHMM>\`, ex: \`promotion/uat/preprod/2026-09-06-1430\`, assembled by cherry-picking approved User Stories) keeps the deployment actions, Apex test classes and custom behaviors (NO_DELTA, PURGE_FLOW_VERSIONS...) of the Pull Requests declared in its description with \`promotionPullRequests: [482, 487]\`.

After every action runs, its result (✅ success, ❌ failed, 👋 manual) is recorded in a dedicated **"Deployment Actions"** PR comment - ordered by org (integration → uat → preprod → prod) - regardless of \`runOnlyOnceByOrg\`.

When several Pull Requests of the same deployment carry an identical action (same type, phase, user and parameters), it runs once and the other Pull Requests record it as done: see [Identical actions run once](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-work-on-user-story-deployment-actions/#identical-actions-run-once).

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

### Wait for the org after the deployment

The metadata deployment can start work that the org finishes later, like the activation of the decision tables it deployed. Define \`deploymentWaitFor\` (same format as the \`waitFor\` of an action) to wait for SOQL conditions after the metadata deployment and before the post-deployment actions. A condition not met in time fails the job before any post-deployment action runs. Nothing is waited for in a deployment check, after a failed deployment, or when there is no metadata to deploy. [More info](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-work-on-user-story-deployment-actions/#wait-for-the-org-after-the-deployment)

\`\`\`yaml
deploymentWaitFor:
  - soql: "SELECT Id FROM DecisionTable WHERE Status = 'ActivationInProgress'"
    until: no-rows
\`\`\`

### Split the deployment into several jobs

Not recommended and not officially supported: by default a single job runs the pre-deployment actions, the metadata deployment and the post-deployment actions. The flags \`--pre-deploy-actions-only\`, \`--skip-pre-deploy-actions\`, \`--skip-post-deploy-actions\` and \`--post-deploy-actions-only\` run them as three jobs, at the cost of the Validation and Deployment results comments. They fail unless \`enableSplitDeploymentJobs: true\` is set in \`config/.sfdx-hardis.yml\`. See [Split deployment jobs](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-config-danger-zone/#split-deployment-jobs).

### Flow deletion in destructive changes

Deleting a Flow through a metadata deployment is possible, but only if the org is already in the right state before the deployment runs:

- every version has to be named individually (\`MyFlow-1\`, \`MyFlow-2\`, ...), as a bare \`<members>MyFlow</members>\` fails with "insufficient access rights",
- the Flow has to be inactive already. Deactivating it in the same deployment does not help, since Salesforce tries to deactivate the flow that was deleted during a real deploy (\`NoDataFoundException\` / \`UNKNOWN_EXCEPTION\`), so it takes a manual deactivation or an earlier deployment,
- a \`--check\` deployment never commits a deactivation, so a deletion that depends on one can not be validated.

Smart Deploy removes that manual step by taking Flow deletion **out of the deployment**. Any \`Flow\` member found in \`manifest/destructiveChanges.xml\`, \`manifest/preDestructiveChanges.xml\`, the \`packageXmlToDelete\` config or the delta-generated destructive changes is removed from the manifest sent to the org, and deleted through the Tooling API instead. Stripping is identical during validation and during the real deployment, so the constructive package stays quick-deploy eligible.

A \`--check\` simulation changes nothing in the org. A read-only preflight reports, for each Flow: the active version that will be deactivated, the versions that will be deleted, and how many Flow Interviews block the deletion. The check **fails** if Flow Interviews block a deletion and you have not authorized deleting them.

On a real deployment, each Flow goes through:

1. Existence check. A Flow that is already gone is reported as \`FLOW_DELETE_NOOP\`, not an error (same for a Flow with no deletable version, for example one from a managed package). It is left out of the Pull Request comment, and still listed in the console table and the CSV report.
2. Deactivation through the Tooling API (\`FlowDefinition.activeVersionNumber = 0\`), which stops new Flow Interviews from starting.
3. Flow Interview gate. If interviews remain and \`FLOW_DELETE_INTERVIEWS\` is not set, the Flow is reported as \`FLOW_DELETE_BLOCKED\`. The Flow stays deactivated, so retrying the pipeline once those interviews resolve completes the deletion.
4. Flow Interview deletion, only when \`FLOW_DELETE_INTERVIEWS\` authorizes it.
5. Version deletion through the Tooling API, oldest version first, then a check that no version is left.

A Flow that another Flow still references (a subflow element, a Process Builder action) can not be deleted while that Flow exists. When the referencing Flow is deleted in the same run, the blocked Flows are tried again after the others, as long as each pass deletes something.

When deleting Flow Interviews is authorized, step 5 retries: an interview that was still running when the Flow got deactivated can pause mid-sequence and block a version. Both bounds can be tuned, as an env variable or as a \`.sfdx-hardis.yml\` property (the env variable wins). A value that is not an integer, or is below the minimum, is ignored with a warning and the default applies.

| Env variable | \`.sfdx-hardis.yml\` property | Default | Minimum | Purpose |
| :--- | :--- | :-: | :-: | :--- |
| FLOW_DELETE_MAX_ATTEMPTS | flowDeleteMaxAttempts | 3 | 1 | Number of version deletion attempts per Flow. \`1\` disables the retry. Only used when \`FLOW_DELETE_INTERVIEWS\` authorizes deleting interviews: without that authorization a block is final. |
| FLOW_DELETE_RETRY_DELAY_MS | flowDeleteRetryDelayMs | 10000 | 0 | Delay in milliseconds between two attempts, to give a paused interview time to be deleted. |

Any failure that is not an interview block (a referencing Flow that stays in the org, insufficient access, network error mid-run...) is reported as \`FLOW_DELETE_ERROR\`. After a network error the org can be further along than the report shows: every step is re-runnable, so retry and trust the new report.

A Flow that can not be deleted only stops the job **before** the deployment (\`preDestructiveChanges.xml\`). **After** the deployment, the metadata is already in the org, so a Flow left behind, whatever the reason, does not fail the job: it stays deactivated when its deactivation succeeded, the Pull Request comment shows a ⚠️ Flow deletion section, and the deployment notification is sent as a warning that lists it. Running the same deployment again retries it, but a later delta deployment does not include it anymore: solve what blocks it, then run the job again or delete the Flow manually.

Notes:

- A bare member (\`MyFlow\`) deletes all versions of the Flow. A versioned member (\`MyFlow-3\`) deletes that version only, and deactivates the Flow only if that version is the active one. A wildcard (\`*\`) is refused.
- Flows are processed independently: one blocked Flow does not prevent the others from being deleted.
- The deactivation is committed immediately and is not rolled back if a later step fails, so a Flow can be left deactivated but not deleted. Every step is re-runnable, so a pipeline retry converges.
- Flows listed in \`preDestructiveChanges.xml\` are deleted **before** the constructive deployment, the others after it. Both happen outside the deployment transaction: a deployment that fails after a Flow was deleted does not bring that Flow back, where a \`preDestructiveChanges.xml\` handled inside the deployment used to be rolled back.

### Pull Requests Custom Behaviors

If some words are found **in the Pull Request description**, special behaviors will be applied.

Keywords match in any case. NO_DELTA and FORCE_DEPLOY also accept their words joined by \`-\`, a space or nothing (\`no_delta\`, \`No-Delta\`, \`no delta\` and \`nodelta\` all work). PURGE_FLOW_VERSIONS and DESTRUCTIVE_CHANGES_AFTER_DEPLOYMENT start destructive steps, so they keep their underscores (\`purge_flow_versions\` works, \`purge flow versions\` does not). A keyword inside a path or a branch name does not count, nor one inside an HTML comment (\`<!-- -->\`) or a fenced code block: a Pull Request template can list them without applying them, and the job log warns when a keyword is found only there.

| Word | Behavior |
| :--- | :--- |
| NO_DELTA | Even if delta deployments are activated, a deployment in mode **full** will be performed for this Pull Request. Also works in the latest commit message. |
| FORCE_DEPLOY | The metadata is deployed even if the Pull Request changed none (see [Skip deployments without metadata changes](#skip-deployments-without-metadata-changes)). Also works in the Pull Request title and in the latest commit message. |
| PURGE_FLOW_VERSIONS | After deployment, inactive and obsolete Flow Versions will be deleted (equivalent to command sf hardis:org:purge:flow)<br/>**Caution: This will also purge active Flow Interviews !** |
| DESTRUCTIVE_CHANGES_AFTER_DEPLOYMENT | If a file manifest/destructiveChanges.xml is found, it will be executed in a separate step, after the deployment of the main package |
| FLOW_DELETE_INTERVIEWS | Authorizes deleting the Flow Interviews that block the deletion of a Flow listed in destructive changes. The directive must be on its own line (or in a checked Markdown checkbox).<br/>**Caution: deleting Flow Interviews is irreversible and destroys in-flight process state !** |

You can also override some \`.sfdx-hardis.yml\` properties directly in the Pull Request description using YAML blocks. Supported keys: \`deploymentApexTestClasses\`, \`commandsPreDeploy\`, \`commandsPostDeploy\`.

Example (in PR description):

\`\`\`yaml
deploymentApexTestClasses:
  - MyTestClass1
  - MyTestClass2
\`\`\`

> For example, define \`PURGE_FLOW_VERSIONS\` and \`DESTRUCTIVE_CHANGES_AFTER_DEPLOYMENT\` in your Pull Request comments if you want to delete fields that are used in an active flow.

Note: it is also possible to define these behaviors as ENV variables:

- For all deployments (example: \`PURGE_FLOW_VERSIONS=true\`)
- For a specific branch, by appending the target branch name (example: \`PURGE_FLOW_VERSIONS_UAT=true\`)

\`FLOW_DELETE_INTERVIEWS\` can also be set as a \`.sfdx-hardis.yml\` property (\`flowDeleteInterviews: true\`).

### Deployment plan (deprecated)

> **This feature is deactivated by default (enable with \`enableDeprecatedDeploymentPlan\` in project configuration). Use preCommands and postCommands instead.** 

If you need to deploy in multiple steps, you can define a property \`deploymentPlan\` in \`.sfdx-hardis.yml\`.

- If a file \`manifest/package.xml\` is found, it will be placed with order 0 in the deployment plan

- If a file \`manifest/destructiveChanges.xml\` is found, it will be executed as --postdestructivechanges

- If env var \`SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES\` is defined as \`false\` , split of package.xml will be applied

Example:

\`\`\`yaml
deploymentPlan:
  packages:
    - label: Deploy Flow-Workflow
      packageXmlFile: manifest/splits/packageXmlFlowWorkflow.xml
      order: 6
    - label: Deploy SharingRules - Case
      packageXmlFile: manifest/splits/packageXmlSharingRulesCase.xml
      order: 30
      waitAfter: 30
\`\`\`

### Automated fixes post deployments

#### List view with scope Mine

If you defined a property **listViewsToSetToMine** in your .sfdx-hardis.yml, related ListViews will be set to Mine ( see command <${CONSTANTS.DOC_URL_ROOT}/hardis/org/fix/listviewmine/> )

Example:

\`\`\`yaml
listViewsToSetToMine:
  - "Operation__c:MyCurrentOperations"
  - "Operation__c:MyFinalizedOperations"
  - "Opportunity:Default_Opportunity_Pipeline"
  - "Opportunity:MyCurrentSubscriptions"
  - "Opportunity:MySubscriptions"
  - "Account:MyActivePartners"
\`\`\`

Troubleshooting: if you need to fix ListViews with mine from an alpine-linux based docker image, use this workaround in your dockerfile:

\`\`\`dockerfile
# Do not use puppeteer embedded chromium
RUN apk add --update --no-cache chromium
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD="true"
ENV CHROMIUM_PATH="/usr/bin/chromium-browser"
ENV PUPPETEER_EXECUTABLE_PATH="$\\{CHROMIUM_PATH}" // remove \\ before {
\`\`\`

If you need to increase the deployment waiting time (sf project deploy start --wait arg), you can define env variable SFDX_DEPLOY_WAIT_MINUTES (default: 120)

If you need notifications to be sent using the current Pull Request and not the one just merged ([see use case](https://github.com/hardisgroupcom/sfdx-hardis/issues/637#issuecomment-2230798904)), define env variable SFDX_HARDIS_DEPLOY_BEFORE_MERGE=true

If you want to disable the calculation and display of Flow Visual Git Diff in Pull Request comments, define variable **SFDX_DISABLE_FLOW_DIFF=true**

### Major branch deployment check

\`--major-branch-check\` checks that a major branch can still be deployed to its own org, for a job scheduled every night on each major branch: an org can drift from its branch (manual changes, refresh, failed deployment), and the next Pull Request is then the one that pays for it.

\`\`\`sh
sf hardis:project:deploy:smart --check --major-branch-check
\`\`\`

- \`--check\` is implied: nothing is deployed.
- The current branch must be a major branch (a \`config/branches/.sfdx-hardis.BRANCHNAME.yml\` file exists), and the org is the one of its branch config.
- The deployment is always simulated in full: no delta, even with \`useDeltaDeployment\` or \`enableDeltaDeploymentBetweenMajorBranches\`.
- No Pull Request is read: the last merged one is not commented, and its deployment actions are not run. Pre and post deployment actions are skipped, since they already ran when the branch was deployed.

The default CI/CD templates hold this job, ready to be scheduled. With \`enableMajorBranchDeploymentCheck: true\` in \`config/.sfdx-hardis.yml\`, the DevOps Pipeline of the VS Code extension colors each major branch with the result of its last check. [More info](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-major-branch-check/)

### Release versioning

When the branch config of the deployed branch declares \`releaseVersioning: true\`, each successful deployment creates a semver tag on the deployed commit, through the API of the git provider. The highest versioned branch of the chain (usually main) gets plain versions (\`v1.5.0\`), the other versioned branches get release candidates (\`v1.5.0-rc.3\`, or the name set by \`releaseVersioningTagFormat\`, like \`v1.5.0-pi2-it4-uat-rc3\`). The Pull Request comment, the notification and the tickets show the version. On the highest versioned branch, the release notes are generated and published as a GitHub or GitLab Release; a branch whose config sets \`releaseVersioningCreateRelease: true\` publishes one for its release candidates too. A failure there never fails the deployment. [More info](${CONSTANTS.DOC_URL_ROOT}/salesforce-ci-cd-release-versioning/)

### Development orgs list

After a deployment that follows a merge, the Pull Requests merged into the branch are listed again for the [development orgs](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-dev-orgs/) that target it, so their owners know when to run a backpromote. When no development org was ever registered, this costs one call to the git provider and nothing else. An error there never fails the deployment.

### Plugin events

Before the package.xml, the delta and the replacement rules read the local sources, the installed sf plugins that listen to \`sfdx-hardis:validation-start\` (validation) or \`sfdx-hardis:deployment-start\` (deployment) are called, so they can prepare the sources (for example recompose decomposed metadata).

As soon as Salesforce returns the result of each deployment, the installed sf plugins that listen to \`sfdx-hardis:validation-done\` or \`sfdx-hardis:deployment-done\` receive it, with the path of the Apex code coverage file, before the code coverage check. [More info](${CONSTANTS.DOC_URL_ROOT}/sfdx-hardis-plugins/#react-to-sfdx-hardis-events)

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:deploy:smart --agent --check --source-branch feature/my-feature --target-branch integration --target-org deploy@myclient.com.integration
\`\`\`

> **Important**: \`--target-org\` must be the **target deployment org** (e.g. the integration sandbox), not the developer's current working org. The Salesforce CLI must be authenticated to that org before running this command.

In agent mode:

- The interactive org selection prompt is skipped.
- Deployment is forced into **simulation/check mode** - \`--check\` is implicit, but should be passed explicitly to make the intent clear. No changes are applied to the org.
- Use \`--source-branch\` to specify the source git branch (overrides local git branch detection via \`FORCE_SOURCE_BRANCH\`).
- Use \`--target-branch\` to specify the target git branch. This sets \`FORCE_TARGET_BRANCH\` for delta/PR scope and also sets \`CONFIG_BRANCH\` so the target branch config file (\`config/branches/.sfdx-hardis-BRANCHNAME.yml\`) is loaded - providing the correct \`targetUsername\` for that org automatically, unless \`--target-org\` is typed on the command line.
- If a deployment action requires a \`customUsername\` and authentication for that user fails, the action is **skipped** (not failed) so the simulation can continue.

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course runs this command, click by click, on an org of your own, in these labs:

- [Lab 1.6 - Open a Pull Request, pass the deployment check, merge](https://sfdx-hardis-training.cloudity.com/en/level-1-contributor-basics/1-6-pull-request-deployment-check-and-merge/)
- [Lab 2.2 - Fix a deployment error caused by a missing dependency](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-2-fix-a-missing-dependency-deployment-error/)
- [Lab 2.3 - Fix broken records with an Apex deployment action](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-3-fix-broken-records-with-an-apex-deployment-action/)
- [Lab 2.5 - Pass the code quality gate and Apex test coverage](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-5-pass-code-quality-and-apex-test-coverage/)
- [Lab 3.2 - Review and merge a contributor Pull Request](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-2-review-a-contributor-pull-request/)
- [Lab 3.3 - Read the deployment log, and what .forceignore hides from it](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-3-deploy-to-integration-and-read-the-log/)
- [Lab 3.4 - Three Pull Requests in one release: review the merge order](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-4-merge-colliding-pull-requests/)
- [Lab 3.5 - Promote to UAT and write the release notes](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-5-promote-to-uat-and-write-release-notes/)
- [Lab 3.6 - Release to production and read your DORA metrics](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-6-release-to-production-and-read-dora-metrics/)
- [Lab 3.7 - Production is broken: hotfix and retrofit](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-7-hotfix-and-retrofit/)
- [Lab 3.10 - Promote a subset with promotion branches](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-10-promote-a-subset-with-promotion-branches/)
- [Lab 3.11 - Capstone: run a weekly release cycle](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-11-capstone-run-a-weekly-release-cycle/)

<!-- training-links:end -->
`;

  public static examples = [
    '$ sf hardis:project:deploy:smart',
    '$ sf hardis:project:deploy:smart --async',
    '$ sf hardis:project:deploy:smart --resume --job-id 0Af000000000001AAA',
    '$ sf hardis:project:deploy:smart --check',
    '$ sf hardis:project:deploy:smart --check --testlevel RunRepositoryTests',
    "$ sf hardis:project:deploy:smart --check --testlevel RunRepositoryTests --runtests '^(?!FLI|MyPrefix).*'",
    '$ sf hardis:project:deploy:smart --check --testlevel RunRepositoryTestsExceptSeeAllData',
    '$ sf hardis:project:deploy:smart --check --major-branch-check',
    '$ sf hardis:project:deploy:smart',
    '$ FORCE_TARGET_BRANCH=preprod NODE_OPTIONS=--inspect-brk sf hardis:project:deploy:smart --check --websocket localhost:2702 --skipauth --target-org nicolas.vuillamy@myclient.com.preprod',
    '$ SYSTEM_ACCESSTOKEN=xxxxxx SYSTEM_COLLECTIONURI=https://dev.azure.com/xxxxxxx/ SYSTEM_TEAMPROJECT="xxxxxxx" BUILD_REPOSITORY_ID=xxxxx SYSTEM_PULLREQUEST_PULLREQUESTID=1418 FORCE_TARGET_BRANCH=uat NODE_OPTIONS=--inspect-brk sf hardis:project:deploy:smart --check --websocket localhost:2702 --skipauth --target-org my.salesforce@org.com',
    '$ CI_SFDX_HARDIS_BITBUCKET_TOKEN=xxxxxx BITBUCKET_WORKSPACE=sfdxhardis-demo BITBUCKET_REPO_SLUG=test BITBUCKET_BUILD_NUMBER=1 BITBUCKET_BRANCH=uat BITBUCKET_PR_ID=2 FORCE_TARGET_BRANCH=uat NODE_OPTIONS=--inspect-brk sf hardis:project:deploy:smart --check --websocket localhost:2702 --skipauth --target-org my-salesforce-org@client.com',
    '$ GITHUB_TOKEN=xxxx GITHUB_REPOSITORY=my-user/my-repo FORCE_TARGET_BRANCH=uat NODE_OPTIONS=--inspect-brk sf hardis:project:deploy:smart --check --websocket localhost:2702 --skipauth --target-org my-salesforce-org@client.com',
    '$ sf hardis:project:deploy:smart --agent --check',
    '$ sf hardis:project:deploy:smart --agent --check --source-branch feature/my-feature --target-branch integration --target-org deploy@myclient.com.integration',
    '$ sf hardis:project:deploy:smart --pre-deploy-actions-only',
    '$ sf hardis:project:deploy:smart --skip-pre-deploy-actions --skip-post-deploy-actions',
    '$ sf hardis:project:deploy:smart --post-deploy-actions-only',
  ];


  public static flags: any = {
    async: Flags.boolean({ description: t('asyncSmartSubmit'), exclusive: ['resume'] }),
    resume: Flags.boolean({ description: t('asyncSmartResume') }),
    'job-id': Flags.string({ description: t('asyncSmartJobId'), dependsOn: ['resume'] }),
    check: Flags.boolean({
      char: 'c',
      default: false,
      description: messages.getMessage('checkOnly'),
    }),
    testlevel: Flags.string({
      char: 'l',
      options: [
        'NoTestRun',
        'RunSpecifiedTests',
        'RunRepositoryTests',
        'RunRepositoryTestsExceptSeeAllData',
        'RunLocalTests',
        "RunRelevantTests",
        'RunAllTestsInOrg',
      ],
      description: messages.getMessage('testLevelExtended'),
    }),
    runtests: Flags.string({
      char: 'r',
      description: `If testlevel=RunSpecifiedTests, please provide a list of classes.
If testlevel=RunRepositoryTests, can contain a regular expression to keep only class names matching it. If not set, will run all test classes found in the repo.`,
    }),
    packagexml: Flags.string({
      char: 'p',
      description: 'Path to package.xml containing what you want to deploy in target org',
    }),
    delta: Flags.boolean({
      default: false,
      description: 'Applies sfdx-git-delta to package.xml before other deployment processes',
    }),
    'major-branch-check': Flags.boolean({
      default: false,
      description: 'Checks that the current major branch can be deployed to its own org: full simulation (implies --check), without reading any Pull Request nor running deployment actions. Meant for a scheduled job',
    }),
    'pre-deploy-actions-only': Flags.boolean({
      default: false,
      description: 'Runs only the pre-deployment actions, with no metadata deployment and no post-deployment action. For a CI pipeline that splits a deployment into several jobs. Requires enableSplitDeploymentJobs: true (not recommended)',
    }),
    'post-deploy-actions-only': Flags.boolean({
      default: false,
      description: 'Runs only the post-deployment actions, with no metadata deployment and no pre-deployment action. For a CI pipeline that splits a deployment into several jobs. Requires enableSplitDeploymentJobs: true (not recommended)',
    }),
    'skip-pre-deploy-actions': Flags.boolean({
      default: false,
      description: 'Does not run the pre-deployment actions: another job of the pipeline runs them. The actions that change the content of this deployment (remove-packagexml-items) are still run, they can not run anywhere else. Requires enableSplitDeploymentJobs: true (not recommended)',
    }),
    'skip-post-deploy-actions': Flags.boolean({
      default: false,
      description: 'Does not run the post-deployment actions: another job of the pipeline runs them. Requires enableSplitDeploymentJobs: true (not recommended)',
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
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    'source-branch': Flags.string({
      description: 'Source git branch name (agent mode: overrides local git branch detection via FORCE_SOURCE_BRANCH)',
    }),
    'target-branch': Flags.string({
      description: 'Target git branch name (agent mode: sets CONFIG_BRANCH so the target branch config is loaded, providing the correct targetUsername, unless --target-org is typed on the command line)',
    }),
    'target-org': requiredOrgFlagWithDeprecations,
  };

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;

  protected checkOnly = false;
  protected configInfo: any = {};
  protected testLevel;
  protected testClasses;
  protected smartDeployOptions: {
    targetUsername: string;
    conn: any; // Connection from Salesforce
    testClasses: string;
    postDestructiveChanges?: string;
    preDestructiveChanges?: string;
    delta?: boolean;
    destructiveChangesAfterDeployment?: boolean;
    extraCommands?: any[];
    deferSuccessPullRequestComment?: boolean;
    testSelectionPlugin?: string;
    replacementRules?: { targetBranch: string | null } | false;
    skipMetadataDeployment?: { reason: string };
  };
  protected packageXmlFile: string;
  // Set by --pre-deploy-actions-only / --post-deploy-actions-only: the only phase this job runs
  protected actionsOnlyPhase: 'commandsPreDeploy' | 'commandsPostDeploy' | null = null;
  protected delta = false;
  // The Pull Request changed no metadata: only the deployment actions run
  protected metadataDeploymentSkipped = false;
  protected debugMode = false;
  // Handles the Flow members of the destructive manifests, deleted outside the metadata deploy
  protected flowDeletion: FlowDeletionHandler;
  // Org selected for the deployment, used for every org call (may differ from the --target-org flag)
  protected targetOrg: Org;

  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    const parseOutput = await this.parse(SmartDeploy);
    const flags = parseOutput.flags;
    assertSmartFlags(flags);
    const agentMode = flags.agent === true;
    // Store agentMode globally so action providers can skip failing auth instead of failing
    globalThis._agentMode = agentMode;

    // Apply agent-mode branch/org overrides before any git branch detection or config loading
    if (flags['source-branch']) {
      process.env.FORCE_SOURCE_BRANCH = flags['source-branch'];
    }
    if (flags['target-branch']) {
      // FORCE_TARGET_BRANCH drives delta deployment scope and PR comment org-branch lookup
      process.env.FORCE_TARGET_BRANCH = flags['target-branch'];
      // CONFIG_BRANCH drives which branch config file is loaded by getConfig('branch'),
      // so targetUsername resolves to the correct org for the target branch
      process.env.CONFIG_BRANCH = flags['target-branch'].replace(/\//g, '__');
    }

    // Stop now when git refuses the checkout: no Pull Request could be read, and their deployment
    // actions would be skipped without a word
    await GitProvider.assertGitRepositoryNotRefused();
    this.configInfo = await getConfig('branch');
    this.applyRestDeploymentOption();
    // In agent mode, force simulation/check mode - no actual deployment allowed
    // Keep resume in simulation mode until the saved context supplies the actual mode.
    this.checkOnly = agentMode || flags.resume || flags.check || false;
    if (agentMode && !flags.check) {
      uxLog("warning", this, c.yellow('[AgentMode] Forcing check/simulation mode - no changes will be applied to the org.'));
    }
    this.debugMode = flags.debug || false;
    this.actionsOnlyPhase = await this.applyDeploymentActionsSplit(flags);
    const currentGitBranch = await getCurrentGitBranch();
    // Set before anything reads a Pull Request: on a major branch, the commit fallback of the git
    // providers would find the last merged one, then comment it and run its deployment actions
    if (flags['major-branch-check'] === true) {
      assertMajorBranchCheckAllowed(currentGitBranch, await listMajorOrgs());
      enableMajorBranchCheckMode();
      this.checkOnly = true;
      uxLog("action", this, c.cyan(t('majorBranchCheckModeEnabled', { branch: currentGitBranch })));
    }
    // Get target org: --target-org typed on the command line, then targetUsername from branch config,
    // then the default org
    const resolvedTarget = resolveTargetUsername({
      targetOrgTyped: isFlagTyped(parseOutput, 'target-org'),
      branchConfigTargetUsername: this.configInfo.targetUsername,
      flagUsername: flags['target-org']?.getUsername(),
    });
    let targetUsername = resolvedTarget.username;
    if (resolvedTarget.source === 'branchConfig') {
      const branchConfigMessage = t('usingTargetUsernameFromBranchConfig', { username: targetUsername });
      uxLog("log", this, c.grey(agentMode ? `[AgentMode] ${branchConfigMessage}` : branchConfigMessage));
    }
    if (!isCI && !agentMode) {
      uxLog("warning", this, c.yellow(t('justToBeSurePleaseSelectThe')))
      targetUsername = await promptOrgUsernameDefault(this, targetUsername, { devHub: false, setDefault: false, scratch: false });
    }
    // Every org call of the deployment must use the selected org, not the one of the --target-org flag
    this.targetOrg = await getTargetOrg(targetUsername, flags['target-org']);
    // The sf commands started by the deployment without --target-org (deployment actions, sfdmu...) use the
    // default org: point it at the selected org for this process only, without touching the project config
    process.env.SF_TARGET_ORG = this.targetOrg.getUsername() || targetUsername;

    await setConnectionVariables(this.targetOrg.getConnection(), true);

    // A promotion branch may only be validated, never deployed: a deployment job running from it
    // ships the promotion to the org before it is reviewed and merged. Checked before anything is
    // computed, because the answer is to fix the CI configuration, not to let the job continue.
    if (!flags.resume) assertPromotionBranchIsNotDeployed(this, this.configInfo, this.checkOnly, currentGitBranch);

    // Saved Smart jobs complete with this configuration, even after a foreground interruption.
    const branchConfig = [this.configInfo.commandsPreDeploy, this.configInfo.commandsPostDeploy,
      this.configInfo.deploymentPlan, this.configInfo.deploymentWaitFor, this.configInfo.releaseVersioning,
      this.configInfo.listViewsToSetToMine, this.configInfo.skipCodeCoverage, this.configInfo.testCoverageNotBlocking];
    // Completion also runs the Pull Request actions. An action file or a description edited between
    // submission and completion must stop the job before it completes, so bind them on submission
    // and on resume alike, and freeze them for the rest of this process. The fingerprint stays
    // unchanged when no Pull Request in scope carries an action.
    const resolveSmartConfig = async (checkOnly: boolean) => {
      if (flags.resume) {
        this.checkOnly = checkOnly;
        assertPromotionBranchIsNotDeployed(this, this.configInfo, checkOnly, currentGitBranch);
      }
      if (isMajorBranchCheckMode() || isDeploymentActionsDisabled(this.configInfo)) return JSON.stringify(branchConfig);
      const scope = await listAllPullRequestsForCurrentScope(checkOnly);
      const pullRequestActions = await freezePullRequestScopedConfigs(scope);
      if (flags.async || flags.resume) {
        const checkOutputs = (config: any) => {
          if (/\$\{\{\s*actions\./.test(JSON.stringify(config?.commandsPostDeploy || []))) {
            throw new SfError(t('asyncSmartUnsupported'));
          }
        };
        checkOutputs(this.configInfo);
        for (const pr of scope) {
          checkOutputs(await getPullRequestScopedSfdxHardisConfig(pr));
        }
      }
      return JSON.stringify(pullRequestActions.length ? [...branchConfig, pullRequestActions] : branchConfig);
    };
    if (flags.async || flags.resume) {
      const username = this.targetOrg.getUsername();
      if (!username) throw new SfError(t('asyncJobMissing'));
      // Only the saved job knows whether to bind the validation window or the merged batch.
      const binding = flags.resume ? { resolveSmartConfig } : { smartConfig: await resolveSmartConfig(this.checkOnly) };
      const result = await runSmartCheck(this.targetOrg, { ...flags, ...binding },
        plan => this.processDeployment(flags, currentGitBranch, username, plan),
        async (report, context) => {
          if (context.skipPost) setActionsPhaseScope('post-deploy', 'none');
          this.checkOnly = !context.real;
          await applyPromotionInheritedBehaviors(this.checkOnly);
          if (this.checkOnly && !isMajorBranchCheckMode()) await buildCheckDeployCommitSummary();
          const release = !!context.real && await isReleaseVersioningActive(currentGitBranch, { checkOnly: false }, this);
          const metrics = await finishSmartCheck(report, context, this, username, this.targetOrg.getConnection(), release);
          if (context.real) {
            this.delta = context.delta;
            await this.completeDeployment(currentGitBranch, username, !!context.quick, metrics, true, release, release);
          }
        }, undefined, undefined, isCI || isJenkins() ? { file: RUNNING_DEPLOYMENT_SIMULATION_FILE } : undefined,
        5000, file => stageSmartStep(file, this, username, this.targetOrg.getConnection()));
      if (result.deployId) uxLog('log', this, result.deployId + ' ' + result.deployStatus);
      if (result.recoveryCommand) uxLog('warning', this, t('asyncJobPending') + ' ' + result.recoveryCommand);
      return result;
    }
    if (this.checkOnly && !this.actionsOnlyPhase && !process.env.SFDX_DEPLOY_DEV_DEBUG) {
      const username = this.targetOrg.getUsername();
      if (!username) throw new SfError(t('asyncJobMissing'));
      let prepared: SmartPlan;
      let outputString = '';
      const smartConfig = await resolveSmartConfig(this.checkOnly);
      const result = await runSmartCheck(this.targetOrg, { ...flags, smartConfig }, async plan => {
        prepared = plan;
        return this.processDeployment(flags, currentGitBranch, username, plan);
      }, async report => {
        if (!prepared.finish) throw new SfError(t('asyncSmartUnsupported'));
        outputString = await prepared.finish(report);
      }, undefined, undefined, isCI || isJenkins() ? { file: RUNNING_DEPLOYMENT_SIMULATION_FILE } : undefined);
      return { orgId: result.orgId, deployId: result.deployId, deployStatus: result.deployStatus, outputString };
    }
    if (!this.checkOnly && !this.actionsOnlyPhase) {
      return runSmartForeground(this.targetOrg.getOrgId(), () => this.processDeployment(flags, currentGitBranch, targetUsername));
    }
    return this.processDeployment(flags, currentGitBranch, targetUsername);
  }

  private async processDeployment(flags: any, currentGitBranch: string | null, targetUsername: string, asyncPlan?: SmartPlan): Promise<AnyJson> {
    const agentMode = flags.agent === true;
    const deltaFromArgs = flags.delta || false;
    const packageXml = flags.packagexml || null;

    // The plugins can prepare the local sources (ex: recompose decomposed metadata) before the
    // package.xml, the delta, the replacement rules and the deployment read them
    await emitDeploymentStartEvent(this, { checkOnly: this.checkOnly, targetUsername: this.targetOrg.getUsername() || targetUsername });

    // Promotion branch: inherit the custom behaviors (NO_DELTA, PURGE_FLOW_VERSIONS...) of the
    // Pull Requests it declares, before the delta decision reads them. No-op unless
    // enablePromotionBranches is set and the Pull Request is a promotion one.
    // Deliberately NOT behind the deployment actions kill switch: that switch is about running
    // pre/post deployment commands, while these keywords decide how the metadata itself is
    // deployed. Suppressing them would ship a delta where a story asked for a full deployment.
    // A promotion Pull Request resolves its scope by fetching the declared Pull Requests by id,
    // so this does not run the branch history scan the kill switch is meant to avoid.
    await applyPromotionInheritedBehaviors(this.checkOnly);
    // A promotion branch may carry conflicts committed on purpose (--on-conflict
    // commit-with-markers): stop here while the markers are still in the sources, after saying so
    // in a Pull Request comment (nothing is deployed, so no other comment would ever be posted)
    await assertNoPromotionConflictMarkers(this, this.configInfo, this.checkOnly);

    // The pipeline split this deployment into several jobs: this one only runs the actions of one
    // phase, and leaves the metadata to the deployment job
    if (this.actionsOnlyPhase) {
      return await this.runDeploymentActionsOnly(this.actionsOnlyPhase);
    }

    await this.initTestLevelAndTestClasses(flags.testlevel, flags.runtests);

    if (flags.async && !this.checkOnly && this.configInfo.installedPackages?.some(pkg => pkg.installDuringDeployments !== false)) {
      throw new SfError(t('asyncSmartUnsupported'));
    }
    if (!flags.async || this.checkOnly) await this.handlePackages(targetUsername);

    // Compute commitsSummary and store it in globalThis.pullRequestData.commitsSummary
    // (a major branch check has no Pull Request, so no commits to summarize)
    if (this.checkOnly && !isMajorBranchCheckMode()) {
      await buildCheckDeployCommitSummary()
    }

    // Get package.xml & destructiveChanges.xml
    await this.initPackageXmlAndDestructiveChanges(packageXml, targetUsername);

    // A Pull Request that changed no metadata deploys none, delta or not: decided before the delta,
    // so sfdx-git-delta does not run for nothing
    await this.handleMetadataChangesSkip(currentGitBranch, agentMode);

    // Compute and apply delta if required
    if (!this.metadataDeploymentSkipped) {
      await this.handleDeltaDeployment(deltaFromArgs, targetUsername, currentGitBranch);
    }

    // Take Flow deletions out of the metadata deploy (they run as a Tooling API step outside it)
    this.flowDeletion = new FlowDeletionHandler({
      commandThis: this,
      checkOnly: this.checkOnly,
      configInfo: this.configInfo,
      targetOrg: this.targetOrg,
      smartDeployOptions: this.smartDeployOptions,
    });
    const preManifest = this.smartDeployOptions.preDestructiveChanges;
    await this.flowDeletion.prepare();
    if (asyncPlan && !this.checkOnly && (this.flowDeletion.hasPostDeployDeletions ||
      preManifest !== this.smartDeployOptions.preDestructiveChanges)) throw new SfError(t('asyncSmartUnsupported'));

    // Set smart deploy options
    await this.setAdditionalOptions(targetUsername);

    // The package.xml to deploy is final: a plugin can now choose the Apex tests to run (none run
    // when no metadata is deployed)
    if (!this.metadataDeploymentSkipped) {
      await this.applyPluginTestSelection(targetUsername);
    }

    // Pre-destructive Flows must be gone before the constructive metadata is deployed
    if (!this.checkOnly) {
      await this.flowDeletion.execute('pre');
    }

    // smartDeploy normally posts its success comment before returning. Defer it when a post-deploy
    // Flow deletion still has to succeed, or when the comment must show the release version the
    // deployment is about to tag.
    const releaseVersioningActive = await isReleaseVersioningActive(currentGitBranch, { checkOnly: this.checkOnly }, this);
    this.smartDeployOptions.deferSuccessPullRequestComment =
      !this.checkOnly && (this.flowDeletion.hasPostDeployDeletions || releaseVersioningActive);

    // Replacement rules use the values of the org the deployment goes to: an explicit --target-branch
    // (which also selects the org through CONFIG_BRANCH), else the target branch of the Pull Request in
    // a check job, else the current branch in a deployment job
    const { resolveReplacementRulesTargetBranch } = await import('../../../../common/replacementRules/engine/ruleEngine.js');
    this.smartDeployOptions.replacementRules = {
      targetBranch: await resolveReplacementRulesTargetBranch(),
    };

    // Process deployment (or deployment check)
    const { messages, quickDeploy, deployXmlCount, deploymentMetrics } = await smartDeploy(
      this.packageXmlFile,
      this.checkOnly,
      this.testLevel,
      this.debugMode,
      this,
      asyncPlan ? { ...this.smartDeployOptions, asyncPlan } : {
        ...this.smartDeployOptions,
        smartTarget: { org: this.targetOrg, agent: flags.agent, major: flags['major-branch-check'] },
      }
    );

    if (asyncPlan?.args || asyncPlan?.quickValidation) return { orgId: this.targetOrg.getOrgId() };
    await this.completeDeployment(currentGitBranch, targetUsername, quickDeploy, deploymentMetrics,
      !this.checkOnly && deployXmlCount > 0, releaseVersioningActive, this.smartDeployOptions.deferSuccessPullRequestComment);
    return {
      orgId: this.targetOrg.getOrgId(),
      deployId: deploymentMetrics.deployId ?? null,
      deployStatus: deploymentMetrics.deployStatus ?? null,
      outputString: messages.join('\n'),
    };
  }

  private async completeDeployment(currentGitBranch: string | null, targetUsername: string, quickDeploy: boolean,
    deploymentMetrics: DeploymentMetrics, deployExecuted: boolean, releaseVersioningActive: boolean, defer = false) {

    // Set ListViews to scope Mine if defined in .sfdx-hardis.yml
    // A list view left on "Everything" is a nuisance, not a failed deployment: the metadata is in the
    // org by now, so a browser that cannot reach a page must not fail the job.
    if ((this.configInfo.listViewsToSetToMine || []).length > 0 && deployExecuted) {
      try {
        await restoreListViewMine(this.configInfo.listViewsToSetToMine, this.targetOrg.getConnection(), {
          debug: this.debugMode,
        });
      } catch (e: any) {
        uxLog("warning", this, c.yellow(t('listViewsMineNotRestored', { message: e.message })));
      }
    }

    // Post-destructive Flow deletions. The metadata is in the org by now: a Flow that can not be
    // deleted turns the comment section and the notification into a warning, not the command into a failure.
    if (!this.checkOnly) {
      await this.flowDeletion?.execute('post');
      // The branch declares releaseVersioning: tag the deployed commit before the comment and the
      // notification, which both show the version
      const releaseVersion = releaseVersioningActive
        ? await handlePostDeploymentReleaseVersion({ branch: currentGitBranch || '', org: this.targetOrg?.getConnection()?.instanceUrl || null, commandRef: this })
        : null;
      if (defer) {
        await GitProvider.managePostPullRequestComment(this.checkOnly);
      }
      await handlePostDeploymentNotifications(this.targetOrg, targetUsername, quickDeploy, this.delta, this.debugMode, "", deploymentMetrics, {
        flowsNotDeleted: this.flowDeletion?.flowsNotDeleted ?? [],
        releaseVersion: releaseVersion ? { tag: releaseVersion.tag, final: releaseVersion.final } : null,
        metadataSkipped: this.metadataDeploymentSkipped,
      });
      // The Release of the version, with its release notes: the highest versioned branch by
      // default, any branch whose config sets releaseVersioningCreateRelease
      await publishVersionRelease(releaseVersion, this);
      // The development orgs that target this branch now miss what was just merged
      await updateDevOrgsAfterMerge(currentGitBranch || '', this);
    }

  }

  /**
   * Apply the --pre-deploy-actions-only / --post-deploy-actions-only / --skip-*-deploy-actions
   * flags, which let a CI pipeline split one deployment into three jobs: the pre-deployment
   * actions, the metadata deployment, then the post-deployment actions.
   * Not recommended: the flags fail unless the project set enableSplitDeploymentJobs: true.
   * Returns the only phase this job runs, or null when it deploys the metadata.
   */
  private async applyDeploymentActionsSplit(flags: any): Promise<'commandsPreDeploy' | 'commandsPostDeploy' | null> {
    const splitFlags = ['pre-deploy-actions-only', 'post-deploy-actions-only', 'skip-pre-deploy-actions', 'skip-post-deploy-actions'];
    const usedFlags = splitFlags.filter((flag) => flags[flag] === true);
    const preOnly = usedFlags.includes('pre-deploy-actions-only');
    const postOnly = usedFlags.includes('post-deploy-actions-only');
    const skipPre = usedFlags.includes('skip-pre-deploy-actions');
    const skipPost = usedFlags.includes('skip-post-deploy-actions');
    if (preOnly && postOnly) {
      throw new SfError(t('deploySmartActionsOnlyFlagsConflict'));
    }
    if ((preOnly || postOnly) && (skipPre || skipPost)) {
      throw new SfError(t('deploySmartActionsSplitFlagsConflict'));
    }
    await assertSplitDeploymentJobsAllowed(usedFlags);
    if (preOnly) {
      // The actions that change the content of the deployment are left to the deployment job
      setActionsPhaseScope('pre-deploy', 'outside-deployment-only');
      setActionsPhaseScope('post-deploy', 'none');
      return 'commandsPreDeploy';
    }
    if (postOnly) {
      setActionsPhaseScope('pre-deploy', 'none');
      setActionsPhaseScope('post-deploy', 'all');
      return 'commandsPostDeploy';
    }
    if (skipPre) {
      setActionsPhaseScope('pre-deploy', 'deployment-bound-only');
    }
    if (skipPost) {
      setActionsPhaseScope('post-deploy', 'none');
    }
    return null;
  }

  /**
   * Job of a split pipeline that only runs the deployment actions of one phase. No metadata is
   * deployed, no Flow is deleted, no release version is tagged and no deployment notification is
   * sent: the deployment job of the pipeline does all of that.
   */
  private async runDeploymentActionsOnly(property: 'commandsPreDeploy' | 'commandsPostDeploy'): Promise<AnyJson> {
    const actionLabel = t(property === 'commandsPreDeploy' ? 'preDeploymentActionsLabel' : 'postDeploymentActionsLabel');
    uxLog("action", this, c.cyan('[SmartDeploy] ' + t('deploySmartActionsOnlyMode', { actionLabel })));
    // Each job of a split pipeline builds the results comment from what it did alone, so the last
    // one to run would overwrite the comment of the previous ones with its own partial content
    if (!(await arePullRequestCommentsDisabled())) {
      uxLog("warning", this, c.yellow('[SmartDeploy] ' + t('deploySmartActionsOnlyPrCommentWarning')));
    }
    await executePrePostCommands(property, { success: true, checkOnly: this.checkOnly });
    uxLog("success", this, c.green('[SmartDeploy] ' + t('deploySmartActionsOnlyDone', { actionLabel })));
    return { orgId: this.targetOrg.getOrgId(), outputString: t('deploySmartActionsOnlyDone', { actionLabel }) };
  }

  private async setAdditionalOptions(targetUsername: string) {
    const prInfo = await GitProvider.getPullRequestInfo({ useCache: true });
    if (prInfo) {
      this.smartDeployOptions.extraCommands = this.smartDeployOptions.extraCommands || [];
      if (prInfo.customBehaviors?.purgeFlowVersions === true) {
        this.smartDeployOptions.extraCommands.push({
          id: `PURGE_FLOW_VERSIONS`,
          command: `sf hardis:org:purge:flow --no-prompt --delete-flow-interviews --target-org ${targetUsername}`,
          label: 'Purge Flow Versions (added from PR config)',
          context: 'process-deployment-only',
          preOrPost: 'commandsPreDeploy',
        })
        uxLog("action", this, c.cyan('[SmartDeploy] ' + t('smartDeployPurgeFlowVersionsAdded')));
      }
      // Nothing is deployed when the Pull Request changed no metadata, destructive changes included
      if (prInfo.customBehaviors?.destructiveChangesAfterDeployment === true && !this.metadataDeploymentSkipped) {
        if (this.smartDeployOptions.postDestructiveChanges) {
          this.smartDeployOptions.destructiveChangesAfterDeployment = prInfo.customBehaviors?.destructiveChangesAfterDeployment;
          const emptyPackageXml = await createEmptyPackageXml();
          const deployCommand =
            `sf project deploy` +
            ' start' +
            ` --manifest "${emptyPackageXml}"` +
            ' --ignore-warnings' +
            ' --ignore-conflicts' +
            ` --post-destructive-changes "${this.smartDeployOptions.postDestructiveChanges}"` +
            ` --target-org ${targetUsername}` +
            ` --wait ${process.env.SFDX_DEPLOY_WAIT_MINUTES || '120'}` +
            (process.env.SFDX_DEPLOY_DEV_DEBUG ? ' --dev-debug' : '') +
            ` --json`;
          this.smartDeployOptions.extraCommands.push({
            id: `DESTRUCTIVE_CHANGES_AFTER_DEPLOYMENT`,
            command: deployCommand,
            label: 'Destructive Changes After Deployment (added from PR config)',
            context: 'process-deployment-only',
            preOrPost: 'commandsPostDeploy',
          });
          uxLog("action", this, c.cyan('[SmartDeploy] ' + t('smartDeployDestructiveChangesAdded')));
        }
        else {
          uxLog("warning", this, c.yellow('[SmartDeploy] ' + t('smartDeployDestructiveChangesNoPostFile')));
        }
      }
    }
  }

  // Ask the plugins listening to sfdx-hardis:test-selection which Apex tests to run, for example
  // apextestlist that reads the tests mapped to the Apex classes of the package.xml. NoTestRun is
  // kept: when sfdx-hardis decided that no test is needed, a plugin can not make the job run tests.
  private async applyPluginTestSelection(targetUsername: string) {
    const selection = await emitTestSelectionEvent(this, {
      checkOnly: this.checkOnly,
      packageXmlFile: this.packageXmlFile,
      delta: this.delta === true,
      testLevel: this.testLevel,
      testClasses: (this.testClasses || '').split(' ').filter((testClass: string) => testClass !== ''),
      targetUsername: this.targetOrg.getUsername() || targetUsername,
    });
    if (!selection) {
      return;
    }
    const plugin = selection.plugin || '?';
    if (this.testLevel === 'NoTestRun') {
      uxLog("warning", this, c.yellow('[SmartDeploy] ' + t('pluginTestSelectionNoTestRunKept', { plugin })));
      return;
    }
    this.testLevel = selection.testLevel;
    this.testClasses = (selection.testClasses || []).join(' ');
    this.smartDeployOptions.testClasses = this.testClasses;
    this.smartDeployOptions.testSelectionPlugin = plugin;
    uxLog("action", this, c.cyan('[SmartDeploy] ' + t('pluginTestSelectionApplied', { plugin, testLevel: c.bold(this.testLevel) })));
    if (this.testClasses !== '') {
      uxLog("log", this, c.grey(' - ' + this.testClasses.split(' ').join('\n - ')));
    }
  }

  // The Salesforce CLI deploys through the SOAP Metadata API unless org-metadata-rest-deploy is set.
  // sfdx-hardis deploys with REST by default, unless SFDX_HARDIS_USE_REST_DEPLOY or useRestDeploy is false.
  // The choice is passed with the matching env variable, inherited by the sf deploy commands started next,
  // so the user sf configuration is not modified.
  private applyRestDeploymentOption() {
    const restDeployEnvVar = getEnvVar('SFDX_HARDIS_USE_REST_DEPLOY');
    const configValue = this.configInfo.useRestDeploy;
    if (restDeployEnvVar === null && typeof configValue !== 'boolean' && process.env.SF_ORG_METADATA_REST_DEPLOY) {
      // Keep a value explicitly set for the Salesforce CLI when sfdx-hardis is not configured
      return;
    }
    const useRestDeploy = restDeployEnvVar !== null ? restDeployEnvVar !== 'false' : configValue !== false;
    process.env.SF_ORG_METADATA_REST_DEPLOY = useRestDeploy ? 'true' : 'false';
    uxLog(
      "action",
      this,
      c.cyan('[RestDeployment] ' + t(useRestDeploy ? 'restDeploymentActivated' : 'soapDeploymentActivated'))
    );
  }

  /**
   * Skip the metadata deployment when the Pull Request changed no metadata (CI only, on by default).
   * The destructive manifests are dropped too: nothing about them changed, and the Flows they list
   * must not be deleted through the Tooling API either.
   */
  private async handleMetadataChangesSkip(currentGitBranch: string | null, agentMode: boolean) {
    // An agent asked for this deployment simulation: it runs as asked. Checked before the Pull
    // Request and the latest commit are read, so a local run calls no git provider API for nothing
    const ci = isCI && !agentMode;
    if (!ci) {
      return;
    }
    const decision = await resolveMetadataDeploymentSkip({
      checkOnly: this.checkOnly,
      ci,
      majorBranchCheck: isMajorBranchCheckMode(),
      configInfo: this.configInfo,
      prInfo: await GitProvider.getPullRequestInfo({ useCache: true }),
      latestCommit: await getLatestGitCommit(),
      currentGitBranch,
      commandThis: this,
    });
    if (!decision.skip) {
      return;
    }
    this.metadataDeploymentSkipped = true;
    this.delta = false;
    delete this.smartDeployOptions.preDestructiveChanges;
    delete this.smartDeployOptions.postDestructiveChanges;
    this.smartDeployOptions.skipMetadataDeployment = { reason: NO_METADATA_CHANGES_COMMENT_REASON };
  }

  private async handleDeltaDeployment(deltaFromArgs: any, targetUsername: string, currentGitBranch: string | null) {
    this.delta = false;
    if ((deltaFromArgs === true ||
      process.env.USE_DELTA_DEPLOYMENT === 'true' ||
      this.configInfo.useDeltaDeployment === true) &&
      (await this.isDeltaAllowed()) === true) {
      this.delta = true;
      this.smartDeployOptions.delta = true;
      // Define delta deployment depending on context
      let fromCommit = 'HEAD^';
      let toCommit = 'HEAD';
      if (this.checkOnly) {
        // In deployment check context
        const prInfo = await GitProvider.getPullRequestInfo({ useCache: true });
        const deltaScope = await getGitDeltaScope(
          prInfo?.sourceBranch || currentGitBranch || "",
          prInfo?.targetBranch || process.env.FORCE_TARGET_BRANCH || ""
        );
        fromCommit = deltaScope.fromCommit;
        toCommit = deltaScope?.toCommit?.hash || '';
      }
      // call delta
      uxLog("action", this, c.cyan('[DeltaDeployment] ' + t('deltaDeploymentGeneratingGitDelta')));
      const tmpDir = await createTempDir();
      await callSfdxGitDelta(fromCommit, toCommit, tmpDir, { debug: this.debugMode });
      const packageXmlFileDeltaDeploy = path.join(tmpDir, 'package', 'packageDelta.xml');
      await fs.copy(this.packageXmlFile, packageXmlFileDeltaDeploy);
      const originalPackageXml = this.packageXmlFile;
      this.packageXmlFile = packageXmlFileDeltaDeploy;

      // Files provided by sfdx-git-delta
      const diffPackageXml = path.join(tmpDir, 'package', 'package.xml');
      const diffDestructiveChangesXml = path.join(tmpDir, 'destructiveChanges', 'destructiveChanges.xml');

      // Extend delta with dependencies if required
      if (process.env.USE_DELTA_DEPLOYMENT_WITH_DEPENDENCIES === 'true' || this.configInfo.useDeltaDeploymentWithDependencies === true) {
        uxLog("action", this, c.cyan('[DeltaDeployment] ' + t('deltaDeploymentExtendingPackageXml')));
        await extendPackageFileWithDependencies(diffPackageXml, this.packageXmlFile, diffDestructiveChangesXml);
        await appendPackageModifications(fromCommit, toCommit, originalPackageXml, diffPackageXml);
      }

      // Copy under an explicit name: the log would otherwise show two files both named package.xml
      const gitDeltaPackageXml = path.join(tmpDir, 'package', 'gitDeltaPackage.xml');
      await fs.copy(diffPackageXml, gitDeltaPackageXml);
      await removePackageXmlContent(this.packageXmlFile, gitDeltaPackageXml, true, {
        debugMode: this.debugMode,
        keepEmptyTypes: false,
        context: 'delta',
      });

      const deltaContent = await fs.readFile(this.packageXmlFile, 'utf8');
      uxLog("action", this, c.cyan('[DeltaDeployment] ' + t('deltaDeploymentFinalDeltaPackageXml', { deltaContent: c.green(deltaContent) })));

      const smartDeploymentTestsAllowed = await this.isSmartDeploymentTestsAllowed()
      if (smartDeploymentTestsAllowed) {
        uxLog("action", this, c.cyan('[SmartDeploymentTests] ' + t('smartDeploymentTestsActivated')));
        const deltaPackageContent = await parsePackageXmlFile(this.packageXmlFile);
        const metadataTypesInDelta = Object.keys(deltaPackageContent);
        const impactingMetadataTypesInDelta: string[] = []
        for (const metadataTypeInDelta of metadataTypesInDelta) {
          if (!CONSTANTS.NOT_IMPACTING_METADATA_TYPES.includes(metadataTypeInDelta)) {
            impactingMetadataTypesInDelta.push(metadataTypeInDelta);
          }
        }
        if (impactingMetadataTypesInDelta.length === 0 && !(await isProductionOrg(targetUsername, {}))) {
          uxLog("success", this, c.green('[SmartDeploymentTests] ' + t('smartDeploymentNoImpactingMetadataSkipTests')));
          this.testLevel = "NoTestRun";
          this.testClasses = "";
        }
        else {
          if (impactingMetadataTypesInDelta.length > 0) {
            uxLog("warning", this, c.yellow('[SmartDeploymentTests] ' + t('smartDeploymentImpactingMetadataDoNotSkipTests', { types: impactingMetadataTypesInDelta.join(",") })));
          } else {
            uxLog("warning", this, c.yellow('[SmartDeploymentTests] ' + t('productionOrgDeploymentTargetNoSkipTests')));
          }
        }

      }

      // Update destructiveChanges.xml
      if (this.smartDeployOptions.postDestructiveChanges) {
        const destructiveXmlFileDeploy = path.join(tmpDir, 'destructiveChanges', 'destructiveChangesDelta.xml');
        await fs.copy(this.smartDeployOptions.postDestructiveChanges, destructiveXmlFileDeploy);
        await removePackageXmlContent(destructiveXmlFileDeploy, diffDestructiveChangesXml, true, {
          debugMode: this.debugMode,
          keepEmptyTypes: false,
          context: 'delta-destructive',
        });
        this.smartDeployOptions.postDestructiveChanges = destructiveXmlFileDeploy;
        const deltaContentDelete = await fs.readFile(destructiveXmlFileDeploy, 'utf8');
        uxLog("action", this, c.cyan('[DeltaDeployment] ' + t('deltaDeploymentFinalDestructiveChanges', { deltaContentDelete: c.yellow(deltaContentDelete) })));
      }
    }
  }

  private async initPackageXmlAndDestructiveChanges(packageXml: any, targetUsername: any) {
    // A configured manifest wins, manifest/ and config/ are fallbacks. Keep the existsSync ternary
    // parenthesized, otherwise it swallows the whole || chain and the configured path is discarded.
    this.packageXmlFile =
      packageXml ||
      process.env.PACKAGE_XML_TO_DEPLOY ||
      this.configInfo.packageXmlToDeploy ||
      (fs.existsSync('./manifest/package.xml') ? './manifest/package.xml' : './config/package.xml');
    this.smartDeployOptions = {
      targetUsername: targetUsername,
      conn: this.targetOrg.getConnection(),
      testClasses: this.testClasses,
      extraCommands: []
    };
    // Get destructiveChanges.xml and add it in options if existing
    const configuredPostDestructiveChanges = process.env.PACKAGE_XML_TO_DELETE || this.configInfo.packageXmlToDelete;
    const postDestructiveChanges =
      configuredPostDestructiveChanges ||
      (fs.existsSync('./manifest/destructiveChanges.xml')
        ? './manifest/destructiveChanges.xml'
        : './config/destructiveChanges.xml');
    if (fs.existsSync(postDestructiveChanges)) {
      this.smartDeployOptions.postDestructiveChanges = postDestructiveChanges;
    } else if (configuredPostDestructiveChanges) {
      // Silently skipping a manifest that someone configured on purpose would delete nothing and exit 0.
      uxLog("warning", this, c.yellow('[SmartDeploy] ' + t('configuredDestructiveManifestNotFound', { file: postDestructiveChanges })));
    }

    // Get preDestructiveChanges.xml and add it in options if existing
    const configuredPreDestructiveChanges =
      process.env.PACKAGE_XML_TO_DELETE_PRE_DEPLOY || this.configInfo.packageXmlToDeletePreDeploy;
    const preDestructiveChanges =
      configuredPreDestructiveChanges ||
      (fs.existsSync('./manifest/preDestructiveChanges.xml')
        ? './manifest/preDestructiveChanges.xml'
        : './config/preDestructiveChanges.xml');
    if (fs.existsSync(preDestructiveChanges)) {
      this.smartDeployOptions.preDestructiveChanges = preDestructiveChanges;
    } else if (configuredPreDestructiveChanges) {
      uxLog("warning", this, c.yellow('[SmartDeploy] ' + t('configuredDestructiveManifestNotFound', { file: preDestructiveChanges })));
    }
  }

  private async handlePackages(targetUsername: any) {
    const packages = this.configInfo.installedPackages || [];
    const missingPackages: any[] = [];
    const installPackages = this.checkOnly === false ||
      process.env.INSTALL_PACKAGES_DURING_CHECK_DEPLOY === 'true' ||
      this.configInfo.installPackagesDuringCheckDeploy === true;
    if (packages.length > 0 && installPackages) {
      // Install packages only if we are in real deployment mode
      await MetadataUtils.installPackagesOnOrg(packages, targetUsername, this, 'deploy');
    } else if (packages.length > 0 && this.checkOnly === true) {
      // If check mode, warn if there are missing packages
      const alreadyInstalled = await MetadataUtils.listInstalledPackages(targetUsername, this);
      for (const package1 of packages) {
        if (alreadyInstalled.filter(
          (installedPackage: any) => package1.SubscriberPackageVersionId === installedPackage.SubscriberPackageVersionId
        ).length === 0 &&
          package1.installDuringDeployments === true) {
          missingPackages.push(package1);
        }
      }
    }

    // Display missing packages message
    if (missingPackages.length > 0) {
      for (const package1 of missingPackages) {
        uxLog(
          "warning",
          this,
          c.yellow(
            t('youMayNeedToInstallPackageInTargetOrg', {
              packageName: c.bold(package1.SubscriberPackageName),
              packageVersionId: c.bold(package1.SubscriberPackageVersionId)
            })
          )
        );
      }
      uxLog("other", this, '');
      uxLog(
        "warning",
        this,
        c.yellow(
          c.italic(
            t('ifWantDeploymentChecksInstallPackagesDefine', {
              installPackagesEnvVar: c.bold('INSTALL_PACKAGES_DURING_CHECK_DEPLOY=true'),
              installPackagesProperty: c.bold('installPackagesDuringCheckDeploy: true')
            })
          )
        )
      );
    }
  }

  private async initTestLevelAndTestClasses(testLevelFlag?: string, runTestsFlag?: string) {
    uxLog("action", this, c.cyan('[SmartDeploy] ' + t('smartDeployInitializingTestLevel')));
    let givenTestlevel = testLevelFlag || this.configInfo.testLevel || 'RunLocalTests';
    this.testClasses = runTestsFlag || this.configInfo.runtests || '';

    // Auto-detect all APEX test classes within project in order to run "dynamic" RunSpecifiedTests deployment
    if (['RunRepositoryTests', 'RunRepositoryTestsExceptSeeAllData'].includes(givenTestlevel)) {
      const testClassList = await getApexTestClasses(
        this.testClasses,
        givenTestlevel === 'RunRepositoryTestsExceptSeeAllData'
      );
      if (Array.isArray(testClassList) && testClassList.length) {
        givenTestlevel = 'RunSpecifiedTests';
        this.testClasses = testClassList.join(" ");
      } else {
        // Default back to RunLocalTests in case if repository has zero tests
        givenTestlevel = 'RunLocalTests';
        this.testClasses = '';
      }
    }

    const enableDeploymentApexTestClasses = this.configInfo.enableDeploymentApexTestClasses || false;
    // Select test classes from PRs if allowed
    if (enableDeploymentApexTestClasses === true) {
      uxLog("log", this, c.cyan('[SmartDeploy] ' + t('smartDeployEnableDeploymentApexTestClassesActivated')));
      if (!this.configInfo.enableDeltaDeploymentBetweenMajorBranches) {
        throw new SfError('[SmartDeploy] It is mandatory to set enableDeltaDeploymentBetweenMajorBranches to true when using enableDeploymentApexTestClasses to avoid missing test classes in delta deployments between major branches.');
      }
      const selectedTestClassesForAllPrs = this.configInfo.deploymentApexTestClasses || [];
      if (selectedTestClassesForAllPrs.length > 0) {
        uxLog("log", this, c.grey('[SmartDeploy] ' + t('smartDeployTestClassesFromConfig', { classes: selectedTestClassesForAllPrs.join(" ") })));
      }
      // The deployment actions kill switch also disables the Pull Request scope computation:
      // no Merge Request history must be fetched from the git provider when it is set.
      let pullRequests: Awaited<ReturnType<typeof listAllPullRequestsForCurrentScope>> = [];
      if (isDeploymentActionsDisabled(this.configInfo)) {
        uxLog("warning", this, c.yellow('[SmartDeploy] ' + t('deploymentActionsDisabledPrTestClassesSkipped')));
      } else {
        pullRequests = await listAllPullRequestsForCurrentScope(this.checkOnly);
      }
      const selectedTestClassesFromPrs = await selectTestClassesFromPullRequests(pullRequests, this.testClasses !== '' ? this.testClasses.split(" ") : []);
      const allSelectedTestClasses: string[] = [...selectedTestClassesForAllPrs, ...selectedTestClassesFromPrs];
      if (allSelectedTestClasses.length > 0) {
        givenTestlevel = 'RunSpecifiedTests';
        this.testClasses = allSelectedTestClasses.join(" ");
        uxLog("log", this, c.green('[SmartDeploy] ' + t('smartDeployTestClassesFromPrs', { testClasses: this.testClasses.split(" ").join("\n - ") })));
      } else {
        uxLog("warning", this, c.yellow('[SmartDeploy] ' + t('smartDeployNoTestClassFromPrs')));
      }
    }

    this.testLevel = givenTestlevel || this.configInfo.testLevel || 'RunLocalTests';
    uxLog("log", this, c.green('[SmartDeploy] ' + t('smartDeployFinalTestLevel', { testLevel: c.bold(this.testLevel) })));
    // Test classes are only valid for RunSpecifiedTests
    if (this.testLevel != 'RunSpecifiedTests') {
      this.testClasses = '';
    }
  }

  async isDeltaAllowed() {
    // Checked first: it wins over enableDeltaDeploymentBetweenMajorBranches, since the check is
    // about the whole branch against its org
    if (isMajorBranchCheckMode()) {
      uxLog("warning", this, c.yellow('[DeltaDeployment] ' + t('majorBranchCheckFullDeployment')));
      return false;
    }
    const prInfo = await GitProvider.getPullRequestInfo({ useCache: true });
    if (prInfo?.customBehaviors?.noDeltaDeployment === true) {
      uxLog(
        "warning",
        this,
        c.yellow(`[DeltaDeployment] Delta deployment has been disabled for this Pull Request`)
      );
      return false;
    }
    if (process.env?.DISABLE_DELTA_DEPLOYMENT === 'true') {
      uxLog(
        "warning",
        this,
        c.yellow(`[DeltaDeployment] Delta deployment has been explicitly disabled with variable DISABLE_DELTA_DEPLOYMENT=true`)
      );
      return false;
    }
    const latestCommit = await getLatestGitCommit();
    if (latestCommit && this.isNoDelta(latestCommit)) {
      uxLog("warning", this, c.yellow(c.bold('[DeltaDeployment] ' + t('deltaDisabledByLatestCommitKeyword'))));
      return false;
    }
    if (process.env?.ALWAYS_ENABLE_DELTA_DEPLOYMENT === 'true' || this.configInfo?.enableDeltaDeploymentBetweenMajorBranches === true) {
      uxLog(
        "warning",
        this,
        c.yellow(`[DeltaDeployment] Delta deployment has been explicitly enabled with property enableDeltaDeploymentBetweenMajorBranches or variable ALWAYS_ENABLE_DELTA_DEPLOYMENT=true`)
      );
      uxLog(
        "warning",
        this,
        c.yellow(
          `[DeltaDeployment] It is not recommended to use delta deployments for merges between major branches, use this config at your own responsibility`
        )
      );
      return true;
    }
    if (this.checkOnly === false && !(process.env?.USE_DELTA_DEPLOYMENT_AFTER_MERGE === 'true')) {
      uxLog(
        "warning",
        this,
        c.yellow(
          "[DeltaDeployment] We'll try to deploy using Quick Deployment feature. If not available, it's safer to use full deployment for a merge job."
        )
      );
      uxLog(
        "warning",
        this,
        c.yellow(
          '[DeltaDeployment] If you want to use delta deployment anyway, define env variable USE_DELTA_DEPLOYMENT_AFTER_MERGE=true'
        )
      );
      return false;
    }
    let currentBranch = await getCurrentGitBranch();
    let parentBranch = process.env.FORCE_TARGET_BRANCH || null;
    if (prInfo) {
      currentBranch = prInfo.sourceBranch;
      parentBranch = prInfo.targetBranch;
    }
    const majorOrgs = await listMajorOrgs();
    uxLog("action", this, c.cyan('[DeltaDeployment] ' + t('majorOrgsWithAuthConfigured')));
    uxLogTable(
      this,
      majorOrgs.map((majorOrg) => ({
        Branch: majorOrg.branchName || '',
        Level: majorOrg.level ?? '',
        'Merge targets': (majorOrg.mergeTargets || []).join(', '),
        'Instance URL': majorOrg.instanceUrl || '',
        Username: majorOrg.targetUsername || '',
      })),
      ['Branch', 'Level', 'Merge targets', 'Instance URL', 'Username']
    );
    const currentBranchIsMajor = majorOrgs.some((majorOrg) => majorOrg.branchName === currentBranch);
    const parentBranchIsMajor = majorOrgs.some((majorOrg) => majorOrg.branchName === parentBranch);
    if (currentBranchIsMajor && (parentBranchIsMajor === true || parentBranch == null)) {
      uxLog(
        "warning",
        this,
        c.yellow(
          `This is not safe to use delta between major branches (${c.bold(currentBranch)} to ${c.bold(
            parentBranch
          )}): using full deployment mode`
        )
      );
      return false;
    }
    uxLog(
      "action",
      this,
      c.cyan(
        `[DeltaDeployment] Delta allowed between minor branch (${currentBranch}) and major branch (${parentBranch}): using delta deployment mode`
      )
    );
    return true;
  }

  isNoDelta(latestCommit) {
    return commitContainsDeploymentKeyword(latestCommit, 'noDelta');
  }

  async isSmartDeploymentTestsAllowed() {
    if (process.env?.USE_SMART_DEPLOYMENT_TESTS === 'true' || this.configInfo?.useSmartDeploymentTests === true) {
      const latestCommit = await getLatestGitCommit();
      if (latestCommit && this.isNoSmartDeploymentTests(latestCommit)) {
        uxLog("warning", this, c.yellow(c.bold('[SmartDeploymentTests] ' + t('smartDeploymentTestsDisabledByLatestCommitKeyword'))));
        return false;
      }
      return true;
    }
    return false;
  }

  isNoSmartDeploymentTests(latestCommit) {
    return commitContainsDeploymentKeyword(latestCommit, 'noSmart');
  }
}
