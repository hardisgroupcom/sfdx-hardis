---
title: Split a Salesforce deployment into several CI jobs
description: Run the pre-deployment actions, the metadata deployment and the post-deployment actions of sfdx-hardis as three CI jobs, and what you lose by doing so
---
<!-- markdownlint-disable MD013 -->

## Split the deployment into several jobs

!!! warning "Not recommended, not officially supported"
    This mode is not officially supported. The default CI/CD templates run a deployment as a single job, and this is the way sfdx-hardis is meant to be used. Split it only when a constraint of your CI platform leaves no other choice: the Validation and Deployment results comments of the Pull Request can no longer be used, the deployment notification no longer covers the deployment actions, and your pipeline has to guarantee the order of the three jobs itself.

By default one CI job runs the pre-deployment actions, deploys the metadata, then runs the post-deployment actions. A pipeline can split that into three jobs, for example to give the deployment its own timeout, to run the action jobs on a different runner, or to let an operator approve the deployment between them.

| Job | Command |
| --- | --- |
| Pre-deployment actions | `sf hardis:project:deploy:smart --pre-deploy-actions-only` |
| Metadata deployment | `sf hardis:project:deploy:smart --skip-pre-deploy-actions --skip-post-deploy-actions` |
| Post-deployment actions | `sf hardis:project:deploy:smart --post-deploy-actions-only` |

The three jobs run on the same commit, in that order, and the deployment job must not start when the pre-deployment job failed. The same flags work with `--check` for a validation pipeline.

### What each flag does

- `--pre-deploy-actions-only` runs the pre-deployment actions and nothing else: no metadata deployment, no Flow deletion, no post-deployment action, no deployment notification. The actions that change the content of the deployment (`remove-packagexml-items`) are left to the deployment job, which is the only place they mean anything. The job lists them.
- `--post-deploy-actions-only` runs the post-deployment actions and nothing else.
- `--skip-pre-deploy-actions` runs only the `remove-packagexml-items` actions, for the same reason, and says which ones it kept.
- `--skip-post-deploy-actions` runs no post-deployment action at all.

So the pre-deployment actions of the Pull Request run exactly once, split between the first and the second job.

### What keeps working

- The **Deployment actions** comment is re-read and merged before each write, so the three jobs do not overwrite each other. `runOnlyOnceByOrg`, the manual action checkboxes, the retry of a failed action with `sf hardis:project:action:run` and the values an action passes to a later one through `${{ actions.<id>.outputs.<name> }}` all behave as in a single job.
- A failed action still stops the actions after it, and still fails its job.

### What no longer works

- The **Validation** and **Deployment** results comments are built by each job from what that job did alone, and they share one comment per Pull Request. The last job to run replaces the content of the previous ones. Set [`disablePullRequestComments: true`](salesforce-devops-setup-integrations-home.md#disable-the-pull-request-comments) to stop posting them; the jobs warn when it is not set.
- The deployment notification (Slack, Teams...) is sent by the deployment job only, and reports the metadata, not the actions of the two other jobs.

### Example on GitLab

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
