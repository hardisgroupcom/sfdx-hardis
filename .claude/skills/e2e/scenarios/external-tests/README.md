# External tests: end to end test

Proves, with real GitHub Actions jobs, two scratch orgs, real TestZeus tests and aer, that external tests
(`externalTestsPreDeploy`, `externalTestsPostDeploy`) check, run and start their tests where they
should, block a validation only when they must, and say so in the logs and the Pull Request comments.
About 1h30, most of it waiting for CI jobs and TestZeus runs.

The feature: `docs/salesforce-devops-external-tests.md`, the providers in `src/common/externalTestProvider/`,
the evaluation in `src/common/utils/externalTestUtils.ts`, the commands `hardis:project:external-test:*`.
Run it when a provider, the rules of external tests or the commands change.

## What this scenario contains

| File                          | Use                                                                                                                                                                                                                 |
|-------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `scripts/et-e2e.sh`           | The run: steps `orgs testzeus repo hel1 uat-pass hel2 uat-blocked vscode-blocked uat-skip uat-deploy commands release-notes vscode-final report`, one assertion per line of `$LOGS/results.tsv`, the report in `$LOGS/report.md`. |
| `scripts/et-build-project.sh` | The sample project: an Apex class and its test (aer), the external tests of the project, the TestZeus environment of each branch, a generic ticketing provider for `HEL-<n>`.                                       |
| `scripts/et-testzeus.mjs`     | TestZeus side: creates or updates the environments, tags, tests and suite (kept after the run), waits for a run.                                                                                                    |
| `reports/`                    | One report per run (copy `$LOGS/report.md` there, named `<date>-<run>.md`).                                                                                                                                         |

The CI harness comes from the [promotion-branches scenario](../promotion-branches/README.md):
`env-lib.sh`, `ci-workflows-prepare.cjs` and `ci-provider-github.sh`.

## Prerequisites

- `gh auth login` with an account that can create repositories.
- A Dev Hub with 2 free scratch orgs (`TR_DEVHUB`, default `cait-prod`, an orgfarm Dev Hub): the two orgs
  last 30 days and are reused by the next runs. `TR_ADMIN_EMAIL` is their admin email, used only when the
  `orgs` step creates them.
- The one-time TestZeus setup of each org (done on 2026-11-30 for `tz-e2e-integration` and `tz-e2e-uat`,
  kept for demos: redo it only for new orgs). TestZeus logs in through its own managed package and
  certificate: no password and no token of the org ever goes to TestZeus.
  1. Trust the TestZeus source IPs `34.121.117.161` and `125.23.34.124` (SecuritySettings `networkAccess`,
     start = end).
  2. Install the TestZeus package `04tdN000000QzmDQAS` (`sf package install --security-type AdminsOnly`).
  3. Deploy a permission set `TestZeus_Integration`, assign it to the org user, and pre-authorize it on the
     External Client App `testzeus__TestZeusExtApp`: no metadata field does it, create a `SetupEntityAccess`
     record (`ParentId` = the permission set, `SetupEntityId` = the `ExternalClientApplication` id).
  4. Deploy `ExtlClntAppOauthConfigurablePolicies:TestZeusExtApp_oauth_defaultPolicy` with
     `permittedUsersPolicyType` `AdminApprovedPreAuthorized`, `refreshTokenPolicyType` `Infinite`,
     `ipRelaxationPolicyType` `Bypass`.
  5. In TestZeus (e2e Chrome): Integrations, Connect, Salesforce & Agentforce, connection
     `sfdx_hardis_e2e_<branch>_sf` with the My Domain URL and the username of the org, then
     "Verified, I have changed the settings": the connection turns Active.
  6. Environments, New Environment, Browser: `sfdx_hardis_e2e_<branch>`, User Integration = that connection.
- A TestZeus token: log in to <https://prod.testzeus.app> in the e2e Chrome (profile
  `%LOCALAPPDATA%\sfdx-hardis-e2e-chrome`, port 9222), then read `pocketbase_auth` from its local storage
  into a file given as `TESTZEUS_TOKEN_FILE` (never printed). The token lasts about a day.
- The branch under test pushed to `hardisgroupcom/sfdx-hardis`.
- For the `vscode-*` steps: `../vscode-sfdx-hardis` on the matching branch, built (`yarn dev && yarn compile`), and this working copy linked in sf (`sf plugins link .`, compiled): the extension runs the real CLI on the clone. VS Code opens on a hidden desktop. A step without a built extension says SKIP.

## Run it

```sh
TESTZEUS_TOKEN_FILE=<token file> bash .claude/skills/e2e/scenarios/external-tests/scripts/et-e2e.sh
# replay some steps of a run (its settings are kept in $LOGS/run.env)
RUN=tr-e2e-1 TESTZEUS_TOKEN_FILE=<token file> STEPS="uat-skip uat-deploy commands report" bash .claude/skills/e2e/scenarios/external-tests/scripts/et-e2e.sh
```

## The pipeline and the external tests

`integration` (scratch org `tz-e2e-integration`) -> `uat` (scratch org `tz-e2e-uat`), TestZeus environments
`sfdx_hardis_e2e_integration` and `sfdx_hardis_e2e_uat`, each linked to the Salesforce connection of its org.

| External test      | Phase | Provider      | What                                                                  |
|--------------------|-------|---------------|-----------------------------------------------------------------------|
| `apex-aer`         | pre   | aer (generic) | `mode: run`, its tool `needsOrg: false`: Apex tests on the sources, in the job |
| `e2e-tickets`      | pre   | TestZeus      | `mode: check`, tickets of the deployment, only for `uat`              |
| `smoke-suite`      | pre   | TestZeus      | `mode: run`, suite `sfdx_hardis_e2e_smoke`, only for `uat`            |
| `e2e-after-deploy` | post  | TestZeus      | tests of the deployed tickets started on the target org               |

TestZeus tests: `sfdx_hardis_e2e_hel_1_home` (tag value `HEL-1`, meant to pass) and
`sfdx_hardis_e2e_hel_2_banner` (tag value `HEL-2`, meant to fail).

## What each step proves

| Step             | Proves                                                                                                                                                                                                                                                                                                                                        |
|------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `orgs`           | The two 30-day scratch orgs exist (created when missing), their logins for the CI jobs.                                                                                                                                                                                                                                                       |
| `testzeus`       | The environments exist and are linked to a Salesforce connection; tags, tests and suite created or updated by name in TestZeus.                                                                                                                                                                                                               |
| `repo`           | The project, the CI workflows of the branch under test with `TESTZEUS_TOKEN`, a repository with one login per org.                                                                                                                                                                                                                            |
| `hel1`           | Feature Pull Request into integration: aer runs on the sources and passes, no TestZeus external test (feature branch, branch filter). After the merge, the deployment job starts the HEL-1 test in TestZeus on integration, which passes.                                                                                                     |
| `uat-pass`       | integration -> uat: the TestZeus results of HEL-1 are read on the integration environment (source branch), the smoke suite runs there and the job waits, aer passes: the comment says 3 passed.                                                                                                                                               |
| `hel2`           | Same with HEL-2: its TestZeus test fails on integration.                                                                                                                                                                                                                                                                                      |
| `uat-blocked`    | The validation of integration -> uat, run again once TestZeus has the HEL-2 result, is stopped: the job and the comment name the external test and the failed test.                                                                                                                                                                           |
| `vscode-blocked` | VS Code on the clone, with the real sf CLI: the DevOps Pipeline header shows TestZeus and the generic command connected, Pipeline Settings lists them with their status, and the External tests tab of the Pull Request shows `e2e-tickets` failed, the suite passed and aer skipped (a read-only check cannot run it). Captured in `shots/`. |
| `uat-skip`       | `SKIP_EXTERNAL_TEST:e2e-tickets` in the description: the validation passes, the external test says why it was skipped.                                                                                                                                                                                                                        |
| `uat-deploy`     | Merge without the keyword: the deployment job succeeds and only warns about the failed external test, then starts the tests of HEL-1 and HEL-2 on the uat environment.                                                                                                                                                                        |
| `commands`       | `external-test:list --pr` (3 pre, 1 post), `external-test:check --pr` (reads HEL-2 failed, tickets found in the commits of the promotion), `external-test:check --branch integration` (suite passed).                                                                                                                                         |
| `release-notes`  | `hardis:doc:release-notes --mode post --target-branch uat`: the started runs of uat are read again from TestZeus and written back, the notes have an External tests section with the tests the tool ran, never "No results recorded". |
| `vscode-final`   | After the deployment: the header icons, the External tests tab of Pipeline Settings (global and `uat` scopes), and the results kept on the uat Pull Request: the post-deployment run of uat read back as failed (HEL-2), its tests opened with Tests (n). Captured in `shots/`.                                                                                                                                                                                                        |
| `report`         | `$LOGS/report.md`.                                                                                                                                                                                                                                                                                                                            |

## Traps

- The push of integration starts the validation of the integration -> uat Pull Request right away,
  before the TestZeus run the integration deployment started has ended: `uat-blocked` waits for that
  run, then runs the validation again.
- A promotion Pull Request names no ticket: its tickets are in the commits it carries. The CI job reads
  them from the commits; `external-test:check --pr` reads them from the commits of the Pull Request.
- The environment of a pre-deployment external test is the one of the source branch: on a feature branch it is
  the branch name (no `externalTestEnvironment`), on `integration` it is `sfdx_hardis_e2e_integration`.
- Salesforce caps the trusted IP ranges of an org at 2^24 addresses in total: trusting every address so a
  browser logs in without a code is refused. Trust only the two TestZeus IPs and use its package.
- On TestZeus, the `tags` of a test is a list of ids, not a relation: the filter `tags ?= "<id>"` matches
  nothing, `tags ~ "<id>"` does (the provider uses `~`).
- Never put an emoji beyond the basic plane (🚀, 🔍) in a `grep` pattern of the harness: Git Bash on Windows
  garbles it on the way to the native `grep`, and the check fails on a comment that has it. ✅ and ❌ pass.
- The TestZeus plan has a quota of test runs. Once it is spent, TestZeus refuses new runs ("402: Test
  run quota exceeded for your plan"): the smoke suite errors and blocks the validation on its own, so
  `UAT-BLOCKED-COMMENT` and `UAT-SKIP` say SKIP with that reason. Run the scenario again once the quota
  is back, or with a plan that has runs left.
- TestZeus creates one more environment per connection (`<connection>_<id>`): leave it.
- aer is the free version, installed in each job (`sf plugins install`, then `--install-aer`): no
  license key.
- Never edit `et-e2e.sh` while it runs (bash reads the script as it goes). Fix it after the run, then
  replay the steps with `RUN=<run> STEPS=...`.
- A run stopped for low memory can go on as an orphan: before replaying steps, list the bash processes
  running `et-e2e.sh` and stop the old one, or the two copies race (one merges a Pull Request the other
  then finds merged). `hel1` and `hel2` go on from their saved Pull Request when one is in `run.env`.
- Kept after the run, on purpose: the TestZeus environments, tests, tags and suite (the user reuses them
  for demos), the scratch orgs (30 days). Delete the GitHub repository once the report is written unless
  the user wants it.
