---
title: Configure Integrations between sfdx-hardis and Jira
description: With sfdx-hardis, enrich pull requests with JIRA info and post comments & tags on tickets when they are deployed to a Salesforce org
---
<!-- markdownlint-disable MD013 -->

- [Jira integration](#jira-integration)
  - [For git providers](#for-git-providers)
  - [For notifications providers](#for-notifications-providers)
  - [Update Jira issues](#update-jira-issues)
- [Global Configuration](#global-configuration)
  - [Identify Jira tickets](#identify-jira-tickets)
  - [Jira Cloud](#jira-cloud)
  - [Jira On-Premise](#jira-on-premise)
- [GitLab configuration](#gitlab-configuration)
- [Jira Deployments (optional)](#jira-deployments)
  - [With GitHub](#jira-deployments-github)
  - [With GitLab](#jira-deployments-gitlab)
  - [With Bitbucket](#jira-deployments-bitbucket)
  - [With other CI/CD platforms](#jira-deployments-others)
- [Technical notes](#technical-notes)

## Jira integration

If you use Jira on your project, sfdx-hardis can use it to enrich its integrations.

> When **ticketingProvider** is defined in `.sfdx-hardis.yml`, only that ticketing system is used: set it to `JIRA`, or leave it empty. An Aha! feature reference looks like a Jira key, so a project that tracks its work in Aha! sets it to `AHA` and follows the [Aha! integration](salesforce-devops-setup-integration-aha.md) page.

sfdx-hardis automatically analyzes commits and Pull Request descriptions to collect Jira ticket URLs.

You can **use the full URL of Jira tickets** in your commits and Pull Request descriptions.

> Use `https://sfdx-hardis.atlassian.net/browse/CLOUDITY-4`, not `CLOUDITY-4`.

If you do not use full URLs, a default regular expression is used, which you can override for better accuracy (see [Identify Jira tickets](#identify-jira-tickets)).

> In that case, `CLOUDITY-4` is detected, but make sure that JIRA_HOST is defined.

### For git providers

GitHub, GitLab, Azure, Bitbucket: post references to Jira tickets in Pull Request comments

![](assets/images/screenshot-jira-gitlab.jpg)

### For notifications providers

Slack, Microsoft Teams: add deployed Jira tickets to deployment notifications

![](assets/images/screenshot-jira-slack.jpg)

### Update Jira issues

Add comments and tags on Jira tickets when they are deployed in a major org.

The default tag is `UPPERCASE(branch_name) + "_DEPLOYED"`.

To override it, define the environment variable **DEPLOYED_TAG_TEMPLATE**, which must contain `{BRANCH}`.

Example: `DEPLOYED_TO_{BRANCH}`

![](assets/images/screenshot-jira-comment.jpg)

## Global configuration

> When possible, define these properties in the **.sfdx-hardis.yml** file, so that the VS Code SFDX Hardis extension can use them for UI features.

### Identify Jira tickets

- .sfdx-hardis.yml property: **jiraTicketRegex** or ENV variable **JIRA_TICKET_REGEX**

Define a regular expression with a capturing group that identifies the Jira tickets of your project in commit and Pull Request titles and bodies, for example `(CLOUDITY-[0-9]+)`.

If not defined, the default value is `(?<=[^a-zA-Z0-9_-]|^)([A-Za-z0-9]{2,10}-\d{1,6})(?=[^a-zA-Z0-9_-]|$)`

### Jira Cloud

Define the following variables:

- .sfdx-hardis.yml property **jiraHost** or ENV variable **JIRA_HOST** (example: `https://sfdx-hardis.atlassian.net/`)

For Basic Auth:

- **JIRA_EMAIL** (example: `nicolas.vuillamy@cloudity.com`)
- **JIRA_TOKEN**, to create by following the [Atlassian documentation](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/)

If you prefer to use Service Accounts with OAuth2, define the following:

- **JIRA_CLIENT_ID**
- **JIRA_CLIENT_SECRET**, to create by following the [Atlassian documentation](https://support.atlassian.com/user-management/docs/create-oauth-2-0-credential-for-service-accounts/)

Remember to grant the right scopes:

- **read:jira-work**: used to read Jira issue data for Pull Request comments.
- **write:jira-work**: used to post comments and update the deployment label on issues.

### Jira On-Premise

_Note: this does not seem to work with every on-premise Jira server._

Define the following CI/CD variables:

- .sfdx-hardis.yml property **jiraHost** or ENV variable **JIRA_HOST** (examples: `https://jira.cloudity.com/`, or with a path like `https://pid.cloudity.com/jira/`)
- **JIRA_PAT**, to create by following the [Atlassian documentation](https://confluence.atlassian.com/enterprise/using-personal-access-tokens-1026032365.html) (section **Creating PATs in the application**)

## GitLab configuration

If you are using GitLab, you need to update the Merge Request settings.

Go to Project -> Settings -> Merge Requests

Update **Merge Commit Message Template** with the following value:

```sh
%{title} Merge branch '%{source_branch}' into '%{target_branch}'

%{issues}

See merge request %{reference}

%{description}

%{all_commits}
```

Update **Squash Commit Message Template** with the following value:

```sh
%{title} Merge branch '%{source_branch}' into '%{target_branch}'

%{issues}

See merge request %{reference}

%{description}

%{all_commits}
```

## Jira Deployments (optional) { #jira-deployments }

Jira Cloud has its own view of deployments: the **Deployments** panel of a work item, the deployments timeline, and JQL searches like `deploymentEnvironmentType ~ "production"`. It is separate from the comments and labels that sfdx-hardis posts, and works without them.

sfdx-hardis cannot fill it with your Jira API token: Jira accepts deployments only from apps and OAuth credentials made for that. Your git platform can do it: it records the deployment job, and its Jira app sends it to Jira.

This is off by default. Compared with the sfdx-hardis comments:

- The app of your git platform looks for Jira keys by its own rules, not with `jiraTicketRegex`. A work item can have a sfdx-hardis comment and no deployment, or the other way around.
- The deployment has the status of the whole CI job: it is failed when a deployment action fails after the metadata was deployed.

### With GitHub { #jira-deployments-github }

1. Install the [GitHub for Atlassian app](https://support.atlassian.com/jira-cloud-administration/docs/integrate-with-github/) in Jira and connect your repository.
2. In `.github/workflows/process-deploy.yml`, uncomment the `environment` line of the job `process_deployment`. If your workflow was created with an older version of sfdx-hardis, add it at the level of `runs-on`:

    ```yaml
        environment: ${{ github.ref_name }}
    ```

    Do not add it to `check-deploy.yml` nor `check-major-branch-deploy.yml`: a check is not a deployment.

3. Jira guesses the type of an environment from its name, and shows the names it does not know as undefined environments. Map the names of your major branches in a `.jira/config.yml` file, on the main branch of the repository:

    ```yaml
    deployments:
      environmentMapping:
        development:
          - "integration"
        testing:
          - "uat"
        staging:
          - "preprod"
        production:
          - "main"
    ```

    List all your major branches: with this file, Jira does not guess any name anymore.

Good to know:

- The app reads the keys in commit messages, branch names and Pull Request titles ([Atlassian documentation](https://support.atlassian.com/jira-cloud-administration/docs/link-github-workflows-and-deployments-to-jira-issues/)). A key written only in the description of a Pull Request is found by sfdx-hardis, not by the app.
- GitHub creates the environments at the first deployment. If the repository already has an environment with the name of a branch, the job gets its secrets and waits for its protection rules.
- In a private repository, environments need a paid GitHub plan ([GitHub documentation](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)).

### With GitLab { #jira-deployments-gitlab }

1. Install the [GitLab for Jira Cloud app](https://docs.gitlab.com/integration/jira/connect-app/) and link the group of your project. The Jira integration of the project settings and the Jira DVCS connector do not send deployments.
2. Set the resource group of each major branch to `oldest_first`, as described in [Cancelled pipelines](salesforce-devops-setup-init-project.md#cancelled-pipelines). With an environment, GitLab can refuse to run the deployment of a merge after the one of a newer merge (**Prevent outdated deployment jobs**, in the CI/CD settings of the project), and the metadata of that merge may then never reach the org.
3. In `.gitlab-ci.yml`, uncomment the `environment` lines of the job `deploy_to_org`, or add them if your file is older:

    ```yaml
    deploy_to_org:
      environment:
        name: $CI_COMMIT_REF_NAME
    ```

4. GitLab guesses the tier of an environment from its name, and sends it to Jira as the type of the environment: `integration` is `testing`, `preprod` is `staging`, but `uat` and `main` are `other`. After the first deployment, set the right tier with the GitLab API:

    ```shell
    curl --request PUT --header "PRIVATE-TOKEN: <your_access_token>" \
      --data "tier=production" \
      "https://gitlab.example.com/api/v4/projects/<project_id>/environments/<environment_id>"
    ```

The app reads the keys in branch names, commit messages, and Merge Request titles and descriptions ([GitLab documentation](https://docs.gitlab.com/integration/jira/development_panel/)).

### With Bitbucket { #jira-deployments-bitbucket }

Bitbucket Cloud sends its deployments to the Jira site it is linked to, when a step has a `deployment` property. The default `bitbucket-pipelines.yml` has no line to uncomment, as a single step deploys all the major branches:

1. In the repository settings, **Deployments**, create one environment per major branch with its type (test, staging or production).
2. In `bitbucket-pipelines.yml`, replace the entry `"{integration,uat,preprod,production,main}"` by one entry per branch, and add `deployment: <environment>` to its step **Deploy to major org**, at the level of `name`.

Bitbucket runs one deployment at a time per environment: when a second merge comes during a deployment, its pipeline is paused and has to be [resumed by hand](https://support.atlassian.com/bitbucket-cloud/docs/set-up-and-monitor-deployments/). Resume them in merge order. The keys are read in the commit messages.

### With other CI/CD platforms { #jira-deployments-others }

The default Azure Pipelines and Jenkins files have no option for this. Azure DevOps records the deployments of `deployment` jobs only, and the job of the default `azure-pipelines-deployment.yml` is a regular `job`.

## Technical notes

This integration uses the following variables, which must be available from the pipelines:

- JIRA_HOST
- JIRA_EMAIL
- JIRA_TOKEN
- JIRA_PAT
- JIRA_CLIENT_ID
- JIRA_CLIENT_SECRET
