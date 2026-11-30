---
title: "hardis:project:test-run:check - Check test run gates"
description: "Reads the latest results of the test run gates of a Pull Request, or of a branch, from the test tools."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:test-run:check

## Description


## Command Behavior

**Reads the latest results of the test run gates of a Pull Request, or of a branch, from the test tools.**

Nothing is started: this is the status a validation job would see now.

- With `--pr` (or the Pull Request of the current branch):
  - the pre-deployment gates are read on the org of the source branch, and the result says which ones would block its validation;
  - the post-deployment gates are read on the org of the target branch: the tests started by the latest deployments there.
- With `--branch`, the gates that name their tests (suites, or a written list of tickets) are read on the org of that branch: the pre-deployment gates of its next steps (`mergeTargets` of its branch config), and its own post-deployment gates. The VS Code DevOps Pipeline shows it on the branch.
- A gate whose results only come from running its tests (a generic command with no `checkCommand`) is skipped: use [hardis:project:test-run:run](https://sfdx-hardis.cloudity.com/hardis/project/test-run/run/).
- `--gate` limits the check to some gates.
- A gate whose tests are linked to tickets uses the tickets found in the title, description and branch name of the Pull Request.

See [Test run gates](https://sfdx-hardis.cloudity.com/salesforce-devops-test-runs/).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:test-run:check --agent --pr 123 --json
```

No flag is required: without `--pr` nor `--branch` the command uses the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- Each gate is evaluated in check mode, whatever its `mode`: the provider reads the latest run of each test on the environment of the org (`testRunEnvironment` of the branch config, or the `environment` of the gate, or the branch name).
- No credential of an org is sent to a test tool: the tool keeps its own.
- The blocking rule is the one of a validation job: a failed, missing or still running result blocks, unless the gate has `allowFailure: true` or the Pull Request is a draft.
- The command always ends with exit code 0: with `--json`, `preDeploy` and `postDeploy` hold one result per gate (`status`, `blocking`, `tests`, `runs` with links), and `blocking` counts the blocking ones.
</details>


## Screenshots

![The latest results of the test run gates of Pull Request](../../../assets/images/commands/project/test-run/check.webp)

_The latest results of the test run gates of Pull Request_

- **(1)** A test failed on the integration org, so the validation of the Pull Request would stop
- **(2)** The suite never ran on the integration org

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### Test run results

One row per test run gate: its environment, its status, how many tests passed or failed, and a link to the run in the test tool.

Files: `test-run-results-*.csv`, `xls/test-run-results-*.xlsx`

![Test run results report in Excel](../../../assets/images/commands/project/test-run/check-report-test-run-results.webp)

## Parameters

| Name         |  Type   | Description                                                   | Default | Required | Options |
|:-------------|:-------:|:--------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent        | boolean | Run in non-interactive mode for agents and automation         |         |          |         |
| branch       | option  | Branch whose org is checked, without a Pull Request           |         |          |         |
| debug<br/>-d | boolean | Activate debug mode (more logs)                               |         |          |         |
| flags-dir    | option  | Import flag values from a directory.                          |         |          |         |
| gate         | option  | Comma-separated ids of the gates to check (default: all)      |         |          |         |
| json         | boolean | Format output as json.                                        |         |          |         |
| pr           | option  | Number of the Pull Request                                    |         |          |         |
| skipauth     | boolean | Skip authentication check when a default username is required |         |          |         |
| websocket    | option  | Websocket host:port for VsCode SFDX Hardis UI integration     |         |          |         |

## Examples

```shell
$ sf hardis:project:test-run:check
```

```shell
$ sf hardis:project:test-run:check --pr 123
```

```shell
$ sf hardis:project:test-run:check --branch integration
```

```shell
$ sf hardis:project:test-run:check --agent --pr 123 --json
```


