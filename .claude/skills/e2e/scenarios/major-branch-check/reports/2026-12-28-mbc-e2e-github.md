# Major branch deployment check e2e - mbc-e2e-github-20261228-0241

- provider: github, repository: https://github.com/nvuillam/sfdx-hardis-mbc-e2e-12280241
- sfdx-hardis branch: main (aec773c6c)
- extension: C:/git/vscode-sfdx-hardis (main a98ab508)
- org: e2e-shared-1227 (test-ppq9lb0rylql@example.com) for integration, uat and main
- Pull Requests: N #1 into integration, #3 into uat
- result: 25 OK, 0 FAIL, 0 SKIP

| Check               | Result | Detail                                                                                                                                                                |
|---------------------|--------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| ORG                 | OK     | org e2e-shared-1227 ready (test-ppq9lb0rylql@example.com), its auth URL logs integration, uat and main in                                                             |
| REPO                | OK     | repository nvuillam/sfdx-hardis-mbc-e2e-12280241 with main integration uat, the CI files of main including the major branch check, the logins                         |
| DEPLOY-FIELD        | OK     | Account.MBC_Drift__c created in the org directly, from a folder outside the repository                                                                                |
| DEPLOY-CHECK        | OK     | deploy-check: the validation of #1 into integration succeeds and runs the pre-deployment command [real CI]                                                            |
| DEPLOY              | OK     | deploy-integration: the deployment job of integration succeeds and runs the pre-deployment command (the marker can be seen) [real CI]                                 |
| DEPLOY-COMMENTS     | OK     | 3 comments of #1 recorded (ids and bodies)                                                                                                                            |
| DRIFT-class         | OK     | ApexClass MBCDrift deleted from the org by a destructive deployment, git untouched                                                                                    |
| DRIFT-field         | OK     | CustomField Account.MBC_Drift__c deleted from the org by a destructive deployment, git untouched                                                                      |
| DRIFT-INTEGRATION   | OK     | a full deployment of integration to its org fails: MBCDrift does not compile without MBC_Drift__c                                                                     |
| DRIFT-UAT           | OK     | a full deployment of uat to its org still passes                                                                                                                      |
| START-integration   | OK     | check of integration started: workflow_dispatch run 52205669775 on main (its matrix checks every major branch)                                                        |
| START-uat           | OK     | check of uat started: workflow_dispatch run 52205669775, started for an earlier branch: one run checks every major branch                                             |
| CHECK-RUNNING       | OK     | pipeline-running: integration shows a running check (state seen: running), the deployment arrow keeps the deployment status                                           |
| CI-INTEGRATION      | OK     | mbc-integration: the check of integration fails: MBCDrift does not compile, MBC_Drift__c exists nowhere [real CI]                                                     |
| CI-UAT              | OK     | mbc-uat: the check of uat succeeds [real CI]                                                                                                                          |
| CI-integration-MODE | OK     | mbc-integration: full simulation of integration against its org, no Pull Request comment, deployment actions skipped [real CI]                                        |
| CI-uat-MODE         | OK     | mbc-uat: full simulation of uat against its org, no Pull Request comment, deployment actions skipped [real CI]                                                        |
| CI-main-MODE        | OK     | mbc-main: full simulation of main against its org, no Pull Request comment, deployment actions skipped [real CI]                                                      |
| CI-COMMENTS         | OK     | the comments of #1 are the ones recorded after its deployment (ids and bodies)                                                                                        |
| PIPELINE-CHECKS     | OK     | pipeline-checks: integration failed, uat success, main gitBranchCheckSuccess; the arrow of integration keeps the deployment status; the check links open the provider |
| STALE-UAT-DEPLOY    | OK     | uat-deploy: #3 is deployed to uat after the check of uat started [real CI]                                                                                            |
| STALE-DEPLOYED      | OK     | pipeline-stale-deployed: the check of uat is stale: uat was deployed after it started                                                                                 |
| STALE-AGE           | OK     | pipeline-stale-age: with --now 2026-12-29T02:58:21.000Z (finished 2026-12-28T01:58:21Z + 25h, validity 24h) the check of integration is stale by age                  |
| OFF                 | OK     | pipeline-off: no check on any branch node, classes gitMajor / gitMain, the deployment arrow unchanged                                                                 |
| NOT-MAJOR           | OK     | not-major: --major-branch-check is refused on a branch with no branch config file                                                                                     |

## How each check was started

- mbc-integration: workflow_dispatch run 52205669775 on main (its matrix checks every major branch)
- mbc-main: workflow_dispatch run 52205669775, started for an earlier branch: one run checks every major branch
- mbc-uat: workflow_dispatch run 52205669775, started for an earlier branch: one run checks every major branch

## CI jobs

```
label               provider  mode     run           result   queued_s  ran_s  build_minutes
deploy-check        github    real CI  52204207620   success  0         473    
deploy-integration  github    real CI  52205162549   success  0         176    
mbc-integration     github    real CI  161437532975  failure  6         151    
mbc-uat             github    real CI  161437532987  success  6         122    
mbc-main            github    real CI  161437532999  success  5         126    
uat-check           github    real CI  52206050762   success  0         160    
uat-deploy          github    real CI  52206419408   success  0         168    
```
