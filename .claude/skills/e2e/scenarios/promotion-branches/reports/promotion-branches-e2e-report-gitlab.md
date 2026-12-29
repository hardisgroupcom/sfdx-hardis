# Promotion branches, deployment actions and backpromote: end to end test on GitLab

**Date:** 2026-12-28 (supersedes the run of 2026-10-31)
**Why this run:** regression check of `main` after the release of 8.31.0, with every other e2e scenario the same night.

**Projects under test** (private, created empty for this run, group `busalesforce/playground`):
`sfdx-hardis-promo-e2e-gl-1228` for the sections, `-bp-gl-1228b` for backpromote, `-ci-gl-7` for real CI.

**Salesforce org:** a Developer Edition org, and two scratch orgs `promo-e2e-dev` and `promo-e2e-dev2` created by the run.
**sfdx-hardis:** `main` at `aec773c6c` (8.31.0). **vscode-sfdx-hardis:** `main` at `a98ab508` (8.25.0), Pull Request #661 for the check F5 below.

___

## Counts

| Section                                           | Checks                            | OK        | FAIL | Not covered                                  |
|---------------------------------------------------|-----------------------------------|-----------|------|----------------------------------------------|
| 3, 4 and 4bis                                     | 42                                | 42        | 0    |                                              |
| 6: edge cases, g1 to g6                           | 47                                | 47        | 0    | 35 and 35b replayed, see below               |
| 6quater, developer org included                   | 21                                | 21        | 0    |                                              |
| 6sexies, I1 to I10                                | 24                                | 24        | 0    |                                              |
| Visual fixtures (VE, VG)                          | 2                                 | 2         | 0    |                                              |
| 6bis: backpromote B0 to B16, C1 to C4             | 63                                | 63        | 0    | second run, see below                        |
| 6quinquies: real CI, W0 to W9, X1, X2             | 22                                | 21        | 0    | W8 SKIP by design (GitHub only). W3 replayed |
| 4ter: single Pull Request window                  | 63 Pull Requests                  | 63        | 0    |                                              |
| 5bis: comment audit                               | 1694 checks over 73 Pull Requests | all but 7 | 7    | not a defect, see below                      |
| 5bis: comment audit (backpromote)                 | 88 checks over 11 Pull Requests   | all       | 0    |                                              |
| 5quater: visual check                             | 12 types, 1 warning               | 11        | 0    |                                              |
| 5quater: visual check (Backpromotes comment)      | 1 type                            | 1         | 0    |                                              |
| 7bis: single place in the diagram                 | 1                                 | 1         | 0    |                                              |
| 6septies: org initialization and scratch org pool | -                                 |           |      | GitHub only this time                        |
| 7ter: flag-off A/B                                | -                                 |           |      | does not apply, `main` is what was tested    |

## What was started again, and why

- **35 and 35b** (no git provider connected) failed: since #2527 the CLI accepts the login of `glab`, so the
  computer was still connected. `p_promote_no_provider` now hides that login. Replayed alone: both pass.
- **W3** (a real draft): GitLab gave no answer to the creation of the merge request, while the computer was short
  of memory. `gl_mr_create` now tries three times. Replayed on a new story: both checks pass.
- **Backpromote** stopped on the same shortage. Run again from nothing on `-bp-gl-1228b`.
- Several jobs failed on runners with a full disk, and were started again by the harness.

## Found during the run

- **F5**, in the extension: when two branches are on the same commit, the DevOps Pipeline showed the major branch
  check of one on the other. Fixed in vscode-sfdx-hardis #661 (GitLab check of another branch).
- Three frequent Apex errors had no tip in the comment of a failed validation. Fixed by Pull Request #2677 (tips of Apex
  errors).
- The comment audit reports the word `undefined` in 7 comments. It is in the command output of failed local runs:
  a warning of Node, `ignoreManifest: undefined`, printed by the workstation. No CI job prints it.
- The visual check warns that the commands block of a promotion with conflicts is wider than the comment: it scrolls.

## What this run did not cover

- 6septies on GitLab.
- B17 and the panels themselves, as in every run; the other known gaps of the README stand.
