---
title: sfdx-hardis with AI Coding Agents
description: With sfdx-hardis, how to drive Salesforce DevOps tasks non-interactively with Claude Code, GitHub Copilot, Gemini CLI, Cursor, and other AI coding agents using the --agent flag
---
<!-- markdownlint-disable MD013 MD033 MD025 -->

<div class="hd-ps" markdown>

<div class="hd-page-hero hd-ps-hero" markdown>

<p class="hd-eyebrow">Agentic Engineering</p>

# Your coding agent works in the same pipeline as your team

Claude Code, GitHub Copilot, Codex, Gemini CLI, Cursor: any agent that runs shell commands drives sfdx-hardis. It starts the User Story, commits the work and opens the Pull Request, and **the CI checks it like any other one**. No new platform, no extra license.

<div class="hd-actions" markdown="0">
<a class="hd-btn hd-btn--light" href="#quick-start-register-sfdx-hardis-as-agent-skills">Set up the base skills</a>
<a class="hd-btn hd-btn--ghost" href="#all-agent-ready-commands">All agent-ready commands</a>
</div>

</div>

<div class="hd-ps-why" markdown="0">
<div class="hd-card"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M13 19v-3h8v3zm-4.5-6L2.47 7h4.24l4.96 4.95c.58.59.58 1.55 0 2.12L6.74 19H2.5z"/></svg></i><strong>170+ commands with --agent</strong><span>No prompt, nothing that waits for a human. A missing flag fails fast and names the accepted values, and outputs stay short to save tokens.</span></div>
<div class="hd-card"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M22 13.5c0 1.76-1.3 3.22-3 3.46V20a2 2 0 0 1-2 2h-3.8v-.3a2.7 2.7 0 0 0-2.7-2.7c-1.5 0-2.7 1.21-2.7 2.7v.3H4a2 2 0 0 1-2-2v-3.8h.3C3.79 16.2 5 15 5 13.5s-1.21-2.7-2.7-2.7H2V7a2 2 0 0 1 2-2h3.04c.24-1.7 1.7-3 3.46-3s3.22 1.3 3.46 3H17a2 2 0 0 1 2 2v3.04c1.7.24 3 1.7 3 3.46M17 15h1.5a1.5 1.5 0 0 0 1.5-1.5 1.5 1.5 0 0 0-1.5-1.5H17V7h-5V5.5A1.5 1.5 0 0 0 10.5 4 1.5 1.5 0 0 0 9 5.5V7H4v2.12c1.76.68 3 2.38 3 4.38s-1.25 3.7-3 4.38V20h2.12a4.7 4.7 0 0 1 4.38-3c2 0 3.7 1.25 4.38 3H17z"/></svg></i><strong>Base skills</strong><span>Two small skill files, and your agent starts a User Story and publishes it, in Claude Code, GitHub Copilot, Codex, Gemini or Cursor.</span></div>
<div class="hd-card"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M13.5 8H12v5l4.28 2.54.72-1.21-3.5-2.08zM13 3a9 9 0 0 0-9 9H1l3.96 4.03L9 12H6a7 7 0 0 1 7-7 7 7 0 0 1 7 7 7 7 0 0 1-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.9 8.9 0 0 0 13 21a9 9 0 0 0 9-9 9 9 0 0 0-9-9"/></svg></i><strong>Ask your org history</strong><span>A monitoring repository explains itself to agents: what changed in production, when, and through which Pull Request.</span></div>
<div class="hd-card"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M21.81 10.25c-.06-.04-.56-.43-1.64-.43-.28 0-.56.03-.84.08-.21-1.4-1.38-2.11-1.43-2.14l-.29-.17-.18.27c-.24.36-.43.77-.51 1.19-.2.8-.08 1.56.33 2.21-.49.28-1.29.35-1.46.35H2.62c-.34 0-.62.28-.62.63 0 1.15.18 2.3.58 3.38.45 1.19 1.13 2.07 2 2.61.98.6 2.59.94 4.42.94.79 0 1.61-.07 2.42-.22 1.12-.2 2.2-.59 3.19-1.16A8.3 8.3 0 0 0 16.78 16c1.05-1.17 1.67-2.5 2.12-3.65h.19c1.14 0 1.85-.46 2.24-.85.26-.24.45-.53.59-.87l.08-.24zm-17.96.99h1.76c.08 0 .16-.07.16-.16V9.5c0-.08-.07-.16-.16-.16H3.85c-.09 0-.16.07-.16.16v1.58c.01.09.07.16.16.16m2.43 0h1.76c.08 0 .16-.07.16-.16V9.5c0-.08-.07-.16-.16-.16H6.28c-.09 0-.16.07-.16.16v1.58c.01.09.07.16.16.16m2.47 0h1.75c.1 0 .17-.07.17-.16V9.5c0-.08-.06-.16-.17-.16H8.75c-.08 0-.15.07-.15.16v1.58c0 .09.06.16.15.16m2.44 0h1.77c.08 0 .15-.07.15-.16V9.5c0-.08-.06-.16-.15-.16h-1.77c-.08 0-.15.07-.15.16v1.58c0 .09.07.16.15.16M6.28 9h1.76c.08 0 .16-.09.16-.18V7.25c0-.09-.07-.16-.16-.16H6.28c-.09 0-.16.06-.16.16v1.57c.01.09.07.18.16.18m2.47 0h1.75c.1 0 .17-.09.17-.18V7.25c0-.09-.06-.16-.17-.16H8.75c-.08 0-.15.06-.15.16v1.57c0 .09.06.18.15.18m2.44 0h1.77c.08 0 .15-.09.15-.18V7.25c0-.09-.07-.16-.15-.16h-1.77c-.08 0-.15.06-.15.16v1.57c0 .09.07.18.15.18m0-2.28h1.77c.08 0 .15-.07.15-.16V5c0-.1-.07-.17-.15-.17h-1.77c-.08 0-.15.06-.15.17v1.56c0 .08.07.16.15.16m2.46 4.52h1.76c.09 0 .16-.07.16-.16V9.5c0-.08-.07-.16-.16-.16h-1.76c-.08 0-.15.07-.15.16v1.58c0 .09.07.16.15.16"/></svg></i><strong>Agents in your CI</strong><span>Docker images ship Claude Code, Codex, Gemini CLI, GitHub Copilot and Cursor next to sfdx-hardis, ready for your pipelines.</span></div>
</div>

<div class="hd-terminal" markdown="0">
<div class="hd-window-bar"><i></i><i></i><i></i><span>my-salesforce-project - terminal</span></div>
<pre><b>$</b> claude "start PROJ-123, add the Score field to Account, publish it"

<i>  sf hardis:work:new --agent --task-name "PROJ-123 Account score" \
      --target-branch integration --branch-prefix feature</i>
<ins>  Branch feature/PROJ-123-account-score created</ins>
<i>  ... field and Permission Set updated in force-app/</i>
<i>  sf hardis:work:save --agent</i>
<ins>  Sources cleaned, commit pushed, Pull Request created</ins>

<em>  The CI checks the Pull Request like any other one.</em></pre>
</div>

</div>

---

## The `--agent` Flag

Add `--agent` to any supported command to enable non-interactive mode:

```bash
# Create a new User Story branch without any prompts
sf hardis:work:new --agent --task-name "PROJ-123 Add account scoring" --target-branch integration --branch-prefix feature

# Run a full org health check
sf hardis:org:monitor:all --agent --target-org myorg@example.com

# Diagnose unused users
sf hardis:org:diagnose:unusedusers --agent --days 180 --target-org myorg@example.com
```

In agent mode:

- All interactive `prompts()` calls are **disabled**.
- Required inputs must be provided as **CLI flags**: the command fails with a clear error if they are missing.
- Optional inputs apply **sensible defaults** (documented per command).
- On a workstation, a missing or refused GitHub, GitLab or Azure DevOps token is read from the `gh`, `glab` or `az` CLI the developer is logged in with, for the running command only. Run [hardis:project:connection:check](hardis/project/connection/check.md) first to know whether the git provider and the ticketing system are connected.

---

## Quick Start: Register sfdx-hardis as Agent Skills

All major coding agents support **skills**, markdown files that describe how to perform a task. Create skill files in your project and the agent will know how to drive sfdx-hardis.

**`<skills-folder>/new-user-story/SKILL.md`**

```markdown
---
name: new-user-story
description: Start a new Salesforce User Story by creating a feature branch. Use when the user wants to start working on a new feature, bug fix, or task.
---

# New Salesforce User Story

When the user asks to start a new Salesforce User Story, run:

sf hardis:work:new --agent --task-name "<TICKET-ID> <description>" --target-branch <branch> --branch-prefix <feature|fix|retrofit>

- Replace <TICKET-ID> and <description> with values from the user's request.
- Check config/.sfdx-hardis.yml for available target branches (usually `integration`).
- Do not pass --open-org unless explicitly asked.
```

**`<skills-folder>/save-work/SKILL.md`**

```markdown
---
name: save-work
description: Save and push Salesforce work by cleaning sources, updating package.xml, committing, and pushing. Use when the user asks to save, publish, or push their Salesforce changes.
---

# Save Salesforce User Story

When the user asks to save or publish their Salesforce work:

1. Remind the user to stage and commit their pending metadata changes with git.
2. Run: sf hardis:work:save --agent

This will clean sources, update package.xml, and push to the remote.
If the target branch cannot be auto-resolved, add --targetbranch <branch>.
```

Each skill is a folder holding a `SKILL.md` file, whose `name` and `description` tell the agent when to use it. The skills folder depends on your agent:

| Agent          | Skills folder     |
|----------------|-------------------|
| Claude Code    | `.claude/skills/` |
| GitHub Copilot | `.github/skills/` |
| Gemini CLI     | `.gemini/skills/` |
| Cursor         | `.cursor/skills/` |
| OpenAI Codex   | `.agents/skills/` |

GitHub Copilot also reads `.claude/skills/` and `.agents/skills/`, so one folder can serve several agents.

See [Using AI Coding Agents](salesforce-devops-agent-skills.md) for the `--agent` mode of each command, and one more skill example for package configuration.

<div class="hd-ps" markdown="0">
<div class="hd-factory">
<p class="hd-factory-title">Cloudity Agentic Factory <span class="hd-soon">Coming soon</span></p>
<p>A separate Cloudity offer that changes how a whole Salesforce project is delivered: coding agents with ready-to-use skills, from business requirements and specifications to implementation, documentation, testing and QA, and go live, distributed as private plugins of your coding agent. sfdx-hardis is already fully compatible with it.</p>
<a class="hd-btn hd-btn--light" href="https://cloudity.com/contact-us/" target="_blank" rel="noopener">Be the first to know</a>
</div>
</div>

---

## Docker Images with Agent CLIs Pre-installed

For CI/CD pipelines that need to run sfdx-hardis **and** an AI agent CLI in the same container:

```yaml
# GitHub Actions, Azure Pipelines
container: ghcr.io/hardisgroupcom/sfdx-hardis-ubuntu-with-agents:latest

# Bitbucket Pipelines
image: ghcr.io/hardisgroupcom/sfdx-hardis-ubuntu-with-agents:latest

# GitLab CI
image: ghcr.io/hardisgroupcom/sfdx-hardis-with-agents:latest
```

These images include Claude Code, OpenAI Codex, Gemini CLI, GitHub Copilot, and Cursor pre-installed.

See [Installation](installation.md) for all available image variants.

---

## Ask Questions About Your Org History and Deployments

A [monitoring repository](salesforce-monitoring-home.md) holds a nightly backup of each org, one commit per day with changes. At each backup, sfdx-hardis writes an `AGENTS.md` file at its root, with a `CLAUDE.md` pointing to it. It explains to the agent how the monitoring works, what each file holds, what the backup skips, and how to read the git history. There are no skills to install: open the monitoring repository with your agent and ask.

- "What changed in production last week?"
- "When was the `Check_VAT` validation rule last modified, and what changed?"
- "Write the report of the changes between March 1 and March 31." The agent writes a markdown file grouping the Added, Removed and Updated components by metadata type
- "Which monitoring checks run on this org, and on which day?"

Set `deploymentRepository` in the `.sfdx-hardis.yml` of the monitoring branch to the address of your sfdx-hardis CI/CD repository, and the agent also searches it. It clones it next to the monitoring repository, read-only, finds the branch that deploys to the org, and reads the Pull Requests and the pipeline logs of both repositories with `gh`, `glab`, `az` or the Bitbucket API:

- "Was this Flow change deployed by the pipeline, or made directly in production?"
- "Which Pull Request brought this Apex class to production, and when?"
- "Why did last night's deployment to UAT fail?"
- "Why did last night's backup fail?"

Set `grafanaUrl` too, and the agent also queries the logs and metrics the monitoring sends to [Grafana](salesforce-monitoring-grafana-v2.md), through the Grafana API: "How did the API requests limit evolve this quarter?", "On which days did Apex errors spike?".

The agent uses a git provider CLI you are already logged in with, or tokens from a `.env` file (a read-only `GRAFANA_API_TOKEN` for Grafana). It only reads: it never pushes, comments, starts a pipeline or changes Grafana. See [Ask questions with a coding agent](salesforce-monitoring-metadata-backup.md#ask-questions-with-a-coding-agent).

---

## All Agent-Ready Commands

The table below lists every sfdx-hardis command that supports `--agent`. Click the command name to open its full reference page.

### Devops

| Command                                                                                     | What an agent can do                                                                                                                                                                                                                                          |
|---------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [**hardis:org:retrieve:packageconfig**](hardis/org/retrieve/packageconfig.md)               | Retrieve installed packages from an org and optionally update project config                                                                                                                                                                                  |
| [**hardis:org:retrieve:sources:analytics**](hardis/org/retrieve/sources/analytics.md)       | Retrieve the full CRM Analytics configuration from an org                                                                                                                                                                                                     |
| [**hardis:project:create**](hardis/project/create.md)                                       | Scaffold a new SFDX project with sfdx-hardis configuration                                                                                                                                                                                                    |
| [**hardis:project:deploy:smart**](hardis/project/deploy/smart.md)                           | Smart-deploy SFDX sources with delta, dependency resolution, and pre/post hooks                                                                                                                                                                               |
| [**hardis:scratch:pull**](hardis/scratch/pull.md)                                           | Pull the latest metadata changes from a scratch org into the local SFDX project                                                                                                                                                                               |
| [**hardis:scratch:push**](hardis/scratch/push.md)                                           | Push local SFDX project metadata to the scratch org                                                                                                                                                                                                           |
| [**hardis:work:new**](hardis/work/new.md)                                                   | Create a new User Story git branch and optionally provision a scratch org or sandbox. Required flags: `--task-name`, `--target-branch`; optional: `--branch-prefix`, `--org-type`                                                                             |
| [**hardis:work:resetselection**](hardis/work/resetselection.md)                             | Soft-reset staged commits to re-evaluate which changes go into the Pull Request                                                                                                                                                                               |
| [**hardis:work:save**](hardis/work/save.md)                                                 | Clean metadata, update `package.xml` / `destructiveChanges.xml`, commit, and push. Optional: `--targetbranch`, `--noclean`, `--nogit`                                                                                                                         |
| [**hardis:work:backpromote**](hardis/work/backpromote.md)                                   | Bring into a developer sandbox what was merged in the parent branch since the last backpromote. Replaces `hardis:work:refresh`. Use `--auto` to decide everything from flags                                                                                  |
| [**hardis:project:dev-org:list**](hardis/project/dev-org/list.md)                           | List the developer sandboxes and scratch orgs, their target branch and the Pull Requests each one misses since its last backpromote, read-only, with `--json`. `--refresh` counts again from the git provider                                                 |
| [**hardis:project:dev-org:register**](hardis/project/dev-org/register.md)                   | Register a development org or change its target branch, owner and users, with `--target-org` or `--org-id`, `--target-branch`, `--owner`, `--users`                                                                                                           |
| [**hardis:project:dev-org:remove**](hardis/project/dev-org/remove.md)                       | Remove a development org from the list. Required: `--org-id` or `--target-org`                                                                                                                                                                                |
| [**hardis:project:pipeline:describe**](hardis/project/pipeline/describe.md)                 | Describe the major branches of the project and the steps between them, read-only, with `--json`. Call it before choosing a branch instead of assuming the pipeline                                                                                            |
| [**hardis:project:connection:check**](hardis/project/connection/check.md)                   | Check whether the git provider and the ticketing systems accept their credentials, with `--json`: `connected` per provider, and what to do when it is not                                                                                                     |
| [**hardis:project:promotion:list-candidates**](hardis/project/promotion/list-candidates.md) | List the User Stories that could be promoted from a major branch, read-only, with `--source-branch` and `--json`. Creates and closes nothing                                                                                                                  |
| [**hardis:project:promotion:create**](hardis/project/promotion/create.md)                   | Assemble a promotion branch carrying only the chosen User Stories, and open its Pull Request, with `--agent --source-branch --pull-requests`                                                                                                                  |
| [**hardis:project:action:list**](hardis/project/action/list.md)                             | List the deployment actions of a scope with `--scope --when`, or read their status in each org with `--with-status --pr-ids`, and what the next promotion will do with `--forecast`                                                                           |
| [**hardis:project:action:types**](hardis/project/action/types.md)                           | Describe what each action type expects: phases, default context, every parameter with its flag. `--type browser` lists the Browserforce settings                                                                                                              |
| [**hardis:project:action:create**](hardis/project/action/create.md)                         | Create a pre- or post-deployment action. Required: `--scope --when --type --label`, plus the flags of the type                                                                                                                                                |
| [**hardis:project:action:update**](hardis/project/action/update.md)                         | Change an action, move it to the other phase with `--new-when`, or to a fix Pull Request with `--move-to-pr`. Required: `--scope --when --action-id`                                                                                                          |
| [**hardis:project:action:delete**](hardis/project/action/delete.md)                         | Delete a deployment action. Required: `--scope --when --action-id`                                                                                                                                                                                            |
| [**hardis:project:action:reorder**](hardis/project/action/reorder.md)                       | Change the order the actions run in, with `--action-id --position` or `--order`                                                                                                                                                                               |
| [**hardis:project:action:link-pull-request**](hardis/project/action/link-pull-request.md)   | Attach the draft actions of a branch to its Pull Request, with `--pr-id`                                                                                                                                                                                      |
| [**hardis:project:action:run**](hardis/project/action/run.md)                               | Try the actions of a Pull Request in a developer org before the merge (`--pr --all`), or retry a failed post-deployment action in the org of a major branch without redeploying (`--pr --action-id --org-branch`)                                             |
| [**hardis:project:action:set-status**](hardis/project/action/set-status.md)                 | Record an action done by hand as done in an org, so later deployments skip it. Required: `--pr --action-id`, and `--org-branch` or `--target-org`                                                                                                             |
| [**hardis:project:action:test-class:list**](hardis/project/action/test-class/list.md)       | List the Apex test classes a deployment runs, at project, branch or Pull Request scope                                                                                                                                                                        |
| [**hardis:project:action:test-class:add**](hardis/project/action/test-class/add.md)         | Add Apex test classes to that list, with `--scope --class-name`                                                                                                                                                                                               |
| [**hardis:project:action:test-class:remove**](hardis/project/action/test-class/remove.md)   | Remove Apex test classes from that list, with `--class-name` or `--all-class`                                                                                                                                                                                 |
| [**hardis:doc:release-notes**](hardis/doc/release-notes.md)                                 | Generate release notes with tickets, Pull Requests, metadata changes, deployment actions, and AI summary using `--agent --mode post --target-branch main`                                                                                                     |
| [**hardis:doc:dora-report**](hardis/doc/dora-report.md)                                     | Compute the DORA metrics of each major branch from the git provider (Deployment Frequency, Lead Time, Change Failure Rate, MTTR, Rework Rate) with `--agent`, as JSON only with `--data-only`                                                                 |
| [**hardis:project:function:create**](hardis/project/function/create.md)                     | Declare a node, python or bash script as a deployment action type, with `--id --label --runtime --script --inputs --outputs`                                                                                                                                  |
| [**hardis:project:function:list**](hardis/project/function/list.md)                         | List the custom functions of the project and check their runtimes, with `--json` and `--check-runtimes`                                                                                                                                                       |
| [**hardis:project:function:update**](hardis/project/function/update.md)                     | Change a custom function definition. Required: `--id`                                                                                                                                                                                                         |
| [**hardis:project:function:delete**](hardis/project/function/delete.md)                     | Remove a custom function. Required: `--id`; `--force` to delete one still used by deployment actions                                                                                                                                                          |
| [**hardis:project:replacement:list**](hardis/project/replacement/list.md)                   | List the replacement rules of every place, the effective rules and values of every org and the built-in rules, read-only, with `--json`. Secrets show their variable names only                                                                               |
| [**hardis:project:replacement:create**](hardis/project/replacement/create.md)               | Add a rule changing metadata before deployments, with `--layer` and `--rule-file`, or `--id --type --files` plus `--xml-path`, `--find`, `--value`, `--value-for` or `--secret`                                                                               |
| [**hardis:project:replacement:update**](hardis/project/replacement/update.md)               | Change a replacement rule in one place, or turn a rule (built-in ones included) on or off with `--enabled`. Required: `--layer --id`                                                                                                                          |
| [**hardis:project:replacement:delete**](hardis/project/replacement/delete.md)               | Remove a replacement rule from one place. Required: `--layer --id`                                                                                                                                                                                            |
| [**hardis:project:replacement:preview**](hardis/project/replacement/preview.md)             | Show what the replacement rules would change for a target org without writing, with `--target-branch` and `--api-version`                                                                                                                                     |
| [**hardis:project:replacement:apply**](hardis/project/replacement/apply.md)                 | Write the replacement rules whose result is the same for every org in the files for good. No prompt; `--commit` commits the changed files, `--package-xml` restricts the files                                                                                |
| [**hardis:ticket:test-cases:init**](hardis/ticket/test-cases/init.md)                       | Write the test cases drafted for a ticket into a notebook. `--agent` skips the prompts; required then: `--testsjsonfile`, or `--kind` + `--ticket-number` for a blank one                                                                                     |
| [**hardis:ticket:test-cases:upsert**](hardis/ticket/test-cases/upsert.md)                   | Send the test cases of a notebook to Azure DevOps, ServiceNow or Xray. `--agent` skips the confirmation asked before any write. Required: `--notebook` or `--testsjsonfile`, and `--provider` unless `testCasesProvider` is configured; optional: `--dry-run` |

### Monitoring

| Command                                                                                             | What an agent can do                                                                                                                                             |
|-----------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [**hardis:lint:access**](hardis/lint/access.md)                                                     | Check that all custom elements are accessible through at least one Permission Set or Profile                                                                     |
| [**hardis:lint:metadatastatus**](hardis/lint/metadatastatus.md)                                     | Detect inactive metadata components in local project files                                                                                                       |
| [**hardis:lint:missingattributes**](hardis/lint/missingattributes.md)                               | Identify custom fields that have no description (documentation enforcement)                                                                                      |
| [**hardis:lint:unusedmetadatas**](hardis/lint/unusedmetadatas.md)                                   | Find custom labels and permissions that are defined but never referenced in code                                                                                 |
| [**hardis:config:monitoring-defaults**](hardis/config/monitoring-defaults.md)                       | Return the built-in monitoring commands and notification defaults as JSON. Read-only, no org needed                                                              |
| [**hardis:org:configure:grafana-dashboards**](hardis/org/configure/grafana-dashboards.md)           | Install the Org Monitoring Grafana dashboards (and paused alert pack with `--with-alerts`) on a Grafana instance. Requires `--grafana-url` and `--grafana-token` |
| [**hardis:org:diagnose:ai-usage**](hardis/org/diagnose/ai-usage.md)                                 | Break down Agentforce and Data 360 credit consumption by agent and action. Flag: `--days` (default 30)                                                           |
| [**hardis:org:diagnose:apex-api-version**](hardis/org/diagnose/apex-api-version.md)                 | Find Apex classes deployed with API versions below a configurable threshold                                                                                      |
| [**hardis:org:diagnose:audittrail**](hardis/org/diagnose/audittrail.md)                             | Export Setup Audit Trail to CSV, highlighting suspect admin actions                                                                                              |
| [**hardis:org:diagnose:what-will-break**](hardis/org/diagnose/what-will-break.md)                   | Tell what dated Salesforce changes will break (authentication, API versions, Connected Apps, release updates), when, and what to do. Flag: `--checks`            |
| [**hardis:org:diagnose:consumption-alerts**](hardis/org/diagnose/consumption-alerts.md)             | Report the consumption and license utilization alerts Salesforce raised on the org                                                                               |
| [**hardis:org:diagnose:deployments**](hardis/org/diagnose/deployments.md)                           | Query DeployRequest records to analyze recent deployments and validations                                                                                        |
| [**hardis:org:diagnose:flex-queue**](hardis/org/diagnose/flex-queue.md)                             | Count `AsyncApexJob` records in the Apex flex queue (status = Holding)                                                                                           |
| [**hardis:org:diagnose:instanceupgrade**](hardis/org/diagnose/instanceupgrade.md)                   | Show the scheduled date of the next Salesforce major release for the org's instance                                                                              |
| [**hardis:org:diagnose:legacyapi**](hardis/org/diagnose/legacyapi.md)                               | Deprecated: use hardis:org:diagnose:what-will-break. Detect calls to retired or soon-to-be-retired API versions                                                  |
| [**hardis:org:diagnose:licenses**](hardis/org/diagnose/licenses.md)                                 | Full overview of Salesforce license consumption                                                                                                                  |
| [**hardis:org:diagnose:minimalpermsets**](hardis/org/diagnose/minimalpermsets.md)                   | Find permission sets with very few permissions (possible candidates for cleanup)                                                                                 |
| [**hardis:org:diagnose:releaseupdates**](hardis/org/diagnose/releaseupdates.md)                     | Deprecated: use hardis:org:diagnose:what-will-break. Export Release Updates to CSV and flag those requiring action                                               |
| [**hardis:org:diagnose:storage-stats**](hardis/org/diagnose/storage-stats.md)                       | Analyze data storage consumption by object with flexible grouping                                                                                                |
| [**hardis:org:diagnose:underusedpermsets**](hardis/org/diagnose/underusedpermsets.md)               | Identify permission sets and groups that are rarely assigned                                                                                                     |
| [**hardis:org:diagnose:unsecure-connected-apps**](hardis/org/diagnose/unsecure-connected-apps.md)   | Find Connected Apps with insecure OAuth settings                                                                                                                 |
| [**hardis:org:diagnose:unsecure-permissions**](hardis/org/diagnose/unsecure-permissions.md)         | Audit dangerous permissions on Profiles, Permission Sets and groups, and who holds them. Flag: `--source`                                                        |
| [**hardis:org:diagnose:unused-apex-classes**](hardis/org/diagnose/unused-apex-classes.md)           | List async Apex classes (Batch/Queueable/Schedulable) not called for 365+ days                                                                                   |
| [**hardis:org:diagnose:unused-connected-apps**](hardis/org/diagnose/unused-connected-apps.md)       | Find Connected Apps with no recent OAuth usage                                                                                                                   |
| [**hardis:org:diagnose:unusedlicenses**](hardis/org/diagnose/unusedlicenses.md)                     | Identify Permission Set License Assignments no longer linked to an active Permission Set                                                                         |
| [**hardis:org:diagnose:unusedusers**](hardis/org/diagnose/unusedusers.md)                           | List users who have not logged in for N days. Flag: `--days` (default 180)                                                                                       |
| [**hardis:org:diagnose:usage-entitlements**](hardis/org/diagnose/usage-entitlements.md)             | Track usage-based entitlements and project end-of-period consumption against the allowance                                                                       |
| [**hardis:org:ext-client-app:rotate-credentials**](hardis/org/ext-client-app/rotate-credentials.md) | Rotate the OAuth credentials of an External Client App. Flags: `--name`, `--consumer-key`, `--revoke-previous`                                                   |
| [**hardis:org:monitor:all**](hardis/org/monitor/all.md)                                             | Run all configured monitoring checks, generate reports, and send notifications                                                                                   |
| [**hardis:org:monitor:backup**](hardis/org/monitor/backup.md)                                       | Retrieve a full metadata backup of the org                                                                                                                       |
| [**hardis:org:monitor:errors**](hardis/org/monitor/errors.md)                                       | Check for Apex and Flow errors in the org                                                                                                                        |
| [**hardis:org:monitor:health-check**](hardis/org/monitor/health-check.md)                           | Run the Salesforce Security Health Check and report the score                                                                                                    |
| [**hardis:org:monitor:limits**](hardis/org/monitor/limits.md)                                       | Check org limits and alert when thresholds are approaching                                                                                                       |
| [**hardis:project:audit:apiversion**](hardis/project/audit/apiversion.md)                           | Find metadata deployed below a configurable API version threshold                                                                                                |
| [**hardis:project:audit:callincallout**](hardis/project/audit/callincallout.md)                     | Identify Apex methods performing both DML and HTTP callouts in the same transaction                                                                              |
| [**hardis:project:audit:duplicatefiles**](hardis/project/audit/duplicatefiles.md)                   | Detect duplicate metadata files in the project tree                                                                                                              |
| [**hardis:project:audit:profile-references**](hardis/project/audit/profile-references.md)           | List what Profiles refer to that an org does not have, before deploying them. Flag: `--profiles`                                                                 |
| [**hardis:project:audit:remotesites**](hardis/project/audit/remotesites.md)                         | Audit Remote Site Settings for completeness and security                                                                                                         |
| [**hardis:project:lint**](hardis/project/lint.md)                                                   | Run Mega-Linter across the full project for style, quality, and security checks                                                                                  |
| [**hardis:project:metadata:findduplicates**](hardis/project/metadata/findduplicates.md)             | Find duplicate metadata definitions across the project                                                                                                           |

### Documentation

| Command                                                                               | What an agent can do                                                                                                                                            |
|---------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [**hardis:doc:data-dictionary**](hardis/doc/data-dictionary.md)                       | Export an Excel data dictionary of objects with fields, validation rules, and record types. Flag: `--objects`                                                   |
| [**hardis:doc:extract:permsetgroups**](hardis/doc/extract/permsetgroups.md)           | Generate a detailed report of Permission Set Group assignments and included permission sets                                                                     |
| [**hardis:doc:fieldusage**](hardis/doc/fieldusage.md)                                 | Display where custom fields are referenced across metadata components (impact analysis)                                                                         |
| [**hardis:doc:flow2markdown**](hardis/doc/flow2markdown.md)                           | Convert a Salesforce Flow metadata file into a human-readable Markdown description                                                                              |
| [**hardis:doc:metadata-deps**](hardis/doc/metadata-deps.md)                           | Find which metadata components use a selected component, or what it uses. Flags: `--type`, `--name`, `--id`, `--source-file`, `--direction`, `--component-type` |
| [**hardis:doc:mkdocs-to-cf**](hardis/doc/mkdocs-to-cf.md)                             | Publish MkDocs-generated documentation to Cloudflare Pages                                                                                                      |
| [**hardis:doc:mkdocs-to-confluence**](hardis/doc/mkdocs-to-confluence.md)             | Synchronize MkDocs documentation to a Confluence space                                                                                                          |
| [**hardis:doc:mkdocs-to-salesforce**](hardis/doc/mkdocs-to-salesforce.md)             | Publish MkDocs documentation inside a Salesforce org (static resource, Visualforce page and Custom Tab)                                                         |
| [**hardis:doc:object-field-usage**](hardis/doc/object-field-usage.md)                 | Measure field-level data completeness across sObjects for documentation and cleanup planning                                                                    |
| [**hardis:doc:override-prompts**](hardis/doc/override-prompts.md)                     | Manage prompt override files for customizing AI-generated documentation output                                                                                  |
| [**hardis:doc:packagexml2markdown**](hardis/doc/packagexml2markdown.md)               | Convert a `package.xml` into a human-readable Markdown change summary                                                                                           |
| [**hardis:doc:plugin:generate**](hardis/doc/plugin/generate.md)                       | Generate reference documentation for a Salesforce CLI plugin                                                                                                    |
| [**hardis:doc:project2markdown**](hardis/doc/project2markdown.md)                     | Generate the full Salesforce project documentation as Markdown: objects, flows, profiles, Apex, LWC, packages, and more                                         |
| [**hardis:project:generate:flow-git-diff**](hardis/project/generate/flow-git-diff.md) | Generate a visual Flow diff markdown between two commits for deployment review                                                                                  |

### Org Utils

| Command                                                                                                       | What an agent can do                                                                                                              |
|---------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------|
| [**hardis:datacloud:extract:agentforce-conversations**](hardis/datacloud/extract/agentforce-conversations.md) | Export Agentforce conversation logs from Data Cloud for analysis                                                                  |
| [**hardis:datacloud:extract:agentforce-feedback**](hardis/datacloud/extract/agentforce-feedback.md)           | Export user feedback records from Agentforce sessions in Data Cloud                                                               |
| [**hardis:datacloud:sql-query**](hardis/datacloud/sql-query.md)                                               | Run ad-hoc or predefined SQL queries on Data Cloud objects                                                                        |
| [**hardis:org:community:update**](hardis/org/community/update.md)                                             | Programmatically publish or unpublish a Salesforce Community                                                                      |
| [**hardis:org:data:delete**](hardis/org/data/delete.md)                                                       | Delete data from a Salesforce org using an SFDMU workspace configuration                                                          |
| [**hardis:org:data:export**](hardis/org/data/export.md)                                                       | Export data from a Salesforce org using an SFDMU workspace configuration                                                          |
| [**hardis:org:data:import**](hardis/org/data/import.md)                                                       | Import structured data into a Salesforce org from an SFDMU workspace                                                              |
| [**hardis:org:files:export**](hardis/org/files/export.md)                                                     | Mass-download files attached to Salesforce records                                                                                |
| [**hardis:org:files:import**](hardis/org/files/import.md)                                                     | Mass-upload files and attach them to Salesforce records                                                                           |
| [**hardis:org:fix:listviewmine**](hardis/org/fix/listviewmine.md)                                             | Fix list views whose scope `Mine` must be replaced with `Everything` for deployment                                               |
| [**hardis:org:list:metadata**](hardis/org/list/metadata.md)                                                   | List the metadata components of a type (names and Ids), or the folders of a folder type. Flags: `--type`, `--folder`, `--refresh` |
| [**hardis:org:multi-org-query**](hardis/org/multi-org-query.md)                                               | Run a SOQL query against multiple orgs and aggregate results                                                                      |
| [**hardis:org:purge:apexlog**](hardis/org/purge/apexlog.md)                                                   | Delete accumulated Apex debug logs from an org                                                                                    |
| [**hardis:org:purge:flow**](hardis/org/purge/flow.md)                                                         | Delete obsolete Flow versions to reduce storage and technical debt                                                                |
| [**hardis:org:purge:profile**](hardis/org/purge/profile.md)                                                   | Remove permission attributes from Profiles after migrating to Permission Sets                                                     |
| [**hardis:org:test:agents**](hardis/org/test/agents.md)                                                       | Run Agentforce agent tests in the target org and report pass / fail results                                                       |
| [**hardis:org:test:apex**](hardis/org/test/apex.md)                                                           | Run Apex tests in the target org and report pass / fail / coverage results                                                        |
| [**hardis:org:user:activateinvalid**](hardis/org/user/activateinvalid.md)                                     | Fix `.invalid` email suffixes on sandbox users so they can log in                                                                 |
| [**hardis:org:user:freeze**](hardis/org/user/freeze.md)                                                       | Freeze user logins (temporarily suspend access without deactivating)                                                              |
| [**hardis:org:user:unfreeze**](hardis/org/user/unfreeze.md)                                                   | Unfreeze previously frozen users to restore their access                                                                          |
| [**hardis:org:user:unlink-security-key**](hardis/org/user/unlink-security-key.md)                             | Disconnect U2F / MFA registrations from users via automated Salesforce Setup                                                      |
| [**hardis:org:diagnose:mfa**](hardis/org/diagnose/mfa.md)                                                     | Audit MFA configuration gaps (enforcement, bypass perms, privileged users, SSO)                                                   |

### Metadata Utils

| Command                                                                                           | What an agent can do                                                                                                                                                                                                      |
|---------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [**hardis:misc:purge-references**](hardis/misc/purge-references.md)                               | Remove or replace stale string references across metadata files                                                                                                                                                           |
| [**hardis:org:generate:packagexmlfull**](hardis/org/generate/packagexmlfull.md)                   | Generate a complete `package.xml` covering all metadata in an org, including managed packages                                                                                                                             |
| [**hardis:packagexml:append**](hardis/packagexml/append.md)                                       | Merge additional `package.xml` files into the project's main package.xml                                                                                                                                                  |
| [**hardis:packagexml:remove**](hardis/packagexml/remove.md)                                       | Remove specific types or members from a `package.xml` file                                                                                                                                                                |
| [**hardis:packagexml:remove-managed**](hardis/packagexml/remove-managed.md)                       | Strip all managed-package items from a `package.xml`, preserving custom metadata on managed objects. Namespaces are auto-detected or supplied via `--namespaces`; the strategy is selectable with `--namespace-detection` |
| [**hardis:project:clean:emptyitems**](hardis/project/clean/emptyitems.md)                         | Remove empty metadata XML items that produce unnecessary deployment noise                                                                                                                                                 |
| [**hardis:project:clean:filter-xml-content**](hardis/project/clean/filter-xml-content.md)         | Filter out specific XML nodes from metadata files using configurable rules                                                                                                                                                |
| [**hardis:project:clean:flowpositions**](hardis/project/clean/flowpositions.md)                   | Normalize Flow element coordinates to reduce position-only git diffs                                                                                                                                                      |
| [**hardis:project:clean:hiddenitems**](hardis/project/clean/hiddenitems.md)                       | Remove metadata items that are hidden / private in the org and not deployable                                                                                                                                             |
| [**hardis:project:clean:listviews**](hardis/project/clean/listviews.md)                           | Remove list views referencing unavailable fields or objects                                                                                                                                                               |
| [**hardis:project:clean:manageditems**](hardis/project/clean/manageditems.md)                     | Remove managed package metadata items from the local project                                                                                                                                                              |
| [**hardis:project:clean:minimizeprofiles**](hardis/project/clean/minimizeprofiles.md)             | Strip profiles down to the minimum permissions needed for the project                                                                                                                                                     |
| [**hardis:project:clean:orgmissingitems**](hardis/project/clean/orgmissingitems.md)               | Remove metadata from the project that is absent from the target org                                                                                                                                                       |
| [**hardis:project:clean:profiles-extract**](hardis/project/clean/profiles-extract.md)             | Extract profile access data into CSV / Excel persona-centric reports                                                                                                                                                      |
| [**hardis:project:clean:references**](hardis/project/clean/references.md)                         | Remove hardcoded user references, minimize profiles, and apply other automated cleaning rules                                                                                                                             |
| [**hardis:project:clean:retrievefolders**](hardis/project/clean/retrievefolders.md)               | Retrieve report and dashboard folder metadata to keep the project in sync with the org                                                                                                                                    |
| [**hardis:project:clean:sensitive-metadatas**](hardis/project/clean/sensitive-metadatas.md)       | Remove sensitive values (credentials, tokens) from metadata before committing                                                                                                                                             |
| [**hardis:project:clean:standarditems**](hardis/project/clean/standarditems.md)                   | Remove references to standard Salesforce items not needed in the project                                                                                                                                                  |
| [**hardis:project:clean:systemdebug**](hardis/project/clean/systemdebug.md)                       | Strip `System.debug()` statements from Apex code before deployment                                                                                                                                                        |
| [**hardis:project:clean:xml**](hardis/project/clean/xml.md)                                       | Remove XML elements using glob patterns and XPath expressions                                                                                                                                                             |
| [**hardis:project:convert:profilestopermsets**](hardis/project/convert/profilestopermsets.md)     | Convert Profile permissions into equivalent Permission Sets                                                                                                                                                               |
| [**hardis:project:fix:profiletabs**](hardis/project/fix/profiletabs.md)                           | Manage tab settings inside profile XML files                                                                                                                                                                              |
| [**hardis:project:fix:v53flexipages**](hardis/project/fix/v53flexipages.md)                       | Fix Flexipage metadata incompatibilities introduced by API v53                                                                                                                                                            |
| [**hardis:project:generate:bypass**](hardis/project/generate/bypass.md)                           | Generate bypass custom permissions and fields for automations on selected sObjects                                                                                                                                        |
| [**hardis:project:metadata:activate-decomposed**](hardis/project/metadata/activate-decomposed.md) | Activate decomposed metadata support for all supported types in the project                                                                                                                                               |

### Package

| Command                                                                 | What an agent can do                                                     |
|-------------------------------------------------------------------------|--------------------------------------------------------------------------|
| [**hardis:package:create**](hardis/package/create.md)                   | Scaffold a new Salesforce package definition                             |
| [**hardis:package:install**](hardis/package/install.md)                 | Install a managed or unlocked package by its `04t` ID                    |
| [**hardis:package:mergexml**](hardis/package/mergexml.md)               | Merge multiple `package.xml` files into one                              |
| [**hardis:package:version:create**](hardis/package/version/create.md)   | Build a new immutable package version                                    |
| [**hardis:package:version:list**](hardis/package/version/list.md)       | List all available versions of a package with their IDs and status       |
| [**hardis:package:version:promote**](hardis/package/version/promote.md) | Promote a package version to released status for production installation |

### Miscellaneous

| Command                                                                                 | What an agent can do                                                                                                                          |
|-----------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------|
| [**hardis:auth:login**](hardis/auth/login.md)                                           | Log in to a Salesforce org interactively or via JWT / connected-app OAuth                                                                     |
| [**hardis:cache:clear**](hardis/cache/clear.md)                                         | Clear the sfdx-hardis local cache (useful when encountering stale metadata or config data)                                                    |
| [**hardis:config:get**](hardis/config/get.md)                                           | Read and display the merged project / branch / user configuration for the current project                                                     |
| [**hardis:config:org-init**](hardis/config/org-init.md)                                 | Return the org initialization steps and the scratch org definition of the project as JSON                                                     |
| [**hardis:doctor**](hardis/doctor.md)                                                   | Gather local install info and print a ready-to-paste report plus a pre-filled GitHub issue URL                                                |
| [**hardis:git:artifacts:download**](hardis/git/artifacts/download.md)                   | Download the report files a CI job published as artifacts (GitHub, GitLab, Azure DevOps)                                                      |
| [**hardis:git:pull-requests:extract**](hardis/git/pull-requests/extract.md)             | Extract Pull Request data from GitHub, GitLab, or Azure DevOps for reporting and auditing                                                     |
| [**hardis:mdapi:deploy**](hardis/mdapi/deploy.md)                                       | Deploy a Metadata API format directory or zip to a Salesforce org                                                                             |
| [**hardis:mdapi:read**](hardis/mdapi/read.md)                                           | Read complete metadata files with the CRUD-based Metadata API, for types a file-based retrieve returns incomplete (Profile, Permission Set)   |
| [**hardis:mdapi:upsert**](hardis/mdapi/upsert.md)                                       | Push local source files whole with the CRUD-based Metadata API, the mirror of `hardis:mdapi:read`                                             |
| [**hardis:misc:custom-label-translations**](hardis/misc/custom-label-translations.md)   | Isolate and export specific custom label translations                                                                                         |
| [**hardis:misc:servicenow-report**](hardis/misc/servicenow-report.md)                   | Retrieve Salesforce user stories and enrich them with ServiceNow data                                                                         |
| [**hardis:misc:toml2csv**](hardis/misc/toml2csv.md)                                     | Convert TOML structured data files to CSV format for reporting                                                                                |
| [**hardis:org:connect**](hardis/org/connect.md)                                         | Authenticate to an existing Salesforce org and register it in the local project config                                                        |
| [**hardis:org:configure:generic-prompt**](hardis/org/configure/generic-prompt.md)       | Deploy the `SfdxHardisGenericPrompt` prompt template to the org given by `--target-org`                                                       |
| [**hardis:org:create**](hardis/org/create.md)                                           | Provision a new sandbox with the automated setup steps defined in project config                                                              |
| [**hardis:org:init**](hardis/org/init.md)                                               | Run the org initialization steps of the project on an existing scratch org or sandbox                                                         |
| [**hardis:org:retrieve:agent**](hardis/org/retrieve/agent.md)                           | Retrieve an Agentforce agent version with its dependencies and add it to `manifest/package.xml`                                               |
| [**hardis:org:retrieve:sources:dx**](hardis/org/retrieve/sources/dx.md)                 | Retrieve metadata from an org in SFDX source format                                                                                           |
| [**hardis:org:retrieve:sources:dx2**](hardis/org/retrieve/sources/dx2.md)               | Pull metadata from any org with fine-grained control via `package.xml`                                                                        |
| [**hardis:org:retrieve:sources:metadata**](hardis/org/retrieve/sources/metadata.md)     | Retrieve metadata using Metadata API format into the local project                                                                            |
| [**hardis:org:retrieve:sources:retrofit**](hardis/org/retrieve/sources/retrofit.md)     | Retrofit an existing org into an SFDX project by retrieving all current metadata                                                              |
| [**hardis:project:deploy:cancel**](hardis/project/deploy/cancel.md)                     | Cancel in the org the deployment simulation of a cancelled CI job                                                                             |
| [**hardis:project:deploy:notify**](hardis/project/deploy/notify.md)                     | Send deployment or simulation status notifications to configured team channels                                                                |
| [**hardis:project:deploy:quick**](hardis/project/deploy/quick.md)                       | Quickly deploy a previously validated set of changes                                                                                          |
| [**hardis:project:deploy:simulate**](hardis/project/deploy/simulate.md)                 | Dry-run a deployment to check what would be deployed without touching the org                                                                 |
| [**hardis:project:deploy:sources:metadata**](hardis/project/deploy/sources/metadata.md) | Deploy sources in Metadata API format to a target org                                                                                         |
| [**hardis:project:deploy:start**](hardis/project/deploy/start.md)                       | Run a full deployment pipeline (sfdx-hardis wrapper for `sf project deploy start`) with error tips                                            |
| [**hardis:project:deploy:validate**](hardis/project/deploy/validate.md)                 | Check-only validate a deployment without applying changes to the org                                                                          |
| [**hardis:project:generate:gitdelta**](hardis/project/generate/gitdelta.md)             | Generate a `package.xml` delta from git history using sfdx-git-delta                                                                          |
| [**hardis:scratch:create**](hardis/scratch/create.md)                                   | Provision a complete scratch org including package installation, metadata deployment, and data initialization                                 |
| [**hardis:scratch:delete**](hardis/scratch/delete.md)                                   | Delete one or more scratch orgs to free up limits                                                                                             |
| [**hardis:scratch:pool:create**](hardis/scratch/pool/create.md)                         | Configure a scratch org pool. Optional flags: `--storage-service` (default `gitProvider`), `--max-scratch-orgs` (default 5)                   |
| [**hardis:scratch:pool:localauth**](hardis/scratch/pool/localauth.md)                   | Authenticate locally to a scratch org fetched from the pool                                                                                   |
| [**hardis:scratch:pool:refresh**](hardis/scratch/pool/refresh.md)                       | Rebuild and replenish all scratch orgs in the configured pool                                                                                 |
| [**hardis:scratch:pool:reset**](hardis/scratch/pool/reset.md)                           | Empty and reinitialize the scratch org pool (full rebuild)                                                                                    |
| [**hardis:scratch:pool:view**](hardis/scratch/pool/view.md)                             | Display pool status: capacity, available, expired, and in-use orgs                                                                            |
| [**hardis:source:deploy**](hardis/source/deploy.md)                                     | Deploy local SFDX project sources to a Salesforce org                                                                                         |
| [**hardis:ticket:get**](hardis/ticket/get.md)                                           | Fetch one JIRA, Azure Boards, ServiceNow or Aha! ticket in full, as JSON and optionally as a markdown extract, before implementing it         |
| [**hardis:ticket:post-comment**](hardis/ticket/post-comment.md)                         | Post a markdown comment on one or several tickets. Required: `--id` and `--message` or `--file`; `--marker` updates the comment posted before |
| [**hardis:source:push**](hardis/source/push.md)                                         | Push local SFDX sources to a scratch org                                                                                                      |
| [**hardis:source:retrieve**](hardis/source/retrieve.md)                                 | Retrieve metadata from an org and update local SFDX sources                                                                                   |

---

## See Also

- [llms.txt](https://sfdx-hardis.cloudity.com/llms.txt): every page of this documentation, its commands and its settings, with a one-line description each, for a coding agent to read
- [Using AI Coding Agents (Detailed Guide)](salesforce-devops-agent-skills.md): step-by-step skills for Claude Code, Copilot, and other agents
- [Coding Agent Auto-Fix](salesforce-deployment-agent-autofix.md): auto-fix deployment errors with AI agents
- [AI Setup](salesforce-ai-setup.md): configure LLM providers (Claude, OpenAI, Gemini, Ollama) for sfdx-hardis AI features
- [Deployment Agent](salesforce-deployment-agent-home.md): AI-assisted deployment error resolution
