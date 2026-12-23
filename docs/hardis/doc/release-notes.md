---
title: "hardis:doc:release-notes - Release Notes"
description: "Generate release notes for a Salesforce project release."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:doc:release-notes

## Description

Generate release notes for a Salesforce project release.

## Command Behavior

Collects data from multiple sources and generates a comprehensive release notes document:

- **Git Provider** (GitHub, GitLab, Azure DevOps, Bitbucket): merged pull requests, contributors
- **Ticket Provider** (JIRA, Azure Boards, ServiceNow, Aha!): ticket details, status, assignees
- **sfdx-git-delta**: metadata changes (created, updated, deleted)
- **Deployment Actions**: manual tasks and automated actions from PR comments
- **[External tests](https://sfdx-hardis.cloudity.com/salesforce-devops-external-tests/)**: the latest result of each external test on the target org, with every test its run ran (when the project declares test tools)
- **AI Provider** (optional): generates a structured summary of the release

Supports two modes:

- **prepare**: preview what will be included in the upcoming release (finds open PR or computes hypothetical delta). Accepts `--source-branch` to identify the source branch; if `--target-branch` is omitted, it is inferred from the source branch mergeTargets configuration. If neither source branch nor target branch can be determined, the user is prompted.
- **post**: document a completed release (uses merged PRs and tags)

Output includes a **Markdown report** (optionally converted to PDF), a **multi-tab XLSX** with detailed data, and an optional **notification** (Slack, Teams, etc.) for production releases in post mode.

In the XLSX file, the **Metadata Changes** tab lists for each metadata item the Pull Requests (number, title, author) and the commits (title, author, date) that touched it.

The command can determine the release scope from git tags (semver), branch names, commit ranges, or date ranges.

With a semver `--release-tag` and no `--previous-tag`, the previous tag follows the rules of [release versioning](https://sfdx-hardis.cloudity.com/salesforce-ci-cd-release-versioning/): a plain version (`v1.5.0`) starts from the previous plain version, never from one of its own release candidates, and a release candidate created by a deployment (`v1.5.0-rc.3`) starts from the previous version of its branch, which is also its target branch.

This command is part of [sfdx-hardis Documentation](https://sfdx-hardis.cloudity.com/salesforce-project-documentation/).

<details markdown="1">
<summary>Technical explanations</summary>

The command resolves the release scope using one of several strategies:

1. **Tag-based**: uses `git rev-list` to find commit SHAs for semver tags, auto-detects the previous tag via `git tag --sort=-v:refname`
2. **Branch-based**: uses `GitProvider.listPullRequestsInBranchSinceLastMerge()` or `GitProvider.findOpenPullRequest()` (prepare mode) with the major orgs configuration
3. **Date-based**: filters PRs by `minDate` / max date
4. **Commit-based**: uses explicit commit SHAs

Metadata changes are computed via `sfdx-git-delta` (`sf sgd:source:delta`), which generates `package.xml` (additions) and `destructiveChanges.xml` (deletions).

Per-item Pull Request and commit attribution is computed with `git log --name-only` over the release commit range: each changed file is resolved to its metadata component with `@salesforce/source-deploy-retrieve` over a virtual file tree (so deleted files resolve too), and each commit is mapped to its Pull Request via `git rev-list` on the PR merge commit.

Deployment actions are loaded from PR comments (via the `<!-- sfdx-hardis deployment-actions-state -->` marker) or from `scripts/actions/.sfdx-hardis.{PR_ID}.yml` files.

Inter-major-branch PRs (e.g., integration to preprod) are excluded since they represent promotions, not user stories.

External test results are read from the External tests comments (`<!-- sfdx-hardis external-tests-state -->` marker) of the PRs of the release, of the merges and promotions that carried them, and of the open PR in prepare mode. The runs a deployment only started are read again from their test tools first, when the tools are connected, and their final results are written back to the comments. The XLSX gets an **External Tests** tab and an **External Test Results** tab (one row per test). A project without external test results shows "No results recorded".
</details>

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:doc:release-notes --agent --mode post --target-branch main
```

In agent mode:

- All interactive prompts are skipped.
- `--mode` defaults to `post` when not provided.
- `--target-branch` defaults to the current git branch.
- When `--mode post` and `--target-branch` are provided without `--merge-commit`, the latest merge commit on the target branch is used automatically.
- When `--mode prepare` and `--source-branch` is provided without `--target-branch`, the target branch is inferred from the source branch mergeTargets configuration.

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course runs this command, click by click, on an org of your own, in these labs:

- [Lab 3.5 - Promote to UAT and write the release notes](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-5-promote-to-uat-and-write-release-notes/)
- [Lab 3.10 - Promote a subset with promotion branches](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-10-promote-a-subset-with-promotion-branches/)
- [Lab 3.11 - Capstone: run a weekly release cycle](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-11-capstone-run-a-weekly-release-cycle/)

<!-- training-links:end -->


## Screenshots

![The release notes of what uat will bring to preprod - four Pull Requests, their tickets, the metadata delta and the deployment actions](../../assets/images/commands/doc/release-notes.webp)

_The release notes of what uat will bring to preprod - four Pull Requests, their tickets, the metadata delta and the deployment actions_

- **(1)** The report of the run: the button opens it in Excel, the arrow lists its other files

## Parameters

| Name                 |  Type   | Description                                                                                                                                                                                                                      | Default | Required |     Options      |
|:---------------------|:-------:|:---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:----------------:|
| agent                | boolean | Run in non-interactive mode for agents and automation                                                                                                                                                                            |         |          |                  |
| debug<br/>-d         | boolean | Activate debug mode (more logs)                                                                                                                                                                                                  |         |          |                  |
| flags-dir            | option  | Import flag values from a directory.                                                                                                                                                                                             |         |          |                  |
| from-date            | option  | Start date for the release scope (YYYY-MM-DD). Mutually exclusive with tag flags.                                                                                                                                                |         |          |                  |
| include-promotions   | boolean | Also list the Pull Requests that move other Pull Requests: merges between two major branches, and promotion branches when they are enabled. Left out by default, since what the release delivers are the User Stories they carry |         |          |                  |
| json                 | boolean | Format output as json.                                                                                                                                                                                                           |         |          |                  |
| merge-commit         | option  | Specific merge commit SHA to use as the end of the release scope                                                                                                                                                                 |         |          |                  |
| mode<br/>-m          | option  | Release notes mode: prepare (preview upcoming release) or post (document completed release)                                                                                                                                      |         |          | prepare<br/>post |
| outputfile<br/>-f    | option  | Force the path and name of the output report file                                                                                                                                                                                |         |          |                  |
| pdf                  | boolean | Generate the documentation in PDF format (enabled by default, use --no-pdf to skip)                                                                                                                                              |         |          |                  |
| portrait             | boolean | Generate the PDF in portrait orientation (default is landscape, which fits the wide Pull Request and ticket tables better)                                                                                                       |         |          |                  |
| previous-tag         | option  | Previous git tag (semver). If omitted, auto-detected from existing tags.                                                                                                                                                         |         |          |                  |
| release-tag          | option  | Git tag for the release (semver, e.g. v1.2.0)                                                                                                                                                                                    |         |          |                  |
| skipauth             | boolean | Skip authentication check when a default username is required                                                                                                                                                                    |         |          |                  |
| source-branch        | option  | Source branch name (e.g. integration, develop). In prepare mode, if --target-branch is not set, the target branch is inferred from this branch's mergeTargets configuration.                                                     |         |          |                  |
| source-commit        | option  | Source commit SHA to use as the start of the release scope                                                                                                                                                                       |         |          |                  |
| target-branch<br/>-t | option  | Target major branch name (e.g. main, production). If omitted, prompted or auto-detected.                                                                                                                                         |         |          |                  |
| target-org<br/>-o    | option  | Username or alias of the target org.                                                                                                                                                                                             |         |          |                  |
| to-date              | option  | End date for the release scope (YYYY-MM-DD). Mutually exclusive with tag flags.                                                                                                                                                  |         |          |                  |
| websocket            | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                                                                                                                                        |         |          |                  |

## Examples

```shell
$ sf hardis:doc:release-notes
```

```shell
$ sf hardis:doc:release-notes --mode post --release-tag v1.2.0
```

```shell
$ sf hardis:doc:release-notes --mode prepare --target-branch main
```

```shell
$ sf hardis:doc:release-notes --mode prepare --source-branch integration
```

```shell
$ sf hardis:doc:release-notes --mode post --target-branch main
```

```shell
$ sf hardis:doc:release-notes --mode post --target-branch main --no-pdf
```

```shell
$ sf hardis:doc:release-notes --mode post --from-date 2026-01-01 --to-date 2026-03-31
```

```shell
$ sf hardis:doc:release-notes --agent --mode post --target-branch main
```


