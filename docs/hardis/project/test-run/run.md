---
title: "hardis:project:test-run:run - Run a test run gate"
description: "Runs the tests of one test run gate of a Pull Request now, in its test tool."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:test-run:run

## Description


## Command Behavior

**Runs the tests of one test run gate of a Pull Request now, in its test tool.**

- A pre-deployment gate runs its tests on the org of the source branch of the Pull Request and waits for their results, even when its `mode` is `check`: use it when its latest results are red or missing.
- A post-deployment gate starts its tests on the org of the target branch and does not wait for them.
- Without `--gate`, the command asks which gate to run.
- Only providers that can start tests can run (TestZeus, generic command). Xray and Azure DevOps Test Plans only store results.

See [Test run gates](https://sfdx-hardis.cloudity.com/salesforce-devops-test-runs/).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:test-run:run --agent --pr 123 --gate e2e-tickets --json
```

Required in agent mode: `--gate`. Without `--pr`, the Pull Request of the current branch.

<details markdown="1">
<summary>Technical explanations</summary>

- The gate is found among the pre-deployment gates, then the post-deployment gates, of the project, of the target branch and of the Pull Request.
- No credential of an org is sent to a test tool: the gate only names the environment of the tool, which holds its own.
- A pre-deployment gate waits at most `timeoutMinutes` (default 60).
- With `--json`, `result` holds the result of the gate: `status`, `tests`, and `runs` with their links in the test tool.
</details>


## Screenshots

![Pick the gate whose tests run now](../../../assets/images/commands/project/test-run/run-1.webp)

_Pick the gate whose tests run now_

![The quote regression suite runs on the integration org, and the command waits for its result](../../../assets/images/commands/project/test-run/run.webp)

_The quote regression suite runs on the integration org, and the command waits for its result_

- **(1)** The result TestZeus returned

## Parameters

| Name         |  Type   | Description                                                   | Default | Required | Options |
|:-------------|:-------:|:--------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent        | boolean | Run in non-interactive mode for agents and automation         |         |          |         |
| debug<br/>-d | boolean | Activate debug mode (more logs)                               |         |          |         |
| flags-dir    | option  | Import flag values from a directory.                          |         |          |         |
| gate         | option  | Id of the gate to run                                         |         |          |         |
| json         | boolean | Format output as json.                                        |         |          |         |
| pr           | option  | Number of the Pull Request                                    |         |          |         |
| skipauth     | boolean | Skip authentication check when a default username is required |         |          |         |
| websocket    | option  | Websocket host:port for VsCode SFDX Hardis UI integration     |         |          |         |

## Examples

```shell
$ sf hardis:project:test-run:run
```

```shell
$ sf hardis:project:test-run:run --pr 123 --gate e2e-tickets
```

```shell
$ sf hardis:project:test-run:run --agent --pr 123 --gate e2e-tickets --json
```


