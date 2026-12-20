---
title: "hardis:project:deploy:start"
description: "sfdx-hardis wrapper for sf project deploy start that displays tips to solve deployment errors."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:deploy:start

## Description

sfdx-hardis wrapper for **sf project deploy start** that displays tips to solve deployment errors.

Use **--json** for structured results.

## Command Behavior

By default, Hardis reserves a local slot for the target org, submits the job and waits for the final report. **--wait** defaults to 33 minutes and requires at least 1 minute.

If the wait expires, Hardis exits with code 69 and the job ID. A timeout or Ctrl+C after submission leaves the slot reserved. Salesforce can keep working, and Hardis blocks new tracked deployments to the same org, even through another alias sharing the same local state.

Use **--async** instead of **--wait 0** to return the job ID immediately after submission. You can work on another org while Salesforce runs the job. No background process waits for Salesforce.
If source tracking finds no changes, the command returns **Nothing to deploy** with no job ID. There is nothing to resume.
An empty explicit selection still fails, even with **--ignore-conflicts**.

Once Hardis has saved the job ID, run the same command with **--resume** in the same directory, with the same target org and CI context. Each call checks once without resubmitting. Repeat until the job finishes.
Only a final result triggers completion events, reports and post-deployment processing. Keep the default synchronous mode for a blocking CI gate.

```sh
sf hardis:project:deploy:start --target-org myOrg --manifest manifest/package.xml --dry-run --async --json
sf hardis:project:deploy:start --target-org myOrg --resume --json
```

With **--async** or **--resume**, read **result.deployId**, **result.deployStatus** and **result.done**. An exit code of zero with **done=false** means the request is pending.
In foreground **--json** mode, a successful job returns its ID in **result.outputstring.result.id**. A terminal deployment failure returns **result.deployId** and diagnostic text in **result.outputstring**.
With a saved deployment ID, you can add **--job-id** to **--resume** to confirm it. If Hardis did not save the ID, compare Deployment Status in the target org with your local records manually. Do not supply an ID, remove the lock or resubmit.
[Concurrency and recovery](https://sfdx-hardis.cloudity.com/async-jobs/)

[![Assisted solving of Salesforce deployments errors](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/article-deployment-errors.jpg)](https://nicolas.vuillamy.fr/assisted-solving-of-salesforce-deployments-errors-47f3666a9ed0)

[See documentation of Salesforce command](https://developer.salesforce.com/docs/atlas.en-us.sfdx_cli_reference.meta/sfdx_cli_reference/cli_reference_project_commands_unified.htm#cli_reference_project_deploy_start_unified)

### Deployment pre or post commands

You can define command lines to run before or after a deployment, with parameters:

- **id**: Unique Id for the command
- **label**: Human readable label for the command
- **allowFailure**: If defined to "true", a failure of this action does not make the deployment job fail
- **context**: Defines the context where the command will be run. Can be **all** (default), **check-deployment-only** or **process-deployment-only**
- **runOnlyOnceByOrg**: If set to true (default), the action runs only once per target org - subsequent deployments skip it. State is tracked in the "Deployment Actions" PR comment.

Post-deployment actions are never run when the metadata deployment failed: they are reported as `not run` and are proposed again during the next successful deployment.

After every action runs, its result (✅ success, ❌ failed, 👋 manual) is recorded in a dedicated **"Deployment Actions"** PR comment - ordered by org (integration → uat → preprod → prod) - regardless of `runOnlyOnceByOrg`.

When several Pull Requests of the same deployment carry an identical action (same type, phase, user and parameters), it runs once and the other Pull Requests record it as done: see [Identical actions run once](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#identical-actions-run-once).

If the commands are not the same depending on the target org, you can define them into **config/branches/.sfdx-hardis-BRANCHNAME.yml** instead of root **config/.sfdx-hardis.yml**

You can also keep a single definition and restrict it with `includeTargetBranches` or `excludeTargetBranches` (use `dev-sandboxes` for developer sandboxes).

Example:

```yaml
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
```

### Plugin events

Before anything reads the local sources, the installed sf plugins that listen to `sfdx-hardis:validation-start` (validation) or `sfdx-hardis:deployment-start` (deployment) are called, so they can prepare the sources (for example recompose decomposed metadata).

As soon as Salesforce returns the result of the deployment, the installed sf plugins that listen to `sfdx-hardis:deployment-done` (`sfdx-hardis:validation-done` with `--dry-run`) receive it, with the path of the Apex code coverage file, before the code coverage check. [More info](https://sfdx-hardis.cloudity.com/sfdx-hardis-plugins/#react-to-sfdx-hardis-events)

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:deploy:start --agent
```

In agent mode, all interactive prompts are skipped and default values are used.



## Screenshots

![The Helios sources deployed with sf project deploy start, with the deployment actions and Pull Request comments of sfdx-hardis around it](../../../assets/images/commands/project/deploy/start.webp)

_The Helios sources deployed with sf project deploy start, with the deployment actions and Pull Request comments of sfdx-hardis around it_

## Parameters

| Name                     |  Type   | Description                                                                                                  | Default | Required | Options |
|:-------------------------|:-------:|:-------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent                    | boolean | Run in non-interactive mode for agents and automation                                                        |         |          |         |
| api-version<br/>-a       | option  | api-version                                                                                                  |         |          |         |
| async                    | boolean | Submit once and return the job ID without waiting                                                            |         |          |         |
| coverage-formatters      | option  | coverage-formatters                                                                                          |         |          |         |
| debug                    | boolean | debug                                                                                                        |         |          |         |
| dry-run                  | boolean | dry-run                                                                                                      |         |          |         |
| flags-dir                | option  | Import flag values from a directory.                                                                         |         |          |         |
| ignore-conflicts<br/>-c  | boolean | ignore-conflicts                                                                                             |         |          |         |
| ignore-errors<br/>-r     | boolean | ignore-errors                                                                                                |         |          |         |
| ignore-warnings<br/>-g   | boolean | ignore-warnings                                                                                              |         |          |         |
| job-id                   | option  | Confirm the saved ID of the pending job                                                                      |         |          |         |
| json                     | boolean | Format output as json.                                                                                       |         |          |         |
| junit                    | boolean | junit                                                                                                        |         |          |         |
| manifest<br/>-x          | option  | manifest                                                                                                     |         |          |         |
| metadata<br/>-m          | option  | metadata                                                                                                     |         |          |         |
| metadata-dir             | option  | metadata-dir                                                                                                 |         |          |         |
| post-destructive-changes | option  | post-destructive-changes                                                                                     |         |          |         |
| pre-destructive-changes  | option  | pre-destructive-changes                                                                                      |         |          |         |
| purge-on-delete          | boolean | purge-on-delete                                                                                              |         |          |         |
| results-dir              | option  | results-dir                                                                                                  |         |          |         |
| resume                   | boolean | Check the pending job once and finish it when Salesforce has a final result                                  |         |          |         |
| single-package           | boolean | single-package                                                                                               |         |          |         |
| skipauth                 | boolean | Skip authentication check when a default username is required                                                |         |          |         |
| source-dir<br/>-d        | option  | source-dir                                                                                                   |         |          |         |
| target-org<br/>-o        | option  | Username or alias of the target org. Not required if the `target-org` configuration variable is already set. |         |   true   |         |
| test-level               | option  | test-level                                                                                                   |         |          |         |
| tests                    | option  | tests                                                                                                        |         |          |         |
| wait<br/>-w              | option  | wait                                                                                                         |   33    |          |         |
| websocket                | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                    |         |          |         |

## Examples


