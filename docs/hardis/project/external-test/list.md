---
title: "hardis:project:external-test:list - List external tests"
description: "Lists the external tests that apply to a Pull Request, or to a target branch."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:external-test:list

## Description


## Command Behavior

**Lists the external tests that apply to a Pull Request, or to a target branch.**

External tests are tests run by a test tool outside Salesforce (TestZeus, Xray, Azure DevOps Test Plans, a command of your own). They must be green before a deployment (`externalTestsPreDeploy`), or they are started after a deployment (`externalTestsPostDeploy`). They are declared in `.sfdx-hardis.yml`, in the config of a branch, and in the `scripts/actions/.sfdx-hardis.<PR>.yml` file of a Pull Request, and the three levels add up.

- With `--pr`, the external tests of the project, of the target branch of the Pull Request and of the Pull Request itself.
- With `--target-branch` and no Pull Request, the external tests of the project and of that branch.
- Without either, the Pull Request of the current branch, or the external tests of the current branch.
- An external test may only use a test tool declared in `externalTestProviders` of the project config: `--json` returns them in `providers`, each with `gateFields`: the fields of an external test of that tool for each phase, in the order the VS Code editor shows them (the settings of the tool included), `null` when the tool cannot be used in that phase.
- Nothing is read from the test tools: see [hardis:project:external-test:check](https://sfdx-hardis.cloudity.com/hardis/project/external-test/check/) for the results.

See [External tests](https://sfdx-hardis.cloudity.com/salesforce-devops-external-tests/).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:external-test:list --agent --pr 123 --json
```

No flag is required: without `--pr` the command uses the Pull Request of the current branch, or the current branch itself.

<details markdown="1">
<summary>Technical explanations</summary>

- External tests are read in order: project config, branch config file of the target branch, then the Pull Request config (`scripts/actions/.sfdx-hardis.<PR>.yml`, or a YAML block of its description).
- An `externalTestUsername` written in a Pull Request config applies to the external tests of that Pull Request only.
- With `--json`, the result holds `preDeploy` and `postDeploy`: the external test definitions, each with its `origin` (project, branch, pull-request), `pullRequestId` and `canRun` (its tool can start its tests, not only read their results).
- A git provider token is needed to read a Pull Request by number.
</details>


## Screenshots

![The external tests of Pull Request](../../../assets/images/commands/project/external-test/list.webp)

_The external tests of Pull Request_

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### External tests

One row per external test: its phase, its test tool, what it tests and where it was declared.

Files: `external-tests-*.csv`, `xls/external-tests-*.xlsx`

![External tests report in Excel](../../../assets/images/commands/project/external-test/list-report-external-tests.webp)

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
$ sf hardis:project:external-test:list
```

```shell
$ sf hardis:project:external-test:list --pr 123
```

```shell
$ sf hardis:project:external-test:list --target-branch uat
```

```shell
$ sf hardis:project:external-test:list --agent --pr 123 --json
```


