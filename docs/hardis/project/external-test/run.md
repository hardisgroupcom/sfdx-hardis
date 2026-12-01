---
title: "hardis:project:external-test:run - Run an external test"
description: "Runs one external test of a Pull Request, or of a branch, now, in its test tool."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:external-test:run

## Description


## Command Behavior

**Runs one external test of a Pull Request, or of a branch, now, in its test tool.**

- A pre-deployment external test runs its tests on the org of the source branch of the Pull Request and waits for their results, even when its `mode` is `check`: use it when its latest results are red or missing.
- A post-deployment external test starts its tests on the org of the target branch and does not wait for them.
- With `--branch`, a pre-deployment external test of the next steps of the branch whose tests run on the sources (generic command with `needsOrg: false`) runs on that branch, its source. The branch must be checked out: its sources are the working copy. The VS Code DevOps Pipeline offers it in the External tests tab of the branch.
- With a Pull Request, the result is kept in its **External tests** comment, in the column of its target branch: a started run is replaced by its final result when it is read again (check command, next validation, release notes).
- Without `--id`, the command asks which external test to run.
- Only providers that can start tests can run (TestZeus, generic command). Xray and Azure DevOps Test Plans only store results.

See [External tests](https://sfdx-hardis.cloudity.com/salesforce-devops-external-tests/).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:external-test:run --agent --pr 123 --id e2e-tickets --json
```

Required in agent mode: `--id`. Without `--pr` nor `--branch`, the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- The external test is found among the pre-deployment external tests, then the post-deployment ones, of the project, of the target branch and of the Pull Request.
- No credential of an org is sent to a test tool: the external test only names the environment of the tool, which holds its own.
- A pre-deployment external test waits at most `timeoutMinutes` (default 60).
- With `--json`, `result` holds the result of the external test: `status`, `tests`, and `runs` with their links in the test tool.
</details>


## Screenshots

![Pick the external test to run now](../../../assets/images/commands/project/external-test/run-1.webp)

_Pick the external test to run now_

![The quote regression suite runs on the integration org, and the command waits for its result](../../../assets/images/commands/project/external-test/run.webp)

_The quote regression suite runs on the integration org, and the command waits for its result_

- **(1)** The result TestZeus returned

## Parameters

| Name         |  Type   | Description                                                                 | Default | Required | Options |
|:-------------|:-------:|:----------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent        | boolean | Run in non-interactive mode for agents and automation                       |         |          |         |
| branch       | option  | Branch whose pre-deployment external test runs on its sources (checked out) |         |          |         |
| debug<br/>-d | boolean | Activate debug mode (more logs)                                             |         |          |         |
| flags-dir    | option  | Import flag values from a directory.                                        |         |          |         |
| id           | option  | Id of the external test to run                                              |         |          |         |
| json         | boolean | Format output as json.                                                      |         |          |         |
| pr           | option  | Number of the Pull Request                                                  |         |          |         |
| skipauth     | boolean | Skip authentication check when a default username is required               |         |          |         |
| websocket    | option  | Websocket host:port for VsCode SFDX Hardis UI integration                   |         |          |         |

## Examples

```shell
$ sf hardis:project:external-test:run
```

```shell
$ sf hardis:project:external-test:run --pr 123 --id e2e-tickets
```

```shell
$ sf hardis:project:external-test:run --agent --pr 123 --id e2e-tickets --json
```

```shell
$ sf hardis:project:external-test:run --agent --branch integration --id apex-aer
```


