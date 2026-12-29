---
title: "hardis:work:new - New User Story"
description: "Assisted menu to start working on a Salesforce User Story, streamlining the setup of your development environment."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:work:new

## Description


## Command Behavior

**Assisted menu to start working on a Salesforce User Story, streamlining the setup of your development environment.**

[![](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/new-user-story-2026.gif)](https://www.youtube.com/watch?v=58OPSy40nNA)

This command guides you through the process of preparing your local environment and a Salesforce org for a new development or configuration based User Story. It automates several steps, ensuring consistency and adherence to project standards.

Key features include:

- **Git Branch Management:** Creates a new Git branch with a formatted name based on your User Story details, based on the latest version of the target branch. The new branch is created from `origin/<target>` instead of checking out the target branch locally, so it works even when the target branch is already checked out in another git worktree. Branch naming conventions can be customized via the `branchPrefixChoices` property in `.sfdx-hardis.yml`. A new User Story never reuses an existing branch: if a branch with the same name already exists, locally or on the remote, the command says so and asks for another name (in `--agent` mode or in CI, where nobody can answer, it adds a number suffix instead: `-2`, `-3`...). When the remote cannot be reached, only the branches of the last fetch are checked, with a warning.

- **Org Provisioning & Initialization:** Facilitates the creation and initialization of either a scratch org or a source-tracked sandbox. The configuration for org initialization (e.g., package installation, source push, permission set assignments, Apex script execution, data loading) can be defined in `config/.sfdx-hardis.yml
- **Project-Specific Configuration:** Supports defining multiple target branches (`availableTargetBranches`) and projects (`availableProjects`) in `.sfdx-hardis.yml`, allowing for tailored User Stories workflows.

- **User Story Name Validation:** Enforces User Story name formatting using `newTaskNameRegex` and provides examples via `newTaskNameRegexExample`. The regex is applied to the name as you type it, so a pattern such as `^MYPROJECT-[0-9]+ .*` can require spaces. Once validated, the name is converted into a git-compatible branch name, where spaces and special characters become `-`.

- **Shared Development Sandboxes:** Accounts for scenarios with shared development sandboxes, adjusting prompts to prevent accidental overwrites.
- **Sandbox initialization:** The command never initializes a selected sandbox. Run [hardis:org:init](https://sfdx-hardis.cloudity.com/hardis/org/init/) to run the org initialization steps on it. A new scratch org, or one taken from the pool, gets them when it is created.

- **Development orgs list:** The selected or created org is registered in the [development orgs](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/) list of the project: you become one of its users (its owner when it is new), with the User Story branch and its target branch. When the org is already registered for another target branch, a warning says so and the registered one stays. Without a git provider token, the command only says it could not register the org.
- **Default org:** The org you start the User Story in becomes the default org of the project folder (`sf config set target-org`), so [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/) and the other commands use it. Your other projects keep theirs, and so does another git worktree of the same project.
- **Developer sandbox metadata:** The metadata of an existing sandbox is not updated by this command. To bring into it what the team merged in the target branch, use [hardis:work:backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/) (the Backpromote panel in VS Code).

- **Agent Mode (`--agent`):** Enables a fully non-interactive execution path for AI agents and automation. In this mode, all required decisions must be provided as flags and are validated at command start with explicit error messages listing missing inputs and available options.

### Agent Mode Invocation

Use `--agent` to disable all prompts. Typical usage:

`sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --branch-prefix feature`

Required in agent mode:

- `--task-name`
- `--target-branch`

Optional in agent mode:

- `--branch-prefix` (must be one of configured `branchPrefixChoices` values, usually `feature`, `fix`, or `retrofit`)
- `--org-type` (`scratch`, `sandbox`, `currentOrg` or `noOrg`: `scratch` and `sandbox` must be allowed by `allowedOrgTypes`)
- `--dev-org`: the org to work in, chosen by its role instead of its username. It cannot be used with `--target-org` or `--org-type`:
  - `auto`: the default org of the target branch in the [development orgs](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/) list
  - `new-scratch`: a new scratch org, when `allowedOrgTypes` allows scratch orgs
  - `new-or-reuse-scratch`: one of your scratch orgs that is free, otherwise a new one. A scratch org is free when you own it, it targets the same branch, this computer is logged in to it, it has more than a day left, it has no tag and is not the default org, and the User Stories started in it (at least one) are all merged
  - any other value: the org of the target branch that has this tag

In `--agent` mode, the org type is the value of `--org-type`, otherwise the first value of `allowedOrgTypes`, otherwise `currentOrg`. A sandbox cannot be chosen or created without a prompt, so `sandbox` works in the `--target-org` org, like `currentOrg`: both need a target org, passed with `--target-org` or set as the default org (`sf config set target-org`). A step that would still need a prompt stops the command with an error instead of waiting for an answer.

The org of `--dev-org` is found before anything is created. The command stops when no org matches, when several orgs have the tag, or when this computer is not logged in to the org: it never works in another org instead. The default orgs and the tags are set with [hardis:project:dev-org:register](https://sfdx-hardis.cloudity.com/hardis/project/dev-org/register/).

Without `--agent`, `--org-type` skips the org type prompt, and `--dev-org` all the org prompts.

With `--json`, the result holds `branch`, `targetBranch` and `org` (`username` and `instanceUrl`, null without an org).

In `--agent` mode, the command also computes automatically:

- branch prefix: value provided by `--branch-prefix`, otherwise first configured branch prefix choice, fallback `feature`
- scratch mode: always create a new scratch org
- branch name: when a branch with the same name already exists, locally or on the remote, a number suffix (`-2`, `-3`...) is added, and a warning names the branch created

In `--agent` mode, the command intentionally skips:

- sandbox initialization
- updating default target branch in user config

In `--agent` mode, opening org in browser is optional via `--open-org`.

Advanced instructions are available in the [Create New User Story documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-create-new-user-story/).

<details markdown="1">
<summary>Technical explanations</summary>

The command's logic orchestrates various underlying processes:

- **Git Operations:** Utilizes `checkGitClean` and `createWorkBranchFromTarget` to manage Git repository state and branches. `createWorkBranchFromTarget` fetches `origin/<target>` and creates the new branch from it (falling back to the local target ref), refuses a branch that already exists (`workBranchExists` checks the local branches and `git ls-remote --heads origin`, and drops a stale remote-tracking ref of a branch deleted on the remote), and fails with a clear message if it is checked out in another git worktree.
- **Interactive Prompts:** Leverages the `prompts` library to gather user input for User Story type, source types, and User Story names.
- **Configuration Management:** Reads and applies project-specific configurations from `.sfdx-hardis.yml` using `getConfig` and `setConfig- **Org Initialization Utilities:** Calls a suite of utility functions for org setup, including `makeSureOrgIsConnected- **Salesforce CLI Interaction:** Executes Salesforce CLI commands (e.g., `sf config set target-org`, `sf org open`) via `execCommand` and `execSfdxJson- **Dynamic Org Selection:** Presents choices for scratch orgs or sandboxes based on project configuration and existing orgs, dynamically calling `ScratchCreate.run` or `SandboxCreate.run` as needed. A scratch org that a major branch deploys to is never offered for reuse.
- **WebSocket Communication:** Sends refresh status messages via `WebSocketClient.sendRefreshStatusMessage()` to update connected VS Code clients.
</details>

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course runs this command, click by click, on an org of your own, in these labs:

- [Lab 1.3 - Start a User Story on its own Git branch](https://sfdx-hardis-training.cloudity.com/en/level-1-contributor-basics/1-3-start-a-user-story-on-a-git-branch/)
- [Lab 1.7 - Capstone: deliver a User Story on your own](https://sfdx-hardis-training.cloudity.com/en/level-1-contributor-basics/1-7-capstone-deliver-a-user-story-on-your-own/)
- [Lab 2.2 - Fix a deployment error caused by a missing dependency](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-2-fix-a-missing-dependency-deployment-error/)
- [Lab 2.9 - Capstone: deliver a User Story that has it all](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-9-capstone-deliver-a-user-story-that-has-it-all/)
- [Lab 3.1 - Configure the CI/CD pipeline up to production](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-1-configure-the-pipeline-up-to-production/)
- [Lab 3.7 - Production is broken: hotfix and retrofit](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-7-hotfix-and-retrofit/)
- [Lab 3.10 - Promote a subset with promotion branches](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-10-promote-a-subset-with-promotion-branches/)

<!-- training-links:end -->


## Screenshots

![Pick the type of User Story, it gives the prefix of the branch](../../assets/images/commands/work/new-1.webp)

_Pick the type of User Story, it gives the prefix of the branch_

![Choose where the User Story will be built](../../assets/images/commands/work/new-2.webp)

_Choose where the User Story will be built_

![A new User Story branch created from integration, with the developer sandbox it will be built in](../../assets/images/commands/work/new.webp)

_A new User Story branch created from integration, with the developer sandbox it will be built in_

## Parameters

| Name                  |  Type   | Description                                                                                                                                                                                                                 | Default | Required |                   Options                    |
|:----------------------|:-------:|:----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:--------------------------------------------:|
| agent                 | boolean | Run in non-interactive mode for agents and automation                                                                                                                                                                       |         |          |                                              |
| branch-prefix         | option  | Branch prefix to use (must be in configured branchPrefixChoices, e.g. feature, fix, retrofit)                                                                                                                               |         |          |                                              |
| debug<br/>-d          | boolean | Activate debug mode (more logs)                                                                                                                                                                                             |         |          |                                              |
| dev-org               | option  | Org to work in: auto (default org of the target branch in the development orgs list), new-scratch, new-or-reuse-scratch, or a tag of the development orgs list                                                              |         |          |                                              |
| flags-dir             | option  | Import flag values from a directory.                                                                                                                                                                                        |         |          |                                              |
| json                  | boolean | Format output as json.                                                                                                                                                                                                      |         |          |                                              |
| open-org              | boolean | Open the selected org in browser                                                                                                                                                                                            |         |          |                                              |
| org-type              | option  | Type of org to work in, instead of the org type prompt. scratch and sandbox must be allowed by allowedOrgTypes, currentOrg needs a target org (--target-org or the default org). In --agent mode, sandbox works in that org |         |          | sandbox<br/>scratch<br/>currentOrg<br/>noOrg |
| skipauth              | boolean | Skip authentication check when a default username is required                                                                                                                                                               |         |          |                                              |
| target-branch         | option  | Target branch to branch from                                                                                                                                                                                                |         |          |                                              |
| target-dev-hub<br/>-v | option  | Username or alias of the Dev Hub org.                                                                                                                                                                                       |         |          |                                              |
| target-org<br/>-o     | option  | Username or alias of the target org.                                                                                                                                                                                        |         |          |                                              |
| task-name             | option  | Task name used in created branch name                                                                                                                                                                                       |         |          |                                              |
| websocket             | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                                                                                                                                   |         |          |                                              |

## Examples

```shell
$ sf hardis:work:new
```

```shell
$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration
```

```shell
$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --branch-prefix retrofit
```

```shell
$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --org-type sandbox --target-org my-dev-sandbox
```

```shell
$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --dev-org auto
```

```shell
$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --dev-org new-or-reuse-scratch
```


