---
title: Configure Integrations between sfdx-hardis and GitHub
description: With sfdx-hardis, post Deployment Status Comments on GitHub Pull Request from CI jobs
---
<!-- markdownlint-disable MD013 -->

## GitHub Pull Requests comments

To avoid having to open job logs to see deployment errors, sfdx-hardis can post them as a comment on the Pull Request UI.

To use this capability, all you need is to set **permissions on your workflows** and to pass your **GITHUB_TOKEN** to the job (see [full example](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/ci/.github/workflows/process-deploy.yml))

```yaml
    permissions:
      pull-requests: write

...
      env:
        GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        FORCE_COLOR: "1"
```

Every time you create a Pull Request, the CI job posts its result as a comment.

- Example with deployment success

![](assets/images/screenshot-gha-success.jpg)

- Example with deployment errors

![](assets/images/screenshot-gha-error.jpg)

Notes:

- This integration works with the sfdx-hardis pipeline, but also with home-made pipelines: just call [sf hardis:project:deploy:start](https://sfdx-hardis.cloudity.com/hardis/project/deploy/start/) instead of `sf project:deploy:start`.

- This integration uses the following variables:

  - GITHUB_TOKEN (provided by GitHub, but it has to be passed as an environment variable to the deployment jobs)

## One job at a time per org (optional) { #one-job-at-a-time-per-org }

Salesforce runs one deployment at a time in an org. With this setting, the deployment checks, the [major branch deployment check](salesforce-devops-setup-major-branch-check.md) and the deployments of an org wait for each other in the CI queue, instead of waiting in the org while their job runs. More details in [One job at a time per org](salesforce-devops-setup-init-project.md#one-job-at-a-time-per-org).

It is off by default. To turn it on, in `.github/workflows/check-deploy.yml`, `process-deploy.yml` and `check-major-branch-deploy.yml`, uncomment the `concurrency` block that follows the comment "Optional: one job at a time per org", and the `queue: max` line of the workflow `concurrency` at the top of `process-deploy.yml`.

- Turn on the three files together, each block with its `queue: max` line. Without it, GitHub keeps only one waiting job per group: a deployment check joining the group cancels the deployment that was waiting, and that merge is never deployed.
- `queue: max` is documented for GitHub.com only, not for GitHub Enterprise Server: do not turn this setting on there. Up to 100 jobs wait per group.
- GitHub does not guarantee in which order the waiting jobs of a group run.

If your pipeline files were created with an older version of sfdx-hardis, add the lines below to them.

`check-deploy.yml`, in the job `check_deployment`, at the level of `runs-on`:

```yaml
    concurrency:
      group: deploy-${{ github.event.pull_request.base.ref }}
      cancel-in-progress: false
      queue: max
```

`process-deploy.yml`, in the workflow `concurrency` at the top of the file:

```yaml
concurrency:
  group: ${{ github.ref }}-${{ github.workflow }}
  cancel-in-progress: false
  queue: max
```

and in the job `process_deployment`, at the level of `runs-on`:

```yaml
    concurrency:
      group: deploy-${{ github.ref_name }}
      cancel-in-progress: false
      queue: max
```

`check-major-branch-deploy.yml`, in the job `check_major_branch`, at the level of `runs-on`:

```yaml
    concurrency:
      group: deploy-${{ matrix.branch }}
      cancel-in-progress: false
      queue: max
```

## Using GitHub integration without GitHub Actions

You might want to use the GitHub integration with tools other than GitHub Actions, like Jenkins or Codefresh.

### Jenkins

When running on **Jenkins**, sfdx-hardis automatically detects the Jenkins environment and maps its variables to GitHub equivalents. You only need to set:

| Variable                    | Description                                                                                                                                                                          |
|:----------------------------|:-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| CI_SFDX_HARDIS_GITHUB_TOKEN | A [GitHub Personal Access Token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) stored as a Jenkins credential |

The following variables are **automatically derived** from Jenkins built-in variables (`GIT_URL`, `GIT_BRANCH`, `BUILD_URL`, `BUILD_NUMBER`, `JOB_NAME`, `CHANGE_ID`):

- `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_OWNER`, `GITHUB_SERVER_URL`: parsed from `GIT_URL` (git remote)
- `GITHUB_REF`, `GITHUB_REF_NAME`: from `GIT_BRANCH` / `CHANGE_BRANCH`
- `GITHUB_RUN_ID`: from `BUILD_NUMBER`
- `GITHUB_WORKFLOW`: from `JOB_NAME`
- Pull Request number: from `CHANGE_ID` (Jenkins Multibranch Pipeline)
- Job URL: from `BUILD_URL`

### Other CI systems

For other CI systems (Codefresh, etc.), you need to manually set the following variables:

| Variable                | Description                                                                                                                                                                    |
|:------------------------|:-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| GITHUB_TOKEN            | You might need to create a [GitHub Personal Access Token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) |
| GITHUB_REPOSITORY       | ex: `MyClient/crm-salesforce`                                                                                                                                                  |
| GITHUB_REPOSITORY_OWNER | ex: `MyClient`                                                                                                                                                                 |
| GITHUB_SERVER_URL       | ex: `https://github.mycompanydomain.com`                                                                                                                                       |
| GITHUB_API_URL          | ex: `https://github.mycompanydomain.com/api`                                                                                                                                   |
| GITHUB_GRAPHQL_URL      | ex: `https://github.mycompanydomain.com/api/graphql`                                                                                                                           |
| GITHUB_WORKFLOW         | ex: `Simulate Deployment (sfdx-hardis)`                                                                                                                                        |
| GITHUB_REF              | ex: `refs/pull/503/merge`                                                                                                                                                      |
| GITHUB_REF_NAME         | ex: `503/merge`                                                                                                                                                                |
| GITHUB_RUN_ID           | ex: `14282257027`. If you cannot get it, do not set the variable.                                                                                                              |
| PIPELINE_JOB_URL        | Direct link to the page showing your job results. ex: `https://yourserver.com/jobs/345`                                                                                        |

## Instructions for using Coding Agents

When using auto-fix with coding agents, the pipeline must be able to push a fix branch and create/update Pull Requests.

This works for both:

- GitHub Cloud (`github.com`)
- GitHub Enterprise Server / GitHub Enterprise Cloud custom domains

Add this in your deployment/check workflow step before running `sf hardis:*` commands:

```yaml
env:
  CI_SFDX_HARDIS_GITHUB_PUSH_TOKEN: ${{ secrets.GITHUB_TOKEN }}

run: |
  if [ -n "${CI_SFDX_HARDIS_GITHUB_PUSH_TOKEN:-}" ]; then
    git config user.email "sfdx-hardis-bot@cloudity.com"
    git config user.name "sfdx-hardis Bot"
    GITHUB_HOST=$(echo "${GITHUB_SERVER_URL:-https://github.com}" | sed -E 's#^https?://##')
    git remote set-url origin "https://x-access-token:${CI_SFDX_HARDIS_GITHUB_PUSH_TOKEN}@${GITHUB_HOST}/${GITHUB_REPOSITORY}.git"
    echo "[sfdx-hardis] GitHub push/PR auth enabled for coding agents"
  else
    echo "[sfdx-hardis] Skipping coding-agent GitHub auth setup: CI_SFDX_HARDIS_GITHUB_PUSH_TOKEN is not set"
  fi
```

Required secret/variable:

- `CI_SFDX_HARDIS_GITHUB_PUSH_TOKEN` (or `PAT`):
  - Use `secrets.GITHUB_TOKEN` if your workflow permissions include `contents: write` and `pull-requests: write`.
  - Otherwise create a fine-grained PAT with repository scopes `Contents: Read and write` and `Pull requests: Read and write`.

## Coding agents on a workstation

A coding agent that runs sfdx-hardis commands with `--agent` on a developer machine does not need a GitHub token in a `.env` file.

When no GitHub token variable is set, or when GitHub refuses the one that is set, sfdx-hardis uses the token of the [GitHub CLI](https://cli.github.com/) the developer is already logged in with, for the running command only. Nothing is written anywhere, and the token never appears in a log.

```sh
gh auth login
sf hardis:project:connection:check --type git --agent --json
```

The variables of the environment come first, then the `.env` file, then `gh`. GitHub Enterprise hosts work the same way: sfdx-hardis asks `gh` for the token of the host of the git remote.

See [hardis:project:connection:check](hardis/project/connection/check.md) and the variables `SFDX_HARDIS_PROVIDER_CLI_AUTH` and `SFDX_HARDIS_PROVIDER_TOKEN_CHECK` in [All environment variables](all-env-variables.md).
