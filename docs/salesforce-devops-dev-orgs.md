---
title: Development orgs list
description: With sfdx-hardis, know which developer sandboxes and scratch orgs your team works in, the major branch each of them targets, and when each one needs a backpromote
---
<!-- markdownlint-disable MD013 MD033 -->

# Development orgs list

While developers build User Stories in their sandboxes and scratch orgs, the team merges other User Stories in the major branch these orgs target (`integration`, `uat`...). Every merge is something the orgs do not have yet, until their owner runs a [backpromote](salesforce-devops-backpromote.md).

sfdx-hardis keeps the list of these development orgs, with the branch each of them targets, its owner and its users. For each org, it counts the Pull Requests merged into its target branch since its last backpromote, so its owner knows when to run the next one.

## Where you see it

- **In VS Code**, the switch above the DevOps Pipeline diagram shows the **Major branches**, the open **Pull Requests** (the default, **Merge Requests** on GitLab) or the **Dev orgs**: the major branches, each with the list of the development orgs that target it on its left, linked by a dotted line. Your orgs come first, the inactive ones last. The cloud of an org is blue for a sandbox, teal for a scratch org, and a dashed outline when it is inactive: move the mouse over the org to see its owner. The orange chip of an org is the number of Pull Requests it misses, to backpromote: click it to open the backpromote of that org from its target branch. When the org is not connected on your computer, VS Code asks you to connect to it first, then opens the backpromote. A green check means the org is up to date. Click an org to see what was merged since its last backpromote, date after date, with the button that brings it, and on the side its owner, its users and its activity. The same window edits the org, or removes it from the list. The **+** of a list registers an org for its branch, also when no org targets it yet.

  ![DevOps Pipeline showing the development orgs of the team next to their target branch](assets/images/dev-orgs-pipeline.png)

  Here, the BUILD team works on integration: `dev` misses 3 Pull Requests merged into integration since its last backpromote, the scratch org `crm-1061` misses 1, and `dev2` has them all. The RUN team fixes production from `devHotfix`, which targets preprod and misses the last promotion of uat into preprod. An org nobody used for 30 days is marked as inactive.

  ![Window of a development org: the Pull Requests merged since its last backpromote, with its owner, its users and its activity on the side](assets/images/dev-orgs-details.png)

- **On your git provider**, the list is a "Development Orgs Dashboard": an issue on GitHub and GitLab, a work item on Azure DevOps, a dedicated Pull Request on Bitbucket. sfdx-hardis rewrites its text at every update: never edit it by hand.
- **In a terminal**, [hardis:project:dev-org:list](hardis/project/dev-org/list.md) prints the list (`--mine` for your orgs only).

## How an org gets in the list

You have nothing to do: sfdx-hardis registers the org you work with when you

- start a User Story in it ([New User Story](salesforce-devops-create-new-user-story.md)): you become one of its users, and its owner when it is new;
- save a User Story from it ([Save / Publish](salesforce-devops-publish-user-story.md));
- run a [backpromote](salesforce-devops-backpromote.md) on it: the date of the backpromote is where the count starts again;
- create a sandbox with [hardis:org:create](hardis/org/create.md): you are asked who owns it and which branch it targets.

A **release manager** who creates a sandbox for somebody else registers it, or changes its target branch, owner and users, from the DevOps Pipeline (the **+** next to a target branch in the **Dev orgs** view, "Register a development org" in the settings menu, or Edit in the window of an org), or with [hardis:project:dev-org:register](hardis/project/dev-org/register.md). Both ask which of your connected orgs to register, its owner, its users, its tags, and whether it is the default org of its target branch:

![Dev orgs view before any org is registered: a + next to each target branch](assets/images/dev-orgs-pipeline-empty.png)

![Form that registers a development org: the org, its target branch, its owner, its users, its tags and the default org](assets/images/dev-orgs-register.png)

```sh
sf hardis:project:dev-org:register --target-org my-dev-sandbox --target-branch integration --owner "Jane Doe <jane.doe@example.com>" --users "john.smith@example.com"
```

Registering needs a git provider token: in VS Code, connect to your git provider from the DevOps Pipeline. Without it, the commands only say they could not register the org. On GitHub, the repository also needs its issues switched on (Settings > General > Features > Issues): a new fork has them off.

## Default org and tags

Several orgs often target the same branch. Two things tell a coding agent, or a script, which one to work in:

- **The default org** of the target branch, one per branch, for the whole team. Setting another one replaces it.
- **Tags**, as many as you need (20 at most): `agentforce`, `qa`, `demo`... They are made of letters, digits, `-`, `_` and `.`, whatever the case. The project can define the tags to choose from, see below.

Set them when the org is registered, or later with Edit in the window of an org in VS Code. In the diagram, the default org has a star, and the first tag is next to the name of the org, with the number of the other ones (all of them are in the tooltip):

![Edit form of a development org, with the tags of the project and the default org of its target branch](assets/images/dev-orgs-edit.png)

Or in a terminal:

```sh
sf hardis:project:dev-org:register --org-id 00D000000000001AAA --default --add-tag agentforce
```

To keep the same words for everybody, list the tags of the project in `config/.sfdx-hardis.yml`. Any other tag is then refused, and the Edit form of VS Code shows the list to pick from:

```yaml
devOrgsTags:
  - agentforce
  - qa
  - demo
```

An org keeps a tag you remove from this list until somebody removes it from the org.

Then start a User Story in the right org without knowing its username, with `--dev-org` of [hardis:work:new](hardis/work/new.md):

```sh
sf hardis:work:new --agent --task-name "PROJ-123 Account score" --target-branch integration --dev-org auto
```

| `--dev-org`            | The User Story starts in                                   |
|------------------------|------------------------------------------------------------|
| `auto`                 | The default org of the target branch                       |
| a tag                  | The org of the target branch that has this tag             |
| `new-scratch`          | A new scratch org                                          |
| `new-or-reuse-scratch` | One of your scratch orgs that is free, otherwise a new one |

- The command stops before creating the branch when no org matches, when several have the tag, or when your computer is not logged in to the org. It never picks another org instead.
- A scratch org is free when you own it, it targets the same branch, your computer is logged in to it, it has more than a day left, it has no tag and is not the default org, and the User Stories started in it (at least one) are all merged.
- The org becomes the default org of the project folder, so the next commands use it.
- On a public GitHub or GitLab repository, anyone can comment an issue: the comments of people who cannot change the repository are ignored when choosing an org.
- **Agents working at the same time** in the default org overwrite each other. Give each one its own git worktree, and `new-scratch` or its own tag.

To only find the org, `sf hardis:project:dev-org:list --target-branch integration --default --json` (or `--tag agentforce`) gives its `username` on this computer, and `connected`.

## Rules

- **One target branch per org.** When you start a User Story in an org with another target branch than the registered one, sfdx-hardis warns you and keeps the registered branch. A release manager changes it with `--target-branch`.
- **What is counted.** Every Pull Request merged into the target branch since the last backpromote from that branch, or since the org was registered when it never received one. A Pull Request that only moves others (a major branch merged into the next one, a promotion) counts as one, and shows the Pull Requests it carries.
- **When it is counted.** The deployment job of a major branch counts again after each merge, for the orgs that target it. In VS Code, the Refresh button of an org counts again on demand. The DevOps Pipeline reads the last count again once an hour, when you click its Refresh button, and when you start, save or backpromote a User Story: its automatic reloads, which follow the jobs, do not.
- **Stale orgs.** An org with no User Story started or saved and no backpromote for 30 days is marked stale. It stays in the list: removing it is a decision of the release manager.
- **Refreshed sandbox.** A refreshed sandbox has a new org id: when it is registered again, it replaces its old entry, as a new sandbox. It keeps its tags, and stays the default org when its target branch is the same.
- **Default org moved to another branch.** It is not a default org anymore, unless you set it again.
- **Expired scratch org.** It leaves the list on its own.
- **Deleted sandbox.** Remove it from the list in VS Code, or with [hardis:project:dev-org:remove](hardis/project/dev-org/remove.md).
- **Who can see it.** Everyone who can read the repository sees the names and emails of the owners and users.

## Configuration

| Key                     | Default | What it does                                                         |
|-------------------------|---------|----------------------------------------------------------------------|
| `enableDevOrgsRegistry` | `true`  | Set it to `false` in `config/.sfdx-hardis.yml` to turn the list off. |
| `devOrgsStaleDays`      | `30`    | Days without activity before an org is marked stale.                 |
| `devOrgsTags`           |         | Tags the orgs can have. Any tag is accepted when it is not set.      |

They can be set from the Pipeline Settings of the VS Code extension.

When no development org was ever registered, the deployment jobs only look for the dashboard (one call to the git provider) and do nothing else.

## How it works

- The dashboard holds one comment per org and one comment per target branch with the Pull Requests merged into it. The text of the dashboard is rebuilt from these comments.
- An update writes the new comment of an org before it deletes the old one. When the old one cannot be deleted (written by another account), the newest one counts, and a deployment job deletes the leftovers later.
- A removal is a comment too: the org stays hidden even when its comments cannot be deleted.
- The merged Pull Requests are read from the git provider, on their merge date, at most 180 days back.
