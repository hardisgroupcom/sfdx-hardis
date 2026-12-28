# Training e2e report, 2026-12-27

The three levels, walked in one night by an agent, unattended, before the other end to end scenarios.

## Versions under test

| What                 | Value                                                                                                                                                    |
|----------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| sfdx-hardis          | `main` at `aec773c6c` (8.31.0), linked                                                                                                                   |
| vscode-sfdx-hardis   | `main` at `a98ab508` (8.25.0), built                                                                                                                     |
| sfdx-hardis-training | `main` at `68745ce9`                                                                                                                                     |
| Salesforce CLI, Node | 2.162.7, 24.11.1                                                                                                                                         |
| Fork                 | `nvuillam/sfdx-hardis-training`, reset before the run, Pull Requests from #43                                                                            |
| Orgs                 | `helios-prod` (Dev Hub) and `helios-preprod` after the course teardown, three scratch orgs created by `Set up my training environment`                   |
| Course images in CI  | released (`latest`), no override                                                                                                                         |

## Cheap checks before the walk

Universe, cross references, command links, pills, translations, links and site build: all green.

## Results

`Check my work` is OK for every lab walked, and was run again on the three levels at the end. It reads git only: it does
not see a deployment that fails after the merge, see Lab 3.11.

### Level 1

| Lab        | Check my work | Pull Requests | What went red on the way |
|------------|---------------|---------------|--------------------------|
| 1.2 to 1.6 | OK            | #43           |                          |
| 1.7        | OK            | #44           |                          |

### Level 2

| Lab | Check my work | Pull Requests | What went red on the way                                                     |
|-----|---------------|---------------|------------------------------------------------------------------------------|
| 2.1 | OK            | #45           |                                                                              |
| 2.2 | OK            | #47           | Check red: the field of the flow is not deployed, what the lab teaches       |
| 2.3 | OK            | #48           | Check red: a required field in two permission sets                           |
| 2.4 | OK            | #49, #50      | Check and MegaLinter red once each, log no longer available                  |
| 2.5 | OK            | #51           | Coverage 76.92% below 80%, one Code Analyzer violation, what the lab teaches |
| 2.6 | OK            | #52, #53      |                                                                              |
| 2.7 | OK            | #54, #55      |                                                                              |
| 2.8 | OK            | #56, #57      |                                                                              |
| 2.9 | OK            | #58           | Check and MegaLinter red once each, log no longer available                  |

### Level 3

| Lab  | Check my work | Pull Requests | What went red on the way                                                                                |
|------|---------------|---------------|---------------------------------------------------------------------------------------------------------|
| 3.1  | OK            | #59, #60      |                                                                                                         |
| 3.2  | OK            | #61           |                                                                                                         |
| 3.3  | OK            | #62, #63, #64 | Missing field of US-056, and the failed action of US-062: what the lab teaches                          |
| 3.4  | OK            | #65 left open | Check red: Datetime assigned to a Date in the test of US-020                                            |
| 3.5  | OK            | #66, #67      |                                                                                                         |
| 3.6  | OK            | #68, #69      |                                                                                                         |
| 3.7  | OK            | #70, #71, #72 |                                                                                                         |
| 3.8  | OK            | #73           |                                                                                                         |
| 3.9  | OK            |               |                                                                                                         |
| 3.10 | OK            | #74 to #81    | Check red: conflict markers left in the promotion, what the lab teaches                                 |
| 3.11 | OK            | #82 to #85    | Deployment to production refused by the daily API limit of the org, passed when run again an hour later |

## Findings

| Id | What                                                                                                                                                  | Where fixed                                                            |
|----|-------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------|
| F1 | The picture of the packages menu (Labs 1.5, 2.2, 2.6, 3.3) lacks the *Deploy On Change Only* entry                                                    | Course Pull Request #491 (deploy on change only), opened before the run |
| F2 | Lab 3.7 step 7 names a question *Type of branch*. The screen asks *What type of User Story do you want to create?*                                    | Course, branch `fix/e2e-2026-12-28`, English and French                |
| F3 | The retrofit picture of Lab 3.7 shows a last name that is not the one of the cast                                                                     | Source in vscode-sfdx-hardis #661 (GitLab check of another branch)     |
| F4 | The v8r linter fails the check of a Pull Request when its schema site answers 503                                                                     | Course, same branch: `JSON_V8R` and `YAML_V8R` no longer block          |

## Traps found (also in the runbook)

- The daily API limit of a Developer Edition org (15000 calls) runs out when it is torn down, seeded and deployed to several
  times in one night. The deployment then fails with `TotalRequests Limit exceeded`, and `Check my work` still says OK.
- `notificationConfig` is a **list** of `{key, notifications}`. Written by hand as an object keyed by type,
  the backup job stops with `entries.some is not a function` and the three other jobs are skipped.
- A linked working copy without `oclif.manifest.json` makes every `sf` command take 30 to 60 seconds, and the
  lab driver then gives up at its two minutes. Generate it for the run (`npx oclif manifest`), delete it after.
- The email deliverability page of a Developer Edition org no longer has the frame the driver looks for: the
  setting was read with Apex instead.
- A Developer Edition org can ask for a password change in the browser. The clicks in that org are then not
  covered: never choose a password for the user.

## What this run did not cover

- Lab 1.1, read only: the tools were already installed.
- The clicks inside the webviews: the driver answers the questions the panel asks.
- The visual editors: Flow Builder and the three-way merge editor. The flows were deployed as metadata and the
  conflicts solved in the files.
- Lab 3.1, the access policies of the External Client App in the browser: `helios-preprod` asks for a new password.
- The three badge claims (last proven on 2026-11-09).
- The French labs were compared with the English ones, not walked.
- An agent is not a beginner: this says nothing about how clear the text is.
