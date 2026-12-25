---
title: Configure Integrations between sfdx-hardis and Bitbucket Pipelines
description: With sfdx-hardis, post Comments on Bitbucket Pull Request from CI jobs
---
<!-- markdownlint-disable MD013 -->

## Bitbucket Pull Request comments

To avoid having to open job logs to see deployment errors, sfdx-hardis can post them as a comment on the Pull Request UI.

To use this capability:

- Go to **Repository Settings -> Access Tokens** and create a Repository Access Token with the following scopes:
  - pullrequest
  - pullrequest:write
  - repository
  - repository:write
- Go to **Repository Settings -> Repository Variables** and create a variable named CI_SFDX_HARDIS_BITBUCKET_TOKEN with the access token as value

Every time you create a Pull Request, the CI job posts its result as a comment.

- Example with deployment success

![](assets/images/screenshot-bitbucket-success.png)

Notes:

- This integration works with the sfdx-hardis pipeline, but also with home-made pipelines: just call [sf hardis:project:deploy:start](https://sfdx-hardis.cloudity.com/hardis/project/deploy/start/) instead of `sf project:deploy:start`.

- This integration uses the following variables:
  - CI_SFDX_HARDIS_BITBUCKET_TOKEN
  - BITBUCKET_WORKSPACE
  - BITBUCKET_REPO_SLUG
  - BITBUCKET_BRANCH
  - BITBUCKET_PR_ID
  - BITBUCKET_BUILD_NUMBER

## One job at a time per org (optional) { #one-job-at-a-time-per-org }

Salesforce runs one deployment at a time in an org. With this setting, the deployment checks, the [major branch deployment check](salesforce-devops-setup-major-branch-check.md) and the deployments of an org wait for each other in the CI queue, instead of waiting in the org while their job runs. More details in [One job at a time per org](salesforce-devops-setup-init-project.md#one-job-at-a-time-per-org).

It is off by default. To turn it on, in `bitbucket-pipelines.yml`, uncomment the `concurrency-group` line of the steps **Simulate SFDX deployment**, **Check Major Branch Deployment** and **Deploy to major org**. The jobs of a group run one at a time, first in, first out.

If your pipeline files were created with an older version of sfdx-hardis, add the lines below to them.

`bitbucket-pipelines.yml`, one line in each of the three steps, at the level of `name`:

```yaml
          - step:
              name: Simulate SFDX deployment
              concurrency-group: deploy-$BITBUCKET_PR_DESTINATION_BRANCH

      - step:
          name: Check Major Branch Deployment
          concurrency-group: deploy-$BITBUCKET_BRANCH

      - step:
          name: Deploy to major org
          concurrency-group: deploy-$BITBUCKET_BRANCH
```

## Using Bitbucket integration from Jenkins

When running on **Jenkins**, sfdx-hardis automatically detects the Jenkins environment and maps its variables to Bitbucket equivalents. You only need to set:

| Variable                       | Description                                                                                                                                          |
|:-------------------------------|:-----------------------------------------------------------------------------------------------------------------------------------------------------|
| CI_SFDX_HARDIS_BITBUCKET_TOKEN | A Bitbucket repository access token with scopes `pullrequest`, `pullrequest:write`, `repository`, `repository:write`, stored as a Jenkins credential |

The following variables are **automatically derived** from Jenkins built-in variables:

- `BITBUCKET_WORKSPACE`, `BITBUCKET_REPO_SLUG`: parsed from `GIT_URL` (git remote)
- `BITBUCKET_BRANCH`: from `GIT_BRANCH` / `CHANGE_BRANCH`
- `BITBUCKET_BUILD_NUMBER`: from `BUILD_NUMBER`
- `BITBUCKET_PR_ID`: from `CHANGE_ID` (Jenkins Multibranch Pipeline)
- Job URL: from `BUILD_URL`
