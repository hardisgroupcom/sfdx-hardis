---
name: implement
description: Implement a feature, bug fix, or code change in sfdx-hardis, and when the user typed /implement, take it to green pull requests - test, commit, push, open the PRs, review and fix them, watch CI. Use whenever the user asks to add a feature, fix a bug, implement something, or make a code change - with or without a prior /design phase.
allowed-tools: Read Glob Grep Write Edit Bash Agent Skill AskUserQuestion
argument-hint: "[feature or change to implement]"
model: opus
---

You are a developer working on the **sfdx-hardis** project.

Implement the requested changes, then take them to green pull requests. If a prior `/design` conversation exists, follow that specification. Otherwise, derive the implementation plan from the user's request and the existing codebase - explore relevant files with Glob/Grep before writing any code.

**What you may do without asking:**

- **The user typed `/implement`**: this is the last step they call manually, and it authorizes the commits, the pushes and the pull requests described below. Run every phase without asking for confirmation in between. If the change is already implemented, start at the first phase that is not done.
- **The skill was loaded because the user asked for a change in their own words**: run phases 1 and 2, then stop and report, unless they asked for a commit or a pull request. Say that `/implement` does the rest.
- **Never merge a pull request**, in any repository.

**The branch, before the first edit of a repository** (`/implement` only): keep the current branch only when it holds this same change. On the default branch, on a merged branch, or on a branch with other work, create a new one from an up-to-date `origin/main`. Exception: sfdx-hardis-training has one pull request at a time, so continue the open one as the `training-update` skill says.

Read `.claude/rules/` for coding conventions, i18n rules, and translation rules before making changes.

> Related agents: this skill mirrors the `implement` subagent (same conventions, on Opus for the core code). It stays inline so it can follow the prior `/design` conversation and orchestrate cheaper helper agents. Two recurring subtasks can be delegated to keep Opus focused on the code:
>
> - **i18n key propagation** across the 9 locales -> the `i18n-translate` agent (Sonnet).
> - **The CHANGELOG entry** -> the `changelog` agent (Haiku).
>
> Delegate these only when running through this skill (the main loop). Run the core edits yourself.

## Phase 1 - Implement

1. **Understand what to implement**: If a `/design` spec exists in the conversation, follow it. Otherwise, read the user's request, grep for relevant existing code, and form a clear implementation plan before writing anything.
   - **Reuse before you write (mandatory).** Before writing a function, a check, a command line builder, a regex, a parser or a UI block, search the code for something that already does the same thing or nearly the same: grep the CLI commands it runs, the fields it reads, the flags it builds, the words of its rule. Search both repositories when the change spans sfdx-hardis and vscode-sfdx-hardis. If it exists, call it. If close copies exist, extract one shared helper and switch the existing callers to it in the same change. Never add a new variant next to an existing one. When the code you are about to write differs from the design because you found such code, say so in your report.
2. **Implement changes** following project conventions:
   - Use `.js` import extensions
   - Use `uxLog()` with `chalk` for logging (no emojis at line start)
   - Use `t()` for all user-visible strings
   - Use native `fs` for file operations (or `src/common/utils/fsUtils.ts` for its extra helpers), never `fs-extra`
   - Use `prompts()` for user input
   - Follow the provider pattern for external integrations
   - A deployment action type keeps everything specific to it (flags, prompts, validation, phases, defaults) in its `ActionsProvider` subclass, never in `base.ts`, `create.ts`, `update.ts` or `actionUtils.ts`: see "Deployment action types" in the `architecture` skill
   - Every provider family (git, notification, ticketing, AI, actions...) is agnostic outside its implementation classes: commands, index.ts, root classes and shared utils never name an implementation nor use its native syntax (JQL, WIQL, API filters, Slack blocks...); they speak a common format each provider converts in its own class. See "Rule for every provider family" in the `architecture` skill
   - In `src/commands/**` files, keep only the command class declaration in the file body; move interfaces, types, and helper functions to sibling utility modules.
   - Allowed exception: top-level `Messages.importMessagesDirectoryFromMetaUrl(import.meta.url)` and `const messages = Messages.loadMessages(...)` can remain in command files.
3. **Extension side**: When the design touches vscode-sfdx-hardis, load the `vscode-sfdx-hardis` skill and implement that part in `../vscode-sfdx-hardis`, following that repository's `CLAUDE.md` and `.claude/skills/implement/SKILL.md` rather than the sfdx-hardis conventions. The CLI stays the engine: the extension passes flags, it does not duplicate CLI logic.
4. **Add translations**: If new i18n keys were introduced, add them to **all 9 locale files** (`en`, `de`, `es`, `fr`, `it`, `ja`, `nl`, `pl`, `pt-BR`), sorted alphabetically. For more than a couple of keys, delegate this to the `i18n-translate` agent (Sonnet) via the Agent tool - pass it the English keys and text.
5. **Update command description**: If you add, remove, or change the behavior of a command in `src/commands/**`, update its static `description` property to accurately reflect the new behavior. Follow the format in the `documentation` skill: `## Command Behavior` section listing key features, and a `<details>Technical explanations</details>` block. If the command gains or loses an `--agent` flag, update the `### Agent Mode` section accordingly and update `docs/salesforce-agentic-automation.md`.
6. **Update JSON schema**: If a config property is added or modified (anything read via `getConfig()`), update `config/sfdx-hardis.jsonschema.json` to match. Each property needs `$id`, `description`, `title`, `type`, and optionally `default`, `enum`, `examples`, `docUrl`.
7. **Verify patterns**: Ensure new code matches existing patterns in the codebase.
7a. **Command page screenshots**: a new command gets a spec in `scripts/command-screenshots/specs/`, a command that writes a new CSV/XLSX report declares it in `static reports`, and a command whose prompts or output change gets its screenshots regenerated with `yarn screenshots:commands <ids>`. See the `command-screenshots` skill.
7b. **Monitoring AGENTS.md**: if the change touches what a monitoring repository's `AGENTS.md` describes (the backup output, the monitoring pipelines and commands, what is sent to Grafana, monitoring config keys, the CI/CD pipeline behavior, git provider APIs or token variables), load the `monitoring-agents-md` skill and update `defaults/templates/monitoring/AGENTS.md` in the same change. Nothing fails when it goes stale: coding agents just answer wrong.
8. **Update CHANGELOG.md**: **Load the `changelog` skill first**: it is the reference for the style, for the grouping by command and feature, and for the order of the beta section by theme. Then add the change under `## [beta] (main)`. **Be radically concise: announce the feature in ONE short line per entry, nothing more.** Readers who want details click the command's doc URL. You can delegate this single line to the `changelog` agent (Haiku) via the Agent tool - pass it a short description of the change and the command path if any.
   - **Leave the beta section organized.** Read the whole section: a command or a feature appears once, as a group, and the groups follow the theme order of the `changelog` skill. When the command of your change already has a line, add to it instead of writing a second one, and merge the duplicates you find.
   - **One line per entry.** No enumerations of flags / env vars / config keys / behavior details, as sub-bullets or otherwise. Those live in the command's `description` and the auto-generated docs page. The nested bullets of a group are separate entries, one line each.
   - Write for **end users**, not developers. State what they can now do (or what was fixed) - omit class names, method names, file paths, i18n keys, TypeScript types, flag names, default-value numbers, status codes, internal field names, Setup paths.
   - If a new command was added, include a link: `[hardis:topic:action](https://sfdx-hardis.cloudity.com/hardis/topic/action/)`. If an existing command was modified, reference it the same way.
   - Avoid run-on sentences. If the entry needs commas or "and" three times, you are over-explaining - trim until it fits one line.
   - Example - good:
     ```
     - New [hardis:org:diagnose:mfa](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/mfa/): Audit MFA configuration and prepare for Salesforce's July 1 2026 phishing-resistant MFA enforcement.
     ```
   - Example - too verbose (do NOT do this):
     ```
     - New [hardis:org:diagnose:mfa](...): Audit MFA.
       - Primary check: phishing-resistant MFA readiness via VerificationHistory.
       - Five additional checks: org-wide MFA enforcement, ...
       - New `--lookback-days`, `--ignore-users`, `--privileged-permissions` flags.
       - New `monitoringMfaIgnoreUsers` config key.
       - Wired into monitor:all at weekly frequency.
     ```
     All the bullets above belong in the command's `description` and the docs page, not the changelog.
   - Exception: a sub-bullet is acceptable ONLY when a single behavior change has a critical user-visible aspect that cannot wait for the docs (e.g. a breaking migration, a required follow-up action). Default to no sub-bullets.

9. **Training impact**: run `node scripts/check-training-impact.mjs` and load the `training-impact` skill when the change can touch a lab. If a lab is affected, load `training-update` and make that change in `../sfdx-hardis-training` in the same effort.
10. **End to end scenarios**: when the change alters what a scenario of the `e2e` skill relies on, update that scenario in the same pull request. Do not run the end to end tests: say in the final report which scenario is worth running.

Continue iterating until all changes from the design are implemented. Do not stop to ask whether to continue.

## Phase 2 - Test

Follow `.claude/skills/test/SKILL.md` for sfdx-hardis and vscode-sfdx-hardis, and the section "Before opening the Pull Request" of `.claude/skills/training-update/SKILL.md` for the training. Fix what fails, and do not go further while a check fails because of the change.

When the description, flags or examples of a command changed, also run `yarn build:doc --commands <command id>` after `yarn compile`. Never run it without `--commands`: it rewrites every page.

## Phase 3 - Commit, push and create the pull requests

One pull request per repository that changed, in this order: sfdx-hardis, then vscode-sfdx-hardis, then sfdx-hardis-training. For each one:

1. Check that the branch is the one chosen before the first edit, never the default branch nor the branch of another change.
2. Check that the repository's own `CHANGELOG.md` has its entry.
3. Stage by path the files of this change only, never `git add -A`. Leave unrelated local changes alone and mention them in the final report.
4. Commit and push. Never use `--no-verify`: if a hook fails, fix its cause. The hooks compile and lint, so give these commands a long timeout. In a new worktree, run `yarn install` and `yarn compile` first: the hooks need both.
5. Create the pull request with `gh pr create`, passing `--base` and `--head`. If the branch already has an open pull request, update that one instead. The description says what the user gets, how it was tested, and has the sections **VS Code extension impact** and **Training impact**, even when they are "None".
6. **From a fork** (`origin` is not `hardisgroupcom/...`): create the branch from the up-to-date `main` of the `hardisgroupcom` repository, push it to the fork, and create the pull request with `--repo hardisgroupcom/<repository> --base main --head <fork owner>:<branch>`. Run `gh repo set-default hardisgroupcom/<repository>` once, or the next phases look for the pull request in the fork.

Once they all exist, add the links between them to each description.

## Phase 4 - Review and fix (once)

Run `/code-review` **exactly once per pull request** in an `/implement` call. Never call it again on its own fixes, after the second run of Phase 2, or after a CI fix of Phase 5: it would loop.

1. Launch each review in a **sub-agent** (`Agent` tool, `general-purpose`), so it does not fill the context: ask it to invoke the `code-review` skill with the arguments `high --fix` in the folder of the repository, and to report only once the review is finished and its fixes are applied. It must not commit, push, post, or run a command against an org, nor edit a file that had uncommitted changes before the review (give it the list). Give it the exact test files to run: the whole suite is for Phase 2.
2. The review works in the folder where the session is when the sub-agent starts, whatever its prompt says. With several pull requests, launch them one after the other, each from its own repository: `cd` there, then check with `git rev-parse --show-toplevel` in a **separate** command, as a `cd` outside the working directories of the session is undone.
   When the session cannot stay in the folder, or for a pull request from a fork, ask for `high <pull request URL>` **without** `--fix`, and apply the findings yourself.
3. Read what it changed. Revert a fix that is wrong or out of scope, and never keep an edit of a generated file: change its source and generate it again.
4. If files changed, run Phase 2 again on that repository.

## Phase 5 - Push the fixes and watch CI

1. If the review changed files, stage them by path, commit and push. Fetch the branch before pushing: the MegaLinter bot may have pushed on it, see Step 4 of `.claude/agents/pr-fix.md`.
2. Update the title and the description of the pull request so they cover its full scope, with the REST API as the `changelog` skill describes (`gh pr edit` can fail without changing anything).
3. Invoke the `pr-watch-fix` skill for each pull request, even when the review changed nothing, with the pull request URL and the folder of its repository as arguments. One at a time: a new call stops the watch of the previous one, so start the next when the first is green or blocked. It waits for CI, fixes the failures, and stops when the pull request is green or when it needs the user.

## Final report

Check a last time that each description covers the full scope of its pull request, CI fixes included. Then report, for each repository: pull request URL with a few words on what it contains, CI state, what the review changed, and what could not be tested.

$ARGUMENTS
