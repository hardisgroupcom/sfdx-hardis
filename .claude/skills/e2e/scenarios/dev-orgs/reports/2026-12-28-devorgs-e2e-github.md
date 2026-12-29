# Development orgs list end to end - devorgs-e2e-github-20261228-0222

- Provider: github, repository: nvuillam/sfdx-hardis-devorgs-e2e-12280222
- sfdx-hardis branch: main (aec773c6c)
- Major org: devorgs-major-12280148, dev org: devorgs-dev-12280148 (00DFf000004XaNOMA0)
- Pull Requests: story #3, vehicle #4

| Check             | Result | Detail                                                                                                                                            |
|-------------------|--------|---------------------------------------------------------------------------------------------------------------------------------------------------|
| ORGS              | OK     | major org devorgs-major-12280148 (test-9twldc6o008r@example.com) for integration, uat and main; dev org devorgs-dev-12280148 (00DFf000004XaNOMA0) |
| REPO              | OK     | repository nvuillam/sfdx-hardis-devorgs-e2e-12280222 with main integration uat, the CI files of main, the logins                                  |
| NEW-NO-DASHBOARD  | OK     | no Development Orgs Dashboard before the first registration                                                                                       |
| NEW               | OK     | new-1: work:new registers the dev org it works in                                                                                                 |
| NEW-DASHBOARD     | OK     | one open Development Orgs Dashboard issue, one comment for the dev org, a text that says not to edit it                                           |
| NEW-LIST          | OK     | the list holds the dev org: target integration, the git user owns it and it is mine, nothing counted yet                                          |
| OTHER-TARGET      | OK     | new-2: work:new on another target branch warns and keeps the registered one                                                                       |
| OTHER-TARGET-LIST | OK     | the registered target branch is still integration                                                                                                 |
| MERGE-1-CHECK     | OK     | check-1: the validation of #3 succeeds [real CI]                                                                                                  |
| MERGE-1-DEPLOY    | OK     | deploy-1: the deployment job of integration updates the development orgs list [real CI]                                                           |
| MERGE-1-DASHBOARD | OK     | the dashboard holds the merged Pull Requests of integration, written by the CI job                                                                |
| MERGE-1-LIST      | OK     | the dev org misses one Pull Request, #3                                                                                                           |
| PIPELINE-1        | OK     | the DevOps Pipeline draws { "devOrgs": { "00DFf000004XaNOMA0": 1 }, "featureBranches": { "00DFf000004XaNOMA0": null } }                           |
| EDIT              | OK     | edit: register --org-id changes the target branch, the owner and the users                                                                        |
| EDIT-LIST         | OK     | target uat, owner e2e-lead, the git user is still one of the users (mine), nothing counted for uat yet                                            |
| VEHICLE-CHECK     | OK     | check-v: the validation of #4 succeeds [real CI]                                                                                                  |
| VEHICLE-DEPLOY    | OK     | deploy-v: the deployment job of uat updates the development orgs list [real CI]                                                                   |
| VEHICLE-LIST      | OK     | the dev org misses one Pull Request, #4, a vehicle carrying #3                                                                                    |
| BACKPROMOTE       | OK     | bp-run: the backpromote of uat into the dev org runs (start #3)                                                                                   |
| BACKPROMOTE-LIST  | OK     | the backpromote is recorded from uat and the dev org misses nothing anymore                                                                       |
| PIPELINE-2        | OK     | the DevOps Pipeline draws { "devOrgs": { "00DFf000004XaNOMA0": "none" } }                                                                         |
| REFRESH           | OK     | list --refresh lists the merged Pull Requests of uat again from the workstation (no job link), the count stays 0                                  |
| REMOVE            | OK     | remove: dev-org:remove removes the org                                                                                                            |
| REMOVE-LIST       | OK     | the list is empty                                                                                                                                 |
| REMOVE-DASHBOARD  | OK     | the dashboard says no org is registered                                                                                                           |
| PIPELINE-3        | OK     | the DevOps Pipeline draws { "devOrgs": { "00DFf000004XaNOMA0": null } }                                                                           |
