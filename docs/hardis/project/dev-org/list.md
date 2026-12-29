---
title: "hardis:project:dev-org:list - List the development orgs"
description: "Lists the developer sandboxes and scratch orgs of the project, the major branch each of them targets, and how many Pull Requests were merged into that branch since the org last received a backpromote."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:dev-org:list

## Description


## Command Behavior

**Lists the developer sandboxes and scratch orgs of the project, the major branch each of them targets, and how many Pull Requests were merged into that branch since the org last received a backpromote.**

The list lives in a "Development Orgs Dashboard" of the git provider: an issue on GitHub and GitLab, a work item on Azure DevOps, a dedicated Pull Request on Bitbucket. sfdx-hardis fills it on its own: [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/), [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/), [hardis:work:backpromote](https://sfdx-hardis.cloudity.com/hardis/work/backpromote/) and [hardis:org:create](https://sfdx-hardis.cloudity.com/hardis/org/create/) register the org they work with, and a release manager registers or edits one with [hardis:project:dev-org:register](https://sfdx-hardis.cloudity.com/hardis/project/dev-org/register/).

For each org, the command shows:

- the target branch, the owner and the users;
- whether it is the default org of its target branch, for the whole team, and its tags. Both are set with [hardis:project:dev-org:register](https://sfdx-hardis.cloudity.com/hardis/project/dev-org/register/);
- whether this computer has a working login to it;
- the Pull Requests merged into the target branch since the last backpromote of the org from that branch, or since the org was registered. A Pull Request that only moves others (a major branch merged into the next one, a promotion) counts as one, with the Pull Requests it carries;
- the last backpromote and the last activity. An org with no activity for `devOrgsStaleDays` days (30 by default) is marked stale. Removing it stays a decision of the release manager.

The merged Pull Requests are listed again by the deployment job of a major branch after each merge. `--refresh` lists them again now, from the git provider.

Read more in the [Development orgs](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/) documentation.

<details markdown="1">
<summary>Technical explanations</summary>

- The dashboard holds one comment per org and one per target branch (the merged Pull Requests). The data of a comment is a base64url token, so no markup of the provider can alter it. The body of the dashboard is rebuilt from the comments at every write: never edit it by hand.
- The newest comment of an org is the one that counts, so a comment that its writer was not allowed to delete changes nothing. A removal is written as a comment too.
- A sandbox registered under a new org id with the name of a registered one is its refresh: it replaces the old entry, as a new sandbox that only keeps its tags and its default. An expired scratch org leaves the list.
- With `--default` or `--tag`, and in `--dev-org` of hardis:work:new, the comments written by somebody who cannot change the repository are ignored: anyone can comment an issue of a public repository.
- `isMine` is true when the git user of the checkout (`user.email`) is the owner or one of the users.
- The merged Pull Requests are read with the provider listing filtered on the merge date, from the oldest start date of the orgs of the branch, at most 180 days back.
- With `--json`, `devOrgs` holds `enabled`, `dashboardUrl`, `currentUser`, `staleDays`, `orgs` (`orgId`, `orgType`, `name`, `alias`, `instanceUrl`, `expirationDate`, `targetBranch`, `owner`, `users`, `featureBranches`, `registeredAt`, `lastActivityAt`, `lastBackpromote`, `tags`, `isDefault`, `username`, `connected`, `isMine`, `stale`, `startDate`, `behind`), `branches`, `warnings` and `allowedTags` (the `devOrgsTags` of the project, empty when any tag is accepted). `behind` is null until the merged Pull Requests of the target branch are listed from the start date of the org. `username` is the login to the org on this computer, to pass to `--target-org`: null when there is none. `connected` is false when there is no login, or when it does not work anymore. With `--skip-connection-check`, the logins are not tested and `connected` is null. `errorKind` is `noGitProvider` when no git provider token is available.
- The registry is on by default. `enableDevOrgsRegistry: false` turns it off.
</details>

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:dev-org:list --agent
```

The command asks nothing in any mode: `--agent` only states it. Use `--refresh` to list the merged Pull Requests again, `--target-branch`, `--default`, `--tag` and `--mine` to filter.

To find the org to work in, read the default org of the target branch, or the one with the tag you were given:

```sh
sf hardis:project:dev-org:list --agent --target-branch integration --default --json
sf hardis:project:dev-org:list --agent --target-branch integration --tag agentforce --json
```

When the list holds no org, or several, ask the user which one to use. When `connected` is false, ask the user to log in to `instanceUrl`: never work in another org instead.


## Screenshots

![The five development orgs of the Helios project, how many Pull Requests each one misses from its target branch, and the stale one](../../../assets/images/commands/project/dev-org/list.webp)

_The five development orgs of the Helios project, how many Pull Requests each one misses from its target branch, and the stale one_

## Parameters

| Name                  |  Type   | Description                                                                                                   | Default | Required | Options |
|:----------------------|:-------:|:--------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent                 | boolean | Run in non-interactive mode for agents and automation                                                         |         |          |         |
| debug<br/>-d          | boolean | Activate debug mode (more logs)                                                                               |         |          |         |
| default               | boolean | Only the default org of each target branch                                                                    |         |          |         |
| flags-dir             | option  | Import flag values from a directory.                                                                          |         |          |         |
| json                  | boolean | Format output as json.                                                                                        |         |          |         |
| mine                  | boolean | Only the orgs whose owner or users include the git user of the checkout                                       |         |          |         |
| refresh               | boolean | List again the Pull Requests merged into the target branches, from the git provider, and update the dashboard |         |          |         |
| skip-connection-check | boolean | Do not test the logins of this computer to the orgs: faster, but nothing says whether they still work         |         |          |         |
| skipauth              | boolean | Skip authentication check when a default username is required                                                 |         |          |         |
| tag                   | option  | Only the orgs that have this tag                                                                              |         |          |         |
| target-branch         | option  | Only the orgs that target this branch                                                                         |         |          |         |
| websocket             | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                     |         |          |         |

## Examples

```shell
$ sf hardis:project:dev-org:list
```

```shell
$ sf hardis:project:dev-org:list --mine
```

```shell
$ sf hardis:project:dev-org:list --refresh --target-branch integration
```

```shell
$ sf hardis:project:dev-org:list --target-branch integration --default --json
```

```shell
$ sf hardis:project:dev-org:list --target-branch integration --tag agentforce --json
```

```shell
$ sf hardis:project:dev-org:list --agent
```


