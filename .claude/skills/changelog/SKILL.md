---
name: changelog
description: Style rules for CHANGELOG.md entries, and how the beta section is organized (headlines of the major features first, then one group per command or feature, groups ordered by theme, under theme headers once the section is big). Load it before any edit of CHANGELOG.md - when the user asks to update, add to, or write entries, and at the changelog step of the implement skill and agent.
user-invocable: false
---

# CHANGELOG Style

CHANGELOG.md entries are read by **end users** (Salesforce admins, devs, ops) deciding whether to upgrade. They are not internal dev notes.

## Rules

- **Stay concise.** One short bullet per change. One sentence is the target. No paragraphs.
- **Write for end users, not developers.** Describe the user-visible behavior or capability, not the implementation.
  - YES: "More engaging intro on the generated documentation home page."
  - NO: "The `welcomeToDocumentation` i18n key now teases what is browsable..."
  - NO: "Translated to all 9 locales (de, en, es, fr, it, ja, nl, pl, pt-BR)." (mention only if it is the change itself, e.g. "Added German translations")
- **Skip implementation details** unless they directly affect the user: file paths, function names, i18n keys, internal flags, refactor mechanics.
- **Link the command** when the entry applies to a specific command, using the standard format `[hardis:topic:action](https://sfdx-hardis.cloudity.com/hardis/topic/action/)`.
- **Always group updates by command.** A command must appear at most once in a section. If it already has an entry (or you are adding several changes to the same command), write the command link once and put each change as a nested bullet under it - never repeat the same command link on multiple top-level lines. A single change stays on one line: `[command](url): <change>.`
- **The same goes for a feature.** Changes to one feature that spans several commands (promotion branches, backpromote, monitoring, the VS Code DevOps Pipeline...) share one top-level bullet with the feature's doc link, and each change is a nested bullet that links the command it touches. Before adding an entry, read the whole beta section: if its command or its feature already has a line, add to that line (turning it into a group if needed) instead of writing a new one.
- **Group with bullets, never with a header.** The command link is a top-level bullet and its changes are nested bullets under it. Never open a `###` (or any other) header for a command, however many changes it has. The only headers allowed are the theme headers of a big beta section, see below.
- **Add entries under `## [beta] (main)`** at the top of the file. Do not create version sections - releases set those.
- **Sibling repositories have their own changelog, and a change made there from here updates it.** `../vscode-sfdx-hardis/CHANGELOG.md` takes its entries under `## Unreleased`, ordered by the themes of the extension (CI/CD pipeline, Orgs, Workbenches...) and under theme headers past 12 bullets, as its own `implement` skill describes. `../sfdx-hardis-training/CHANGELOG.md` has no versions and no `## Unreleased`: an entry goes under the `## YYYY-MM-DD` heading of the day it is written, and when that heading does not exist yet, it is added at the top. Always in the Pull Request of that repository, with the same style rules.

## Organize the beta section

The beta section is read as a whole at release time. Adding an entry means leaving the whole section organized, not appending a line at the top.

1. **Read the whole `## [beta] (main)` section before writing.**
2. **One group per command or feature.** Apply the grouping rules above to the section as it is, not only to your entry: when two top-level lines already link the same command or the same feature, merge them into one group in the same edit, even if you did not write them.
3. **Order the groups by theme**, in this order. Inside a theme, keep the groups that go together next to each other, and put the newest change of a group first.

   | # | Theme                    | What goes there                                                                                                              |
   |---|--------------------------|------------------------------------------------------------------------------------------------------------------------------|
   | 0 | Headlines                | The major features of the coming release, see below                                                                          |
   | 1 | New commands             | Lines starting with `New [hardis:...]`                                                                                       |
   | 2 | CI/CD pipeline           | `hardis:project:deploy:*`, `hardis:work:*`, Pull Request comments, deployment actions, promotion branches, backpromote, DORA |
   | 3 | Org monitoring           | `hardis:org:monitor:*`, `hardis:org:diagnose:*`, `hardis:org:configure:monitoring`, notifications, Grafana                   |
   | 4 | Documentation generation | `hardis:doc:*`                                                                                                               |
   | 5 | Other commands           | Every other command, sorted by command name                                                                                  |
   | 6 | Integrations             | Lines starting with a provider name: `GitHub:`, `GitLab:`, `Azure DevOps:`, `Bitbucket:`, `Jira:`, `ServiceNow:`...          |
   | 7 | Doc site and others      | Lines starting with `Doc:`, dependencies, internal changes worth a line                                                      |

4. **Headlines come first.** The few major features of the coming release (usually one to three, a new feature with its own doc page rather than a fix or an option) open the section, each as one group:
   - The top-level bullet is the feature name in bold, its doc link, then one short sentence on what the user gets: `- **Scratch org snapshots** ([doc](https://sfdx-hardis.cloudity.com/...)), off by default: <what it does for the user>.`
   - Every change of that feature goes under it as a nested bullet, one line each, whatever command it touches (a new command, a new env var, a new deployment action type...): a command or an action type that belongs to a headline is not repeated lower in the section.
   - When a change makes a feature a headline (a new feature with its own doc page, or the user names it), turn its existing group into a headline and move it up. When the user names the headlines, follow their choice and their order.
   - Only the headlines are in bold at top level. The other groups keep the plain style.

   Example of a beta section with two headlines:

   ```markdown
   ## [beta] (main)

   - **Browserforce** ([doc](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-browser/)): apply the Setup settings the Metadata API cannot deploy, with your Pull Request.
     - New [Browser](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-browser/) deployment action type.
     - Both types can also be [org initialization steps](https://sfdx-hardis.cloudity.com/salesforce-devops-org-initialization/).
   - **Development orgs list** ([doc](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/)): see which dev sandboxes and scratch orgs miss merged Pull Requests.
   - New [hardis:project:action:types](https://sfdx-hardis.cloudity.com/hardis/project/action/types/): <change>.
   - [hardis:doc:plugin:generate](https://sfdx-hardis.cloudity.com/hardis/doc/plugin/generate/): <change>.
   ```

5. **Trim long entries when you reorganize.** A group whose lines run into paragraphs (several sentences, env vars and implementation details) is rewritten as one line for the feature and one short line per change. What only explains how it works goes to the doc page, not the changelog.
6. **A small section is a flat list, a big one gets theme headers.** Count the top-level bullets of the beta section after your edit, headlines left out:
   - **12 or fewer**: the themes are only an order. Never write a theme name: the section stays a flat list of top-level bullets.
   - **More than 12**: organize the section under `### <Theme>` headers, in the order of the table, with the names of the table (`### New commands`, `### CI/CD pipeline`, `### Org monitoring`, `### Documentation generation`, `### Other commands`, `### Integrations`, `### Doc site and others`). Do it in the same edit, without being asked, the moment the section crosses the limit.
   - The headlines stay first, right under `## [beta] (main)`, with no header of their own.
   - A theme with no group gets no header. Under each header, the groups keep every rule above: one group per command or feature, newest change first.
   - Once a section has theme headers, it keeps them until the release, even if a merge of duplicates brings it back under the limit: a section that changes shape twice is harder to review than one that stays organized.
   - A group that fits two themes goes under the first one in the table order. A provider line (`GitHub:`, `GitLab:`...) about a CI/CD pipeline feature still goes under Integrations.

   Example of a big beta section:

   ```markdown
   ## [beta] (main)

   - **Replacement rules** ([doc](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/)): <what the user gets>.

   ### New commands

   - New [hardis:project:replacement:apply](https://sfdx-hardis.cloudity.com/hardis/project/replacement/apply/): <change>.

   ### CI/CD pipeline

   - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/):
     - <newest change>.
     - <older change>.
   - [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): <change>.

   ### Integrations

   - Azure Pipelines: <change>.
   ```
7. **Only the beta section is reorganized.** Never touch a released version section: it keeps the shape it had when it was released, headers or not.

Example of a beta section after three Pull Requests on the same command and one on another:

```markdown
## [beta] (main)

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/):
  - <newest change>.
  - <older change>.
  - <oldest change>.
- [hardis:mdapi:read](https://sfdx-hardis.cloudity.com/hardis/mdapi/read/): <change>.
```

## Pattern

Single change for a command:

```markdown
- [hardis:topic:action](https://sfdx-hardis.cloudity.com/hardis/topic/action/): <one short sentence about user-visible change>.
- <Site / generic change>: <one short sentence>.
```

Multiple changes for the same command - group them under one command link:

```markdown
- [hardis:topic:action](https://sfdx-hardis.cloudity.com/hardis/topic/action/):
  - <one short sentence about the first user-visible change>.
  - <one short sentence about the second user-visible change>.
```

Several changes to the same feature, across its commands:

```markdown
- [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/):
  - New `someProperty` property: <what it lets the user do>.
  - [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): <change>.
```

Each nested bullet must be end-user relevant (a new flag, a new channel, a new default, a fixed behavior). Never use sub-bullets to list affected files or locales.

Never do this, even when a command has many changes:

```markdown
### [hardis:topic:action](https://sfdx-hardis.cloudity.com/hardis/topic/action/)

- <change>.
- <change>.
```

## Keep the Pull Request description in sync

A CHANGELOG entry is rarely the only thing a change owes its readers. Whenever you **add work to a Pull Request that is already open**, update its description in the same pass:

- The description must describe **what the PR contains now**, not what it contained when it was opened. A reviewer reads the description first, and a stale one sends them looking for things that moved or are no longer there.
- Do it as part of finishing the work, not as a follow-up: a PR whose scope grew silently is the one that gets reviewed against the wrong expectations.
- Mention what changed and, when a decision was made during the work (a default that flipped, an option that was dropped, a finding that turned out to be wrong), say so. Those are what a reviewer needs and cannot see from the diff.
- **Always edit the description with the REST API, never `gh pr edit`:**
  `gh api -X PATCH repos/<owner>/<repo>/pulls/<number> -F body=@<file.md>`
  `gh pr edit` fails with a `projectCards` GraphQL error on repositories that still have Projects (classic), and it fails *silently enough* to look like it worked: it prints the error but leaves the description untouched. Write the body to a file and PATCH it.

The same applies to the PR title when the scope no longer matches it.
