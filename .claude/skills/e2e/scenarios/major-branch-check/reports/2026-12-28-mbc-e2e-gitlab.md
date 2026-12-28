# Major branch deployment check e2e - mbc-e2e-gitlab-20261228-0305

- provider: gitlab, repository: https://gitlab.hardis-group.com/busalesforce/playground/sfdx-hardis-mbc-e2e-gl-12280305
- sfdx-hardis branch: main (aec773c6c)
- extension: C:/git/vscode-sfdx-hardis (main a98ab508)
- org: e2e-shared-1227 (test-ppq9lb0rylql@example.com) for integration, uat and main
- Pull Requests: N #1 into integration, #2 into uat
- result: 23 OK, 1 FAIL, 0 SKIP

| Check | Result | Detail |
|-------|--------|--------|
| ORG | OK | org e2e-shared-1227 ready (test-ppq9lb0rylql@example.com), its auth URL logs integration, uat and main in |
| REPO | OK | repository busalesforce/playground/sfdx-hardis-mbc-e2e-gl-12280305 with main integration uat, the CI files of main including the major branch check, the logins |
| DEPLOY-FIELD | OK | Account.MBC_Drift__c created in the org directly, from a folder outside the repository |
| DEPLOY-CHECK | OK | deploy-check: the validation of #1 into integration succeeds and runs the pre-deployment command [real CI] |
| DEPLOY | OK | deploy-integration: the deployment job of integration succeeds and runs the pre-deployment command (the marker can be seen) [real CI] |
| DEPLOY-COMMENTS | OK | 3 comments of #1 recorded (ids and bodies) |
| DRIFT-class | OK | ApexClass MBCDrift deleted from the org by a destructive deployment, git untouched |
| DRIFT-field | OK | CustomField Account.MBC_Drift__c deleted from the org by a destructive deployment, git untouched |
| DRIFT-INTEGRATION | OK | a full deployment of integration to its org fails: MBCDrift does not compile without MBC_Drift__c |
| DRIFT-UAT | OK | a full deployment of uat to its org still passes |
| START-integration | OK | check of integration started: pipeline schedule 319 played on integration (pipeline source: schedule) |
| START-uat | OK | check of uat started: pipeline schedule 320 played on uat (pipeline source: schedule) |
| CHECK-RUNNING | OK | pipeline-running: integration shows a running check (state seen: running), the deployment arrow keeps the deployment status |
| CI-INTEGRATION | OK | mbc-integration: the check of integration fails: MBCDrift does not compile, MBC_Drift__c exists nowhere [real CI] |
| CI-UAT | OK | mbc-uat: the check of uat succeeds [real CI] |
| CI-integration-MODE | OK | mbc-integration: full simulation of integration against its org, no Pull Request comment, deployment actions skipped [real CI] |
| CI-uat-MODE | OK | mbc-uat: full simulation of uat against its org, no Pull Request comment, deployment actions skipped [real CI] |
| CI-COMMENTS | OK | the comments of #1 are the ones recorded after its deployment (ids and bodies) |
| PIPELINE-CHECKS | FAIL | pipeline-checks: integration failed, uat success, main gitMain; the arrow of integration keeps the deployment status; the check links open the provider: FAIL: main has a major branch deployment check (success), expected none;FAIL: the main node of the full diagram has classes gitBranchCheckSuccess, expected gitMain;FAIL: the main node of the major diagram has classes gitBranchCheckSuccess, expected gitMain;FAIL: the check link of main is not an http(s) URL: ; |
| STALE-UAT-DEPLOY | OK | uat-deploy: #2 is deployed to uat after the check of uat started [real CI] |
| STALE-DEPLOYED | OK | pipeline-stale-deployed: the check of uat is stale: uat was deployed after it started |
| STALE-AGE | OK | pipeline-stale-age: with --now 2026-12-29T03:21:28.073Z (finished 2026-12-28T02:21:28.073Z + 25h, validity 24h) the check of integration is stale by age |
| OFF | OK | pipeline-off: no check on any branch node, classes gitMajor / gitMain, the deployment arrow unchanged |
| NOT-MAJOR | OK | not-major: --major-branch-check is refused on a branch with no branch config file |

## How each check was started

- mbc-integration: pipeline schedule 319 played on integration (pipeline source: schedule)
- mbc-uat: pipeline schedule 320 played on uat (pipeline source: schedule)

## CI jobs

```
label               provider  mode     run      result   queued_s  ran_s  build_minutes
deploy-check        gitlab    real CI  1086158  success  1         268    
deploy-integration  gitlab    real CI  1086159  success  1         207    
mbc-integration     gitlab    real CI  1086160  failed   58        265    
mbc-uat             gitlab    real CI  1086161  success  72        238    
uat-check           gitlab    real CI  1086163  success  0         228    
uat-deploy          gitlab    real CI  1086168  success  0         249    
```
