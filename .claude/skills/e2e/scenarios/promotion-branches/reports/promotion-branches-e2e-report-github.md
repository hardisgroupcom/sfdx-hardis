# Promotion branches, deployment actions and backpromote: end to end test on GitHub

**Date:** 2026-12-28 (supersedes the run of 2026-10-31)
**Why this run:** regression check of `main` after the release of 8.31.0, with every other e2e scenario the same night.

**Repositories under test** (public, created empty for this run): `nvuillam/sfdx-hardis-promo-e2e-62` for the
sections, `nvuillam/sfdx-hardis-promo-e2e-bp-20` for backpromote, one more for real CI.

**Salesforce org:** a Developer Edition org, and two scratch orgs `promo-e2e-dev` and `promo-e2e-dev2` created by the run.
**sfdx-hardis:** `main` at `aec773c6c` (8.31.0). **vscode-sfdx-hardis:** `main` at `a98ab508` (8.25.0), Pull Request #661 for the check F5 below.

___

## Counts

| Section                                                          | Checks                            | OK        | FAIL   | Not covered                               |
|------------------------------------------------------------------|-----------------------------------|-----------|--------|-------------------------------------------|
| 3, 4 and 4bis: stories, promotions, go-lives, retrofit, pipeline | 42                                | 42        | 0      |                                           |
| 6: edge cases, groups g1 to g6                                   | 47                                | 47        | 0      |                                           |
| 6quater: gate, recovery, set-status ahead, forecast, dev org     | 21                                | 21        | 0      | group D run after the others              |
| 6sexies: identical actions, I1 to I10                            | 24                                | 24        | 0      |                                           |
| Visual fixtures (VE, VG)                                         | 2                                 | 2         | 0      |                                           |
| 6bis: backpromote B0 to B16, C1 to C4 (`bp-20`)                  | 63                                | 63        | 0      |                                           |
| 6quinquies: real CI, W0 to W9, X1, X2                            | 22                                | 22        | 0      |                                           |
| 4ter: single Pull Request window                                 | 47 Pull Requests                  | 47        | 0      |                                           |
| 5bis: comment audit                                              | 1589 checks over 69 Pull Requests | all but 7 | 7      | not a defect, see below                   |
| 5bis: comment audit (backpromote)                                | 88 checks over 11 Pull Requests   | all       | 0      |                                           |
| 5quater: visual check                                            | 12 types, 1 warning               | 11        | 0      |                                           |
| 5quater: visual check (Backpromotes comment)                     | 1 type                            | 1         | 0      |                                           |
| 7bis: single place in the diagram                                | 1                                 | 1         | 0      |                                           |
| 6septies: org initialization and scratch org pool                | 36                                | 32        | 4      | the 4 pass in the replay, see below       |
| 7ter: flag-off A/B against `origin/main`                         | -                                 |           |        | does not apply, `main` is what was tested |

## Found during the run

- Nothing in promotion branches or backpromote.
- Three frequent Apex errors (*Variable does not exist*, *Invalid type*, *Invalid field for upsert*) had no tip in the
  comment of a failed validation. Fixed by Pull Request #2677 (tips of Apex errors).
- `scratch:pool:create` and `scratch:create` wrote logins in clear in `hardis-report/commands`, which this project does not
  ignore. GitHub refused the push, so nothing was made public. Fix in Pull Request #2678 (credentials out of the log files).
- That refused push left the pool settings on the workstation: O11, O11a, O11c and O12 then tested an org that was not the
  one of the pool. The pool part was replayed from the branch of #2678 (the org of
  the pool itself was created by the linked 8.31.0) with a script that checks each push and looks for
  logins before the commit: 14 checks, 14 OK.
- The comment audit reports the word `undefined` in 7 comments. It is in the command output of failed local runs:
  a warning of Node, `ignoreManifest: undefined`, printed by the workstation. No CI job prints it.
- The visual check warns that the commands block of a promotion with conflicts is wider than the comment: it scrolls.

## What this run did not cover

- B17 and the panels themselves, as in every run; the other known gaps of the README stand.
- Azure DevOps (the token is refused) and Bitbucket (the workspace is gone).
