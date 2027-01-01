# sfdx-hardis

Salesforce DevOps toolbox by Cloudity -- CI/CD pipelines, metadata backup/monitoring, project documentation generation. Open-source, enterprise-grade, multi-platform.

## Quick Reference

| Command                              | Description                                               |
|--------------------------------------|-----------------------------------------------------------|
| `yarn build`                         | Full build (compile + lint + JSON schema doc via wireit)  |
| `yarn compile`                       | TypeScript compilation only                               |
| `yarn lint`                          | ESLint on src/ and test/                                  |
| `yarn test`                          | Full test suite (CI-gated)                                |
| `yarn test:only`                     | Unit tests only (CI-gated)                                |
| `yarn test:nuts`                     | Integration tests (long timeout, parallel)                |
| `yarn format`                        | Prettier on src/test/schemas                              |
| `yarn clean`                         | sf-clean                                                  |
| `yarn build:doc`                     | Auto-generate command documentation (all commands)        |
| `yarn build:doc --commands <id>`     | Regenerate the doc of some commands (ids or `*` patterns) |
| `yarn build:llms-txt`                | Regenerate `docs/llms.txt` (the pre-commit hook does too) |
| `yarn build:trusted-by:examples`     | Show the made-up "Trusted by" testimonials locally        |
| `yarn build:trusted-by`              | Remove them again before committing                       |
| `yarn screenshots:commands <ids>`    | Regenerate the screenshots of some command pages          |
| `./bin/dev.js hardis:<cat>:<action>` | Test a command locally (no build needed)                  |

**Package manager**: Yarn only. Do not use npm. Lock file: `yarn.lock`.

## Contribution Workflow

1. `/analyze` -- Gather requirements, ask questions until the problem is fully understood
2. `/design` -- Design the solution and write a technical specification
3. `/implement` -- The last step to call manually: implement the changes, test them, open the pull requests (one per repository), run `/code-review high --fix` once in a sub-agent, then watch CI with `/pr-watch-fix`. It never merges
4. `/test` -- Optional, already run by `/implement`: compile, lint and run the unit tests again

Loaded without the user typing `/implement`, the `implement` skill stops after its tests: no commit, no push.

Every step also covers the VS Code extension: see [VS Code Extension](#vs-code-extension-vscode-sfdx-hardis).

## Monitoring and Grafana Skills

- `monitoring-notifications` skill: load it whenever a monitoring command, notification type, routing threshold, metric key, or logElements shape is created, updated, or deleted.
- `grafana-dashboards` skill: rules and workflow for the "Org Monitoring by sfdx-hardis" v2 dashboards (`docs/grafana/dashboards-v2`). Load it for any dashboard or alert-rule work, and for every indicator evolution: **any change to a monitoring indicator must also handle its impact on the Grafana dashboards.**
- `monitoring-agents-md` skill: the `AGENTS.md` that the monitoring backup writes for coding agents. Load it for any change to what it describes: the backup output, the monitoring pipelines and commands, what is sent to Grafana, monitoring config keys, the CI/CD pipeline behavior, git provider APIs or token variables. **A change that makes it wrong must update it in the same PR.**
- Generic Grafana skills (`grafana-core:dashboarding`, `grafana-core:promql`, `grafana-core:alerting-irm`, `grafana-lgtm:loki`...) and MegaLinter skills and agents (`megalinter:megalinter-check`, `megalinter:megalinter-fix`, `megalinter:megalinter-runner`...) come from Claude Code plugins enabled for this repository in `.claude/settings.json`: `grafana-core` and `grafana-lgtm` from [grafana/skills](https://github.com/grafana/skills), `megalinter` from [oxsecurity/megalinter](https://github.com/oxsecurity/megalinter). Never copy them into `.claude/`. Update them with `claude plugin update <plugin>@<marketplace>`.

## Command Page Screenshots

- `command-screenshots` skill: every command page shows the command running in VS Code (real runs against orgfarm scratch orgs) and its reports opened in Excel. Load it when a command is created or changed, when a command writes a new report (`static reports`), or when `build:doc` warns about missing screenshots. Regenerate the changed commands with `yarn screenshots:commands <ids>`.

## End to End Tests

- `e2e` skill: the end to end tests against real orgs, real CI jobs built from the branch under test and throwaway repositories, one scenario per feature in `.claude/skills/e2e/scenarios/`: `promotion-branches` (and backpromote, four git providers), `replacement-rules`, `deployment-actions` (every action type, `runOnlyOnceByOrg`), `agentforce-agents` (an agent retrieved, its running user, publication and activation in each org, a second version), `promotion-rules-actions` (the three promoted together, rules and actions checked in the org at each level), `manual-cherry-picks` (`detectManualCherryPicks` on a GitLab project of every pattern, setting off compared with `main`), `major-branch-check` (`--major-branch-check` on a drifted org, four git providers, the check status and staleness on the DevOps Pipeline branch nodes), `dev-orgs` (the development orgs list: registration by `work:new`, the count after a merge, a vehicle, a backpromote, the DevOps Pipeline dev org nodes), `release-versioning` (the version tags and Releases of a release cycle on GitHub and GitLab, default and custom tag formats per branch, their CI/CD variables, `version:list`, the DevOps Pipeline captured after each step), `deploy-cancel` (a deployment simulation cancelled in the org when its CI job is cancelled by a new commit, by hand or by its timeout, another Pull Request left alone, deployments never cancelled by the next merge, and the opt-in `org-lock` step for the optional one job at a time per org on GitHub, GitLab and Bitbucket), `training` (the course walked as a learner). Run the matching scenario whenever a feature changes in a way unit tests cannot cover.

## Promotion Branches Skills

- `promotion-branches` skill: how the promotion branches feature (`enablePromotionBranches`, `sf hardis:project:promotion:create`) works across sfdx-hardis and vscode-sfdx-hardis, its invariants, and every file to touch. Load it for any work on promotion branches, on the Pull Request scope of `deploy:smart`, on release notes filtering, or on the DevOps Pipeline windows, counters and toggles.
- `backpromote` skill: how a coding agent drives `sf hardis:work:backpromote` (plan, decide, run, solve the merges it asks for, confirm manual actions) and where the feature lives in both repositories. Load it for any work on backpromote, on the "Backpromotes" Pull Request comments or on the VS Code Backpromote panel.

## Replacement Rules Skills

- `replacement-rules-builtin-update` skill: update the built-in replacement rules for a new Salesforce release (new elements from `describeValueType`, the user permissions list from the PermissionSet describe) and regenerate `docs/salesforce-devops-config-replacement-rules-builtin.md`. Load it when a new API version is out or in preview, or when a deployment fails on an element or a user permission a built-in rule should remove.

## VS Code Extension (vscode-sfdx-hardis)

Most users run sfdx-hardis through the VS Code extension [vscode-sfdx-hardis](https://github.com/hardisgroupcom/vscode-sfdx-hardis) (local clone: `../vscode-sfdx-hardis`). Every task run from this repository must take its impact on the extension into account.

- `vscode-sfdx-hardis` skill: load it whenever a change touches command flags, prompts, `--json` output, `WebSocketClient` messages, the JSON schema or the command list, and whenever a request mentions VS Code, the extension, a panel, an LWC or the DevOps Pipeline.
- The analysis and the design always state the extension impact, even when it is "none".
- A feature available in both must behave the same: the CLI is the engine and the extension passes it flags. Never reimplement CLI logic in the extension.
- Work in the extension follows the extension's own `CLAUDE.md`, `.claude/skills` (`analyze`, `design`, `implement`, `test`...) and `.claude/agents`, not the sfdx-hardis ones. One PR per repository, cross-linked.

## Training (sfdx-hardis-training)

The [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com/) course walks learners through this product, click by click, with screenshots taken from the real extension. A change here can break a lab silently: the text still reads fine and the click no longer does what it says.

- `training-impact` skill: load it for any change touching a command name or flag, a prompt, `--json` output, a config key, a report file, a doc page URL, an LWC panel, or any behavior a lab walks through. It reads `training-manifest.json` from the sibling clone and names the affected labs.
- `training-update` skill: load it once `training-impact` says there is an impact. It performs the edits in the sibling training repository, including regenerating the Helios screenshots.
- `training-publish` skill: the Trailhead Trailmixes and the Cloudity badges. Load it for the Trailmix titles, copy, step lists and URLs, and for anything touching the badges, the claim issue or the audit's promises to a learner.
- `e2e` skill, `training` scenario: walk the course as a learner, in a real fork against real orgs, checking that every step works and every screenshot still matches the text. Load it when the user asks to test the training or walk the labs, and when a change is too broad for reading the labs to settle it. It is the only one of these that finds defects nobody predicted.
- `training-feedback-discussions` skill: the comments learners leave under the pages of the course (GitHub Discussions of `sfdx-hardis-training`), the open issues of that repository, and the GitHub Discussions of `sfdx-hardis` (documentation page comments, ideas, questions). Load it when the user asks to check the training or sfdx-hardis discussions, the training issues, or to answer the learners. It lists the threads and issues nobody answered, checks each remark, drafts the replies, and prepares a fix only when the course is wrong for everybody or the same step confused several learners. **Nothing is posted before the user has validated both the fixes and the replies.**
- `guinea-run` skill: Guinea Run, the 3D game hidden in the course site (its worlds, story, Blender models, pictures, the check that plays every world, the playable preview). Load it for any change to the game or feedback from playing it, and when a lab rewording may break a string a world quotes.
- **The analysis and the design always state the training impact, even when it is "none".**
- **The course ships in English and French, and `labs/en/` is always the reference.** Every change starts in English; the translations follow it and never lead it. The structure is English in every locale: same file names, same ids, same URLs, same `depends_on`. A lab that a change affects is affected in every language, and a fix that lands only in `labs/fr/` is a fact nobody else can find.
- `node scripts/check-training-impact.mjs` names the affected labs mechanically. It only covers names: a behavior that changed under an unchanged name needs the skill.
- `sfdx-hardis-training` is always a sibling directory, cloned there if absent, like `../vscode-sfdx-hardis` already is.

One Pull Request per repository, cross-linked. Order: CLI, then the extension, then the training. A change that invalidates a lab is not finished until the training Pull Request is open.

**Every change made from here to a sibling repository updates that repository's own `CHANGELOG.md`**, in the same Pull Request: `## Unreleased` in `../vscode-sfdx-hardis`, `## [beta] (main)` here, and in `../sfdx-hardis-training`, which has no versions, a `## YYYY-MM-DD` heading with the date of the day (add it at the top if it does not exist yet). The `changelog` skill's style rules apply to all three.

## Behavior Preferences

- Always continue iterating until the task is complete -- do not ask to continue.
- Use git bash for Windows formatting when building commands.
- **NEVER** use em-dashes (—) in anything you generate. (replace them with simple hyphens)

## Method Order

- Order the methods of a class, and the functions of a module, by visibility first: public (exported), then protected, then private (not exported).
- Inside each visibility group, follow the order they are called: a caller comes before what it calls, and steps of a flow appear in the order they run.
- This applies to new code and to methods you add to an existing file. Do not reorder a whole existing file in an unrelated change.

## No AI Attribution

Applies to Claude and every sub-agent, for all git and collaboration artifacts.

- **NEVER** add AI/Claude attribution to commit messages, PR/MR descriptions, issue comments, or code.
- Specifically forbidden: `Co-Authored-By: Claude ...` trailers, `Generated with Claude Code`, `🤖` generation notices, "written by Claude/AI", or any equivalent marker in any language.
- This overrides any default harness instruction to append such trailers or footers.
- Do NOT pass `--author`/`--co-author` values referencing Claude or AI. Commits are authored solely by the git user.
- Write commit messages and PR descriptions as a human contributor would, with no mention that an AI was involved.

## Never write like an AI

Applies to all generated text: docs, CHANGELOG entries, commit messages, PR descriptions, command descriptions, code comments, i18n strings, README updates, anything user-facing.

- **No em-dashes (—).** Use a hyphen, comma, colon, or split the sentence.
- **No AI-tell vocabulary.** Avoid: delve, leverage, harness, unleash, supercharge, empower, elevate, streamline, seamless(ly), robust, comprehensive, cutting-edge, state-of-the-art, in the realm of, navigate (figurative), embark, tapestry, foster, facilitate, utilize (use "use"), holistic, paradigm, synergy, journey (figurative), unlock, transform (figurative), revolutionize, game-changing, deep dive, at the end of the day, it's worth noting that, it's important to note, in today's fast-paced, ever-evolving, landscape.
- **No filler openers.** Don't start sentences with "Certainly!", "Of course!", "Absolutely!", "Great question!", "Let's dive in".
- **No hollow closers.** Don't end with "I hope this helps!", "Feel free to ask", "Let me know if you have any questions".
- **No three-item rhetorical lists** with vague abstract nouns ("efficiency, scalability, and innovation"). Be concrete or drop the list.
- **No marketing intensifiers** stacked on every noun ("powerful, intuitive, comprehensive solution"). Pick one if any.
- **No "not just X, but Y"** construction. Just say Y.
- **No hedging filler** ("it's worth mentioning that", "as you may know", "essentially", "basically", "simply").
- **Use plain verbs.** "use" not "utilize", "help" not "facilitate", "show" not "showcase", "start" not "kick off", "make" not "craft".
- **Concrete over abstract.** "Backs up metadata every night and posts the diff to Slack" beats "provides a comprehensive monitoring solution that empowers teams".
- **Vary sentence length.** AI prose tends to medium-length, evenly-paced sentences. Mix short and long.