---
title: Danger Zone settings of a Salesforce CI/CD project
description: Why each setting of the sfdx-hardis Danger Zone moves away from DevOps best practices, and in which cases to use it anyway
---
<!-- markdownlint-disable MD013 -->

## Danger Zone settings

The **Danger Zone** tab of the [Pipeline Settings](vscode-extension-pipeline-settings.md#danger-zone) panel groups the settings that move a project away from the way sfdx-hardis is meant to be used:

- a major branch is promoted as a whole, through one Pull Request to the next major branch,
- deployments between major branches deploy the full source,
- deployments run the local Apex tests, and a coverage below the threshold fails them,
- the deployment actions of each Pull Request are collected, run and recorded in its comments,
- the Pull Request comments report the result of each validation and deployment,
- one CI job runs a whole deployment.

Each of them exists because some projects have a constraint that leaves no other choice. Before you turn one on, read why it is not recommended, and check that your project really is in one of the cases below.

Most of them are project settings, in `config/.sfdx-hardis.yml`. Those marked **branch** can also, or only, be set in the config file of a major branch (`config/branches/.sfdx-hardis.<branch>.yml`): the panel shows them in the **Danger Zone of a branch**.

| Setting                                                                               | Key                                                                                                                   | Scope           | Not recommended because                                                       | Use it anyway when                                                                         |
|---------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------|-----------------|-------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------|
| [Promotion branches](#promotion-branches)                                             | `enablePromotionBranches`, `allowedPromotionSteps`, `detectManualCherryPicks`, `promotionConflictMarkersIgnoredFiles` | project         | A subset of stories reaches the next org without having been tested together  | Approved stories must reach the next org while others of the same branch are not ready     |
| [Delta deployments between major branches](#delta-deployments-between-major-branches) | `enableDeltaDeploymentBetweenMajorBranches`                                                                           | project         | A delta leaves in the org what was changed there directly                     | Full deployments between major branches are too slow for the metadata base                 |
| [Custom Apex test classes](#custom-apex-test-classes)                                 | `enableDeploymentApexTestClasses`, `deploymentApexTestClasses`                                                        | project, branch | A hand-picked list misses the tests of code a change affects indirectly       | Running all local tests takes too long, and the team maintains the list                    |
| [Test level](#test-level)                                                             | `testLevel`                                                                                                           | branch          | It changes which regressions a deployment catches                             | Test classes that only pass in some orgs, like `SeeAllData=true` ones                      |
| [Test coverage not blocking](#test-coverage-not-blocking)                             | `testCoverageNotBlocking`                                                                                             | branch          | Untested code is deployed, and the real deployment then runs no test          | A non-production org whose coverage is below the threshold for reasons outside the project |
| [Skip code coverage](#skip-code-coverage)                                             | `skipCodeCoverage`                                                                                                    | branch          | Coverage is neither checked nor reported                                      | A non-production org that does not need a coverage check                                   |
| [Deprecated deployment plan](#deprecated-deployment-plan)                             | `enableDeprecatedDeploymentPlan`                                                                                      | project         | Deprecated, replaced by deployment actions                                    | A project that still has a `deploymentPlan`, until it moves to deployment actions          |
| [Delete Flow interviews](#delete-flow-interviews)                                     | `flowDeleteInterviews`                                                                                                | project         | Irreversible: in-flight processes are lost                                    | A Flow must be deleted, and its paused interviews can be thrown away                       |
| [Disable deployment actions](#disable-deployment-actions)                             | `disableDeploymentActions`                                                                                            | project, branch | No deployment action runs, no manual action is listed                         | The git provider cannot process the Pull Request history, or must not be called            |
| [Disable Pull Request comments](#disable-pull-request-comments)                       | `disablePullRequestComments`                                                                                          | project, branch | Validation and deployment results are only in the CI logs                     | Split deployment jobs, or a team that reads the results elsewhere                          |
| [Split deployment jobs](#split-deployment-jobs)                                       | `enableSplitDeploymentJobs`                                                                                           | project         | Not officially supported, results comments and notifications lose information | A CI platform constraint: separate timeouts, runners or an approval between the jobs       |

___

### Promotion branches

```yaml
enablePromotionBranches: true
allowedPromotionSteps:
  - source: uat
    target: preprod
```

**Why it is not recommended:** With sfdx-hardis you promote branches, not features: everything merged into `uat` goes to `preprod`, then to production, as one version, because the stories of a version were tested together. A promotion branch cherry-picks only some stories of `uat` onto the target branch, so the target receives a combination of stories no lower org received as such. Cherry-picked commits have new SHAs and can conflict, and the stories left behind still have to reach the target later.

**When to use it anyway:** Business sign-off happens per User Story, a release date is fixed, and `uat` holds a mix of approved and unapproved stories: one unapproved story would block all the others. Promote `uat` as usual as soon as you can.

- `allowedPromotionSteps` is required with it: it says between which branches a promotion can be assembled.
- `detectManualCherryPicks`: only when stories were already moved between major branches with cherry-picks made by hand. It costs one git provider call per Pull Request squash-merged into the target branch.
- `promotionConflictMarkersIgnoredFiles`: only for the files that hold conflict-marker lines on purpose, like documentation about merge conflicts.

Read more: [Promotion branches](salesforce-devops-promotion-branches.md).

### Delta deployments between major branches

```yaml
enableDeltaDeploymentBetweenMajorBranches: true
```

**Why it is not recommended:** Pull Requests between major branches deploy the full source, so the target org is put back in line with its branch, including what was configured directly in the org. A delta deploys only what changed: anything changed by hand in the org stays there. A delta can also pass where a later full deployment fails, for example after a picklist value was deleted while a Record Type still references it.

**When to use it anyway:** The metadata base is so large that full deployments between major branches are too slow, and the team accepts to keep its orgs free of direct changes. It is also required by [custom Apex test classes](#custom-apex-test-classes).

Read more: [Delta deployments](salesforce-devops-config-delta-deployment.md).

### Custom Apex test classes

```yaml
enableDeploymentApexTestClasses: true
deploymentApexTestClasses:
  - MyTestClass1
  - MyTestClass2
```

**Why it is not recommended:** The best practice is to run all local tests. A list chosen by hand runs only the tests someone thought of, and misses the tests of the code a change affects indirectly. sfdx-hardis refuses it unless [delta deployments between major branches](#delta-deployments-between-major-branches) are on too, so it adds the risks of that setting.

**When to use it anyway:** Running all local tests takes too long for the deployments of the project, and the team keeps the list of test classes up to date, in the config and in the Pull Request descriptions ([hardis:project:action:test-class:add](hardis/project/action/test-class/add.md)).

Read more: [Custom Apex Test Classes](hardis/project/deploy/smart.md#custom-apex-test-classes-optional).

### Test level

```yaml
# config/branches/.sfdx-hardis.uat.yml
testLevel: RunRepositoryTests
```

**Why it is not recommended:** Deployments run `RunLocalTests` by default. Another test level changes which tests run, so which regressions a deployment catches. Only set it in the config file of one branch, never for the whole project.

**When to use it anyway:** For special cases, like test classes with `SeeAllData=true` that only pass in some orgs: `RunRepositoryTests`, with a regular expression in the `--runtests` option to keep only some test classes.

Read more: [Test level and test class resolution](salesforce-devops-smart-deployment.md#test-level-test-class-resolution).

### Test coverage not blocking

```yaml
# config/branches/.sfdx-hardis.integration.yml
testCoverageNotBlocking: true
```

**Why it is not recommended:** A code coverage below the threshold no longer fails the deployment, so code without tests reaches the org. And when the simulation of a deployment passed thanks to this setting, the real deployment runs with `NoTestRun`.

**When to use it anyway:** In the config file of a non-production branch, for a limited time, when the coverage of its org is below the threshold because of code the project is not responsible for yet, and the team is raising it. Salesforce still enforces its own coverage requirement on production deployments.

### Skip code coverage

```yaml
# config/branches/.sfdx-hardis.integration.yml
skipCodeCoverage: true
```

**Why it is not recommended:** The code coverage of the deployment is neither checked nor reported for that branch.

**When to use it anyway:** In the config file of a non-production branch whose org does not need a coverage check. Never for production.

### Deprecated deployment plan

```yaml
enableDeprecatedDeploymentPlan: true
```

**Why it is not recommended:** `deploymentPlan` is deprecated. [Deployment actions](salesforce-devops-work-on-user-story-deployment-actions.md), at branch or Pull Request level, replace it.

**When to use it anyway:** The project still has a `deploymentPlan` in its config and has not moved it to deployment actions yet. Turn it on for the time of the migration only.

Read more: [Deployment plan (deprecated)](hardis/project/deploy/smart.md#deployment-plan-deprecated).

### Delete Flow interviews

```yaml
flowDeleteInterviews: true
```

**Why it is not recommended:** Deleting Flow interviews is irreversible and destroys in-flight process state: the paused processes of your users are lost.

**When to use it anyway:** A Flow listed in the destructive changes must be deleted, its paused interviews block the deletion, and the business confirmed they can be thrown away. Prefer the `FLOW_DELETE_INTERVIEWS` directive in the description of that one Pull Request to the project setting, so it is not left on for the next deletions.

Read more: [Flow deletion in destructive changes](hardis/project/deploy/smart.md#flow-deletion-in-destructive-changes).

### Disable deployment actions

```yaml
disableDeploymentActions: true
```

**Why it is not recommended:** The deployment actions of the branch config and of the Pull Requests are neither collected nor run, and no Pull Request scope is computed: no pre or post-deployment command, no manual action listed in the Pull Request comments, no `runOnlyOnceByOrg`.

**When to use it anyway:** The git provider API cannot process the Pull Request history of the repository (for example thousands of historical Merge Requests), or your pipelines must not call the git provider at all. `SFDX_HARDIS_DISABLE_DEPLOYMENT_ACTIONS=true` does the same for a single job.

Read more: [Disable deployment actions](salesforce-devops-work-on-user-story-deployment-actions.md#disable-deployment-actions).

### Disable Pull Request comments

```yaml
disablePullRequestComments: true
```

**Why it is not recommended:** The **Validation** and **Deployment** comments are where the team reads the result of a Pull Request without opening the CI logs: errors and their fix tips, test results, code coverage, Flow differences. Without them, only the CI logs hold that information. The **Deployment actions** and **Backpromotes** comments are still written: they store the state of the deployment actions.

**When to use it anyway:** The pipeline [splits the deployment into several jobs](#split-deployment-jobs), where each job would overwrite the results comment of the previous one. Or the team reads the validation and deployment results somewhere else. `SFDX_HARDIS_DISABLE_PULL_REQUEST_COMMENTS=true` does the same for a single job.

Read more: [Disable the Pull Request comments](salesforce-devops-setup-integrations-home.md#disable-the-pull-request-comments).

### Split deployment jobs

```yaml
enableSplitDeploymentJobs: true
disablePullRequestComments: true
```

!!! warning "Not recommended, not officially supported"
    This mode is not officially supported. The default CI/CD templates run a deployment as a single job, and this is the way sfdx-hardis is meant to be used. Split it only when a constraint of your CI platform leaves no other choice: the Validation and Deployment results comments of the Pull Request can no longer be used, the deployment notification no longer covers the deployment actions, and your pipeline has to guarantee the order of the three jobs itself.

**Why it is not recommended:** The three jobs each know only what they did: the results comments overwrite each other, and the deployment notification reports the metadata without the actions of the two other jobs. Nothing in sfdx-hardis checks that the jobs run on the same commit and in the right order: your pipeline has to.

**When to use it anyway:** Your CI platform forces it: the deployment needs its own timeout, the action jobs must run on another runner, or an operator must approve the deployment between the jobs.

**How it works:** The split flags of `sf hardis:project:deploy:smart` fail until `enableSplitDeploymentJobs: true` is set in `config/.sfdx-hardis.yml`.

By default one CI job runs the pre-deployment actions, deploys the metadata, then runs the post-deployment actions. A pipeline can split that into three jobs, for example to give the deployment its own timeout, to run the action jobs on a different runner, or to let an operator approve the deployment between them.

| Job                     | Command                                                                               |
|-------------------------|---------------------------------------------------------------------------------------|
| Pre-deployment actions  | `sf hardis:project:deploy:smart --pre-deploy-actions-only`                            |
| Metadata deployment     | `sf hardis:project:deploy:smart --skip-pre-deploy-actions --skip-post-deploy-actions` |
| Post-deployment actions | `sf hardis:project:deploy:smart --post-deploy-actions-only`                           |

The three jobs run on the same commit, in that order, and the deployment job must not start when the pre-deployment job failed. The same flags work with `--check` for a validation pipeline.

#### What each flag does

- `--pre-deploy-actions-only` runs the pre-deployment actions and nothing else: no metadata deployment, no Flow deletion, no post-deployment action, no deployment notification. The actions that change the content of the deployment (`remove-packagexml-items`) are left to the deployment job, which is the only place they mean anything. The job lists them.
- `--post-deploy-actions-only` runs the post-deployment actions and nothing else.
- `--skip-pre-deploy-actions` runs only the `remove-packagexml-items` actions, for the same reason, and says which ones it kept.
- `--skip-post-deploy-actions` runs no post-deployment action at all.

So the pre-deployment actions of the Pull Request run exactly once, split between the first and the second job.

#### What keeps working

- The **Deployment actions** comment is re-read and merged before each write, so the three jobs do not overwrite each other. `runOnlyOnceByOrg`, the manual action checkboxes, the retry of a failed action with `sf hardis:project:action:run` and the values an action passes to a later one through `${{ actions.<id>.outputs.<name> }}` all behave as in a single job.
- A failed action still stops the actions after it, and still fails its job.

#### What no longer works

- The **Validation** and **Deployment** results comments are built by each job from what that job did alone, and they share one comment per Pull Request. The last job to run replaces the content of the previous ones. Set [`disablePullRequestComments: true`](#disable-pull-request-comments) to stop posting them; the jobs warn when it is not set.
- The deployment notification (Slack, Teams...) is sent by the deployment job only, and reports the metadata, not the actions of the two other jobs.

#### Example on GitLab

This replaces the single `deploy_to_org` job of the default template:

```yaml
stages:
  - pre_deploy_actions
  - deploy
  - post_deploy_actions

.deploy_job: &deploy_job
  tags: [ubuntu]
  only: [pushes, web]
  except:
    variables:
      - $CI_COMMIT_REF_NAME !~ $DEPLOY_BRANCHES
  # A new merge never cancels a running deployment, and the jobs of the same branch org run one
  # after the other (set the resource group process mode to oldest_first, so they run in merge order)
  interruptible: false
  resource_group: deploy-$CI_COMMIT_REF_NAME
  artifacts:
    when: always
    paths: [hardis-report]
    expire_in: 1 week

pre_deploy_actions:
  <<: *deploy_job
  stage: pre_deploy_actions
  timeout: 60 minutes
  script:
    - sf hardis:auth:login
    - sf hardis:project:deploy:smart --pre-deploy-actions-only

deploy_to_org:
  <<: *deploy_job
  stage: deploy
  timeout: 150 minutes
  script:
    - sf hardis:auth:login
    - sf hardis:project:deploy:smart --skip-pre-deploy-actions --skip-post-deploy-actions

post_deploy_actions:
  <<: *deploy_job
  stage: post_deploy_actions
  timeout: 60 minutes
  script:
    - sf hardis:auth:login
    - sf hardis:project:deploy:smart --post-deploy-actions-only
```

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course does this, click by click, on an org of your own:

- [Lab 3.3 - Read the deployment log, and what .forceignore hides from it](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-3-deploy-to-integration-and-read-the-log/)

<!-- training-links:end -->
