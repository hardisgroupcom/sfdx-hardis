---
title: "hardis:project:dev-org:register - Register a development org"
description: "Registers a developer sandbox or a scratch org in the development orgs list of the project, or changes its target branch, owner, users and tags, and makes it the default org of its target branch."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:dev-org:register

## Description


## Command Behavior

**Registers a developer sandbox or a scratch org in the development orgs list of the project, or changes its target branch, owner, users and tags, and makes it the default org of its target branch.**

The list lives in a "Development Orgs Dashboard" of the git provider (an issue, an Azure DevOps work item, or a dedicated Pull Request on Bitbucket). It tells the owner of each org when Pull Requests were merged into its target branch since its last [backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/). See [hardis:project:dev-org:list](https://sfdx-hardis.cloudity.com/hardis/project/dev-org/list/).

sfdx-hardis registers an org on its own when a developer starts a User Story in it ([hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/)), saves it ([hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/)), runs a backpromote, or creates a sandbox with [hardis:org:create](https://sfdx-hardis.cloudity.com/hardis/org/create/). This command is for the release manager who creates a sandbox and assigns it, or who fixes an entry:

- `--target-org` registers an org you are connected to. Without it, the command asks which one (the default org in agent mode and in CI);
- `--org-id` edits a registered org without connecting to it;
- `--target-branch` sets the only target branch of the org;
- `--owner` sets the owner, `--users` replaces the users, `--add-user` and `--remove-user` change them one at a time. A person is written `Name <email>`, or a bare email whose name is what comes before the @. In interactive mode, a person that cannot be read asks the question again;
- `--default` makes the org the default one of its target branch, for the whole team, in place of the previous one. `--no-default` takes it back. An org that moves to another target branch is not a default org anymore;
- `--tags` replaces the tags, `--add-tag` and `--remove-tag` change them. A tag is made of letters, digits, `-`, `_` and `.`, whatever the case. `auto`, `new-scratch` and `new-or-reuse-scratch` are reserved. When the project defines its tags in `devOrgsTags` (`config/.sfdx-hardis.yml`), any other tag is refused.

The default org and the tags are what a coding agent finds its org by: see `--dev-org` of [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/), and `--default` and `--tag` of [hardis:project:dev-org:list](https://sfdx-hardis.cloudity.com/hardis/project/dev-org/list/). Both are asked in interactive mode, unless their flags are used.

A production org, or the org of a major branch, is never registered. A sandbox registered under a new org id with the name of a registered one is a refreshed sandbox: it replaces the old entry, as a new sandbox. It only keeps the tags, and stays the default org when its target branch is the same.

Read more in the [Development orgs](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/) documentation.

<details markdown="1">
<summary>Technical explanations</summary>

- The org is identified by its org id. Its name is the sandbox name read from its instance URL, or the alias of a scratch org.
- The new comment of the org is written before the old one is deleted: a delete that fails (a comment written by another account) loses nothing, the newest comment is the one that counts.
- The dashboard is created at the first registration. Its body is rebuilt from the comments at every write.
- Requires a git provider token (`GITHUB_TOKEN`, `CI_SFDX_HARDIS_GITLAB_TOKEN`, `SYSTEM_ACCESSTOKEN` or `CI_SFDX_HARDIS_BITBUCKET_TOKEN`).
- With `--json`, `devOrg` holds the registered entry, `created` says whether it is new and `dashboardUrl` links the dashboard.
</details>

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:dev-org:register --agent --target-org my-dev-sandbox --target-branch integration --owner "Jane Doe <jane.doe@example.com>"
```

In agent mode, nothing is asked: the target branch is `--target-branch`, else the registered one, else `developmentBranch`; the owner of a new entry is `--owner`, else the git user of the checkout; the users only change with `--users`, `--add-user` or `--remove-user`, the tags with `--tags`, `--add-tag` or `--remove-tag`.


## Screenshots

![Name the owner, who is told when the org needs a backpromote](../../../assets/images/commands/project/dev-org/register-1.webp)

_Name the owner, who is told when the org needs a backpromote_

![Choose whether the org is the default one of its target branch](../../../assets/images/commands/project/dev-org/register-2.webp)

_Choose whether the org is the default one of its target branch_

![The sandbox victordev registered in the development orgs list for the integration branch](../../../assets/images/commands/project/dev-org/register.webp)

_The sandbox victordev registered in the development orgs list for the integration branch_

## Parameters

| Name              |  Type   | Description                                                                                                | Default | Required | Options |
|:------------------|:-------:|:-----------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| add-tag           | option  | Adds a tag, or several comma-separated ones                                                                |         |          |         |
| add-user          | option  | Adds one user ("Name <email>" or an email)                                                                 |         |          |         |
| agent             | boolean | Run in non-interactive mode for agents and automation                                                      |         |          |         |
| debug<br/>-d      | boolean | Activate debug mode (more logs)                                                                            |         |          |         |
| default           | boolean | Make the org the default one of its target branch, for the whole team (--no-default takes it back)         |         |          |         |
| flags-dir         | option  | Import flag values from a directory.                                                                       |         |          |         |
| json              | boolean | Format output as json.                                                                                     |         |          |         |
| org-id            | option  | Org id of a registered org to edit, without connecting to it                                               |         |          |         |
| owner             | option  | Owner of the org: "Name <email>" or an email                                                               |         |          |         |
| remove-tag        | option  | Removes a tag, or several comma-separated ones                                                             |         |          |         |
| remove-user       | option  | Removes the user with this email                                                                           |         |          |         |
| skipauth          | boolean | Skip authentication check when a default username is required                                              |         |          |         |
| tags              | option  | Tags of the org, comma-separated, among devOrgsTags when the project defines it. Replaces the current tags |         |          |         |
| target-branch     | option  | The major branch the org targets                                                                           |         |          |         |
| target-org<br/>-o | option  | Username or alias of the target org.                                                                       |         |          |         |
| users             | option  | Users of the org, comma-separated ("Name <email>" or emails). Replaces the current users                   |         |          |         |
| websocket         | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                  |         |          |         |

## Examples

```shell
$ sf hardis:project:dev-org:register
```

```shell
$ sf hardis:project:dev-org:register --target-org my-dev-sandbox --target-branch integration --owner "Jane Doe <jane.doe@example.com>"
```

```shell
$ sf hardis:project:dev-org:register --org-id 00D000000000001AAA --add-user "John Smith <john.smith@example.com>"
```

```shell
$ sf hardis:project:dev-org:register --org-id 00D000000000001AAA --default --add-tag agentforce
```

```shell
$ sf hardis:project:dev-org:register --agent --target-org my-dev-sandbox --target-branch integration
```


