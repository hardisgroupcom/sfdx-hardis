---
title: "hardis:project:test-run:list - List test run gates"
description: "Lists the test run gates that apply to a Pull Request, or to a target branch."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:test-run:list

## Description


## Command Behavior

**Lists the test run gates that apply to a Pull Request, or to a target branch.**

Test run gates check that external tests are green before a deployment (`testRunsPreDeploy`), or start external tests after a deployment (`testRunsPostDeploy`). They are declared in `.sfdx-hardis.yml`, in the config of a branch, and in the `scripts/actions/.sfdx-hardis.<PR>.yml` file of a Pull Request, and the three levels add up.

- With `--pr`, the gates of the project, of the target branch of the Pull Request and of the Pull Request itself.
- With `--target-branch` and no Pull Request, the gates of the project and of that branch.
- Without either, the Pull Request of the current branch, or the gates of the current branch.
- A gate may only use a test tool declared in `testRunProviders` of the project config: `--json` returns them in `providers`.
- Nothing is read from the test tools: see [hardis:project:test-run:check](https://sfdx-hardis.cloudity.com/hardis/project/test-run/check/) for the results.

See [Test run gates](https://sfdx-hardis.cloudity.com/salesforce-devops-test-runs/).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:test-run:list --agent --pr 123 --json
```

No flag is required: without `--pr` the command uses the Pull Request of the current branch, or the current branch itself.

<details markdown="1">
<summary>Technical explanations</summary>

- Gates are read in order: project config, branch config file of the target branch, then the Pull Request config (`scripts/actions/.sfdx-hardis.<PR>.yml`, or a YAML block of its description).
- A `testUsername` written in a Pull Request config applies to the gates of that Pull Request only.
- With `--json`, the result holds `preDeploy` and `postDeploy`: the gate definitions, each with its `origin` (project, branch, pull-request) and `pullRequestId`.
- A git provider token is needed to read a Pull Request by number.
</details>


## Screenshots

![The test run gates of Pull Request](../../../assets/images/commands/project/test-run/list.webp)

_The test run gates of Pull Request_

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### Test run gates

One row per test run gate: its phase, its test tool, what it tests and where it was declared.

Files: `test-run-gates-*.csv`, `xls/test-run-gates-*.xlsx`

![Test run gates report in Excel](../../../assets/images/commands/project/test-run/list-report-test-run-gates.webp)

## Parameters

| Name          |  Type   | Description                                                   | Default | Required | Options |
|:--------------|:-------:|:--------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent         | boolean | Run in non-interactive mode for agents and automation         |         |          |         |
| debug<br/>-d  | boolean | Activate debug mode (more logs)                               |         |          |         |
| flags-dir     | option  | Import flag values from a directory.                          |         |          |         |
| json          | boolean | Format output as json.                                        |         |          |         |
| pr            | option  | Number of the Pull Request                                    |         |          |         |
| skipauth      | boolean | Skip authentication check when a default username is required |         |          |         |
| target-branch | option  | Target branch, when there is no Pull Request                  |         |          |         |
| websocket     | option  | Websocket host:port for VsCode SFDX Hardis UI integration     |         |          |         |

## Examples

```shell
$ sf hardis:project:test-run:list
```

```shell
$ sf hardis:project:test-run:list --pr 123
```

```shell
$ sf hardis:project:test-run:list --target-branch uat
```

```shell
$ sf hardis:project:test-run:list --agent --pr 123 --json
```


