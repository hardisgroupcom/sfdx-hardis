---
title: Configure Integrations between sfdx-hardis and external tools
description: With sfdx-hardis, manage sfdx integrations with Gitlab, GitHub, Azure, BitBucket, Microsoft Teams
---
<!-- markdownlint-disable MD013 -->

![](assets/images/integrations.png)

sfdx-hardis works out of the box without any integration: everything it reports is available in the job logs and in the terminal.

Configuring integrations with external tools makes that information easier to reach: deployment results posted directly in Pull Requests, notifications sent to Slack, Microsoft Teams, Google Chat or Email, links to your tickets, and AI assistance to solve deployment errors.

## Git Providers

Depending on your git provider, configure one of the following integrations.

- [GitHub](salesforce-devops-setup-integration-github.md)
  - Deployment status in Pull Request comments
  - Quick Deploy to improve performance

- [GitLab](salesforce-devops-setup-integration-gitlab.md)
  - Deployment status in Merge Request notes
  - Quick Deploy to improve performance

- [Azure Pipelines](salesforce-devops-setup-integration-azure.md)
  - Deployment status in Pull Request threads
  - Quick Deploy to improve performance

- [Bitbucket](salesforce-devops-setup-integration-bitbucket.md)
  - Deployment status in Pull Request comments
  - Quick Deploy to improve performance

## Pull Request comments

Whatever the git provider, sfdx-hardis can post up to four different comments on the same Pull Request. The first three start with a banner telling which comment you are reading, and how it went: the background says which comment it is, and the badge on its icon says how it went, green when it succeeded, red when it failed, orange when the job stopped for something that is not an error in the code. The banner replaces the title of the comment, which stays as the alt text of the image.

### Validation

![](assets/images/pr-banner-validation-success.png)

Posted by the validation job, before the merge. It contains the result of the deployment simulation on the target org: deployment errors, Apex test results, code coverage and Flow visual diffs.

![](assets/images/pr-banner-validation-waiting.png)

The orange clock means the validation stopped before any simulation: manual actions of the Pull Request are still to do in the target org (`failValidationOnPendingManualActions`). Tick them once done, and the validation runs again.

### Deployment

![](assets/images/pr-banner-deployment-success.png)

Posted by the deployment job, after the merge. It contains the result of the real deployment in the target major org.

![](assets/images/pr-banner-deployment-action-failed.png)

The orange warning sign means Salesforce accepted the metadata, and a post-deployment action failed afterwards: the org has the new metadata, and the failed action is to rerun or to fix.

### Deployment actions

![](assets/images/pr-banner-actions-pending.png)

Updated by both jobs. It tracks the [deployment actions](salesforce-devops-work-on-user-story-deployment-actions.md) of the Pull Request: which action ran in which org, and the checkboxes of the manual actions that are still waiting to be performed.

### Backpromotes

Written by `sf hardis:work:backpromote` and `sf hardis:project:action:run`, on feature and fix Pull Requests only: which developer sandboxes received the Pull Request, and the deployment actions run there. A promotion branch never gets this comment. It has no banner.

### Navigation between the comments

The comments are posted by different jobs and end up scattered among the other comments of the Pull Request, so each one displays a navigation line above its banner, with the Backpromotes entry last when that comment exists:

> [🔍 Validation](#) | **🚀 Deployment** | [🛠️ Actions](#) | [⤵️ Backpromotes](#)

The comment you are reading is in bold, the others are links to their own comment. Comments that do not exist yet are not listed. The same navigation is added at the very beginning of the Pull Request description, so the comments can be reached from the top of the Pull Request.

The description is only modified between the sfdx-hardis navigation markers: the text written by the author is left untouched.

On Azure DevOps, the description of a completed Pull Request can no longer be edited, so the validation job creates the deployment comment right away, with a "Waiting for the Pull Request to be merged" note and no banner. The deployment job updates that same comment once the merge happened, which keeps the Deployment entry of the navigation valid from the start.

### Disable the Pull Request comments

Set `disablePullRequestComments: true` in `config/.sfdx-hardis.yml`, or in a branch config file, to stop posting the comments that report a result: **Validation**, **Deployment**, the Flow diff comments that follow them, and the comments of the installed sf plugins.

```yaml
disablePullRequestComments: true
```

The **Deployment actions** and **Backpromotes** comments are still written: they are not reports, they store the state of the deployment actions (which action ran in which org, the manual action checkboxes, the retry of a failed action). Turning them off would break `runOnlyOnceByOrg`, the checkboxes and `sf hardis:project:action:run`.

Two reasons to use it:

- The Pull Requests of the project are easier to read without them.
- The CI pipeline splits a deployment into several jobs (pre-deployment actions, deployment, post-deployment actions). Each job builds the results comment from what it did alone, so the last one to run overwrites the comment of the previous ones with its own partial content. See [Split the deployment into several jobs](salesforce-devops-work-on-user-story-deployment-actions.md#split-the-deployment-into-several-jobs).

`SFDX_HARDIS_DISABLE_PULL_REQUEST_COMMENTS=true` does the same for a single job, and wins over the config property.

### Environment variables

| Variable                         | Effect when set to `false`                                                                                    |
|----------------------------------|---------------------------------------------------------------------------------------------------------------|
| `SFDX_HARDIS_PR_COMMENT_BANNERS` | Post the comments without their banner image, for example when the network blocks `raw.githubusercontent.com` |
| `SFDX_HARDIS_PR_COMMENT_NAV`     | Post the comments without the navigation line, and never modify the Pull Request description                  |
| `SFDX_HARDIS_PR_DESCRIPTION_NAV` | Keep the navigation in the comments, but never modify the Pull Request description                            |

## Message notifications

- [Slack](salesforce-devops-setup-integration-slack.md)
  - Notifications

- [Microsoft Teams](salesforce-devops-setup-integration-ms-teams.md)
  - Notifications

- [Google Chat](salesforce-devops-setup-integration-google-chat.md)
  - Notifications

- [Email](salesforce-devops-setup-integration-email.md)
  - Notifications

- [API (e.g. Grafana)](salesforce-devops-setup-integration-api.md)
  - Notifications

## Ticketing providers

- [Jira](salesforce-devops-setup-integration-jira.md)
  - Enrich Pull Request comments with ticket references and links
  - Enrich notifications with ticket references and links
  - Post a comment and a label on Jira issues when they are deployed in a major org

- [Azure Boards](salesforce-devops-setup-integration-azure-boards.md)
  - Enrich Pull Request comments with work item references and links
  - Enrich notifications with work item references and links
  - Post a comment and a tag on Azure work items when they are deployed in a major org

- [ServiceNow](salesforce-devops-setup-integration-servicenow.md)
  - Enrich Pull Request comments with record references and links
  - Enrich notifications with record references and links
  - Post a work note (and optionally a tag) on ServiceNow records when they are deployed in a major org

- [Aha!](salesforce-devops-setup-integration-aha.md)
  - Enrich Pull Request comments with feature references and links
  - Enrich notifications with feature references and links
  - Post a comment and a tag on Aha! features when they are deployed in a major org

- [Generic ticketing](salesforce-devops-setup-integration-generic-ticketing.md)
  - Enrich Pull Request comments with ticket references and links
  - Enrich notifications with ticket references and links

## Large Language Models (AI)

- [Agentforce](salesforce-ai-setup.md#with-agentforce)
  - Deployment Agent
  - Project Documentation

- [OpenAI, Anthropic, Gemini, Ollama](salesforce-ai-setup.md#with-an-llm-api-openai-anthropic-google-gemini-ollama)
  - Deployment Agent
  - Project Documentation