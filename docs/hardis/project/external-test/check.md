---
title: "hardis:project:external-test:check - Check external tests"
description: "Reads the latest results of the external tests of a Pull Request, or of a branch, from the test tools."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:external-test:check

## Description


## Command Behavior

**Reads the latest results of the external tests of a Pull Request, or of a branch, from the test tools.**

Nothing is started: this is the status a validation job would see now. Outside CI/CD, an external test whose test tool is not connected is `unknown`, never blocking, with how to connect the tool.

- With `--pr` (or the Pull Request of the current branch):
  - the pre-deployment external tests are read on the org of the source branch, and the result says which ones would block its validation;
  - the post-deployment external tests are read on the org of the target branch: the tests started by the latest deployments there.
- With `--branch`, the external tests that name their tests (suites, or a written list of tickets) are read on the org of that branch: the pre-deployment external tests of its next steps (`mergeTargets` of its branch config), and its own post-deployment external tests. The VS Code DevOps Pipeline shows it on the branch.
- An external test whose results only come from running its tests (a generic command with no `checkCommand`) is skipped: use [hardis:project:external-test:run](https://sfdx-hardis.cloudity.com/hardis/project/external-test/run/).
- `--id` limits the check to some external tests, by id.
- An external test whose tests are linked to tickets uses the tickets found in the title, description and branch name of the Pull Request.
- With a Pull Request, the results are kept in its **External tests** comment, one column per org: the runs a deployment only started are read again from the tool and their final results replace them, and the pre-deployment results of an open Pull Request are recorded. Release notes read them there.

See [External tests](https://sfdx-hardis.cloudity.com/salesforce-devops-external-tests/).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:external-test:check --agent --pr 123 --json
```

No flag is required: without `--pr` nor `--branch` the command uses the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- Each external test is evaluated in check mode, whatever its `mode`: the provider reads the latest run of each test on the environment of the org (`externalTestEnvironment` of the branch config, or the `environment` of the external test, or the branch name).
- No credential of an org is sent to a test tool: the tool keeps its own.
- The blocking rule is the one of a validation job: a failed, missing or still running result blocks, unless the external test has `allowFailure: true` or the Pull Request is a draft.
- The command always ends with exit code 0: with `--json`, `preDeploy` and `postDeploy` hold one result per external test (`status`, `blocking`, `tests`, `runs` with links), `blocking` counts the blocking ones, and `recorded` holds the results the Pull Request comment keeps (one per external test, phase and org, with the tests the tool ran: name, status, suite or ticket, link, duration).
- A started run is replaced only when the tool reports it passed or failed, and not with a run that finished before it was started.
</details>


## Screenshots

![The latest results of the external tests of Pull Request](../../../assets/images/commands/project/external-test/check.webp)

_The latest results of the external tests of Pull Request_

- **(1)** A test failed on the integration org, so the validation of the Pull Request would stop
- **(2)** The suite never ran on the integration org

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### External test results

One row per external test: its environment, its status, how many tests passed or failed, and a link to the run in the test tool.

Files: `external-test-results-*.csv`, `xls/external-test-results-*.xlsx`

![External test results report in Excel](../../../assets/images/commands/project/external-test/check-report-external-test-results.webp)

## Parameters

| Name         |  Type   | Description                                                       | Default | Required | Options |
|:-------------|:-------:|:------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent        | boolean | Run in non-interactive mode for agents and automation             |         |          |         |
| branch       | option  | Branch whose org is checked, without a Pull Request               |         |          |         |
| debug<br/>-d | boolean | Activate debug mode (more logs)                                   |         |          |         |
| flags-dir    | option  | Import flag values from a directory.                              |         |          |         |
| id           | option  | Comma-separated ids of the external tests to check (default: all) |         |          |         |
| json         | boolean | Format output as json.                                            |         |          |         |
| pr           | option  | Number of the Pull Request                                        |         |          |         |
| skipauth     | boolean | Skip authentication check when a default username is required     |         |          |         |
| websocket    | option  | Websocket host:port for VsCode SFDX Hardis UI integration         |         |          |         |

## Examples

```shell
$ sf hardis:project:external-test:check
```

```shell
$ sf hardis:project:external-test:check --pr 123
```

```shell
$ sf hardis:project:external-test:check --branch integration
```

```shell
$ sf hardis:project:external-test:check --agent --pr 123 --json
```


