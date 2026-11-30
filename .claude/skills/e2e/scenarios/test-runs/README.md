# Test run gates: end to end test

Proves, with real GitHub Actions jobs, two scratch orgs, real TestZeus tests and aer, that test run
gates (`testRunsPreDeploy`, `testRunsPostDeploy`) check, run and start external tests where they
should, block a validation only when they must, and say so in the logs and the Pull Request comments.
About 1h30, most of it waiting for CI jobs and TestZeus runs.

The feature: `docs/salesforce-devops-test-runs.md`, the providers in `src/common/testRunProvider/`,
the evaluation in `src/common/utils/testRunUtils.ts`, the commands `hardis:project:test-run:*`.
Run it when a provider, the gate rules or the commands change.

## What this scenario contains

| File                          | Use                                                                                                                                                                                     |
|-------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `scripts/tr-e2e.sh`           | The run: steps `orgs testzeus repo hel1 uat-pass hel2 uat-blocked uat-skip uat-deploy commands report`, one assertion per line of `$LOGS/results.tsv`, the report in `$LOGS/report.md`. |
| `scripts/tr-build-project.sh` | The sample project: an Apex class and its test (aer), the gates of the project, the TestZeus environment of each branch, a generic ticketing provider for `HEL-<n>`.                   |
| `scripts/tr-testzeus.mjs`     | TestZeus side: creates or updates the environments, tags, tests and suite (kept after the run), waits for a run.                                                                       |
| `reports/`                    | One report per run (copy `$LOGS/report.md` there, named `<date>-<run>.md`).                                                                                                             |

The CI harness comes from the [promotion-branches scenario](../promotion-branches/README.md):
`env-lib.sh`, `ci-workflows-prepare.cjs` and `ci-provider-github.sh`.

## Prerequisites

- `gh auth login` with an account that can create repositories.
- A Dev Hub with 2 free scratch orgs (`TR_DEVHUB`, default `cait-prod`, an orgfarm Dev Hub): the two orgs
  last 30 days and are reused by the next runs.
- A TestZeus token: log in to <https://prod.testzeus.app> in the e2e Chrome (profile
  `%LOCALAPPDATA%\sfdx-hardis-e2e-chrome`, port 9222), then read `pocketbase_auth` from its local storage
  into a file given as `TESTZEUS_TOKEN_FILE` (never printed). The token lasts about a day.
- The branch under test pushed to `hardisgroupcom/sfdx-hardis`.

## Run it

```sh
TESTZEUS_TOKEN_FILE=<token file> bash .claude/skills/e2e/scenarios/test-runs/scripts/tr-e2e.sh
# replay some steps of a run (its settings are kept in $LOGS/run.env)
RUN=tr-e2e-1 TESTZEUS_TOKEN_FILE=<token file> STEPS="uat-skip uat-deploy commands report" bash .claude/skills/e2e/scenarios/test-runs/scripts/tr-e2e.sh
```

## The pipeline and the gates

`integration` (scratch org `tz-e2e-integration`) -> `uat` (scratch org `tz-e2e-uat`), TestZeus environments
`sfdx_hardis_e2e_integration` and `sfdx_hardis_e2e_uat` holding the URL, username and password of each org
(written by the harness in TestZeus, never by sfdx-hardis).

| Gate               | Phase | Provider        | What                                                                    |
|--------------------|-------|-----------------|-------------------------------------------------------------------------|
| `apex-aer`         | pre   | generic (aer)   | `mode: run`, `needsOrg: false`: Apex tests on the sources, in the job   |
| `e2e-tickets`      | pre   | TestZeus        | `mode: check`, tickets of the deployment, only for `uat`                |
| `smoke-suite`      | pre   | TestZeus        | `mode: run`, suite `sfdx_hardis_e2e_smoke`, only for `uat`              |
| `e2e-after-deploy` | post  | TestZeus        | tests of the deployed tickets started on the target org                 |

TestZeus tests: `sfdx_hardis_e2e_hel_1_home` (tag value `HEL-1`, meant to pass) and
`sfdx_hardis_e2e_hel_2_banner` (tag value `HEL-2`, meant to fail).

## What each step proves

| Step          | Proves                                                                                                                                                                                         |
|---------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `orgs`        | Two 30-day scratch orgs, trusted IP ranges (TestZeus logs in from unknown addresses), a generated password kept in `TR_SECRETS`.                                                               |
| `testzeus`    | Environments, tags, tests and suite created or updated by name in TestZeus.                                                                                                                    |
| `repo`        | The project, the CI workflows of the branch under test with `TESTZEUS_TOKEN`, a repository with one login per org.                                                                             |
| `hel1`        | Feature Pull Request into integration: aer runs on the sources and passes, no TestZeus gate (feature branch, branch filter). After the merge, the deployment job starts the HEL-1 test in TestZeus on integration, which passes. |
| `uat-pass`    | integration -> uat: the TestZeus results of HEL-1 are read on the integration environment (source branch), the smoke suite runs there and the job waits, aer passes: the comment says 3 passed. |
| `hel2`        | Same with HEL-2: its TestZeus test fails on integration.                                                                                                                                       |
| `uat-blocked` | The validation of integration -> uat, run again once TestZeus has the HEL-2 result, is stopped: the job and the comment name the gate and the failed test.                                     |
| `uat-skip`    | `SKIP_TEST_RUN:e2e-tickets` in the description: the validation passes, the gate says why it was skipped.                                                                                      |
| `uat-deploy`  | Merge without the keyword: the deployment job succeeds and only warns about the failed gate, then starts the tests of HEL-1 and HEL-2 on the uat environment.                                 |
| `commands`    | `test-run:list --pr` (3 pre, 1 post), `test-run:check --pr` (reads HEL-2 failed, tickets found in the commits of the promotion), `test-run:check --branch integration` (suite passed).         |
| `report`      | `$LOGS/report.md`.                                                                                                                                                                             |

## Traps

- The push of integration starts the validation of the integration -> uat Pull Request right away,
  before the TestZeus run the integration deployment started has ended: `uat-blocked` waits for that
  run, then runs the validation again.
- A promotion Pull Request names no ticket: its tickets are in the commits it carries. The CI job reads
  them from the commits; `test-run:check --pr` reads them from the commits of the Pull Request.
- The environment of a pre-deployment gate is the one of the source branch: on a feature branch it is
  the branch name (no `testRunEnvironment`), on `integration` it is `sfdx_hardis_e2e_integration`.
- aer is the free version, installed in each job (`sf plugins install`, then `--install-aer`): no
  license key.
- Never edit `tr-e2e.sh` while it runs (bash reads the script as it goes). Fix it after the run, then
  replay the steps with `RUN=<run> STEPS=...`.
- Kept after the run, on purpose: the TestZeus environments, tests, tags and suite (the user reuses them
  for demos), the scratch orgs (30 days). Delete the GitHub repository once the report is written unless
  the user wants it.
