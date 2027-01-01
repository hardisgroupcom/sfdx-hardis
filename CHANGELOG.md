# Changelog

## [beta] (main)

- Commands start faster, and the VS Code extension shows them as running about one second sooner.

## [8.33.1] 2027-01-01

- [hardis:project:dev-org:register](https://sfdx-hardis.cloudity.com/hardis/project/dev-org/register/) asks for the tags of the org, and whether it is the default one of its target branch.
- Yes/no questions of [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/), [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/) and [hardis:org:configure:data](https://sfdx-hardis.cloudity.com/hardis/org/configure/data/) that should propose No now do, instead of Yes.
- GitLab: a [GitLab CLI login](https://sfdx-hardis.cloudity.com/salesforce-devops-git-tokens/#use-the-gitlab-cli) made in the browser is accepted, not only one made with a token.
- The VS Code extension can connect with your [GitLab CLI](https://sfdx-hardis.cloudity.com/salesforce-devops-git-tokens/#use-the-gitlab-cli) or [Azure CLI](https://sfdx-hardis.cloudity.com/salesforce-devops-git-tokens/#use-the-azure-cli) login, in addition to the existing ways to connect.
- Documentation: a new animation explains [backpromotes](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/), and the [DevOps Pipeline](https://sfdx-hardis.cloudity.com/vscode-extension-devops-pipeline/) animation shows the development orgs.

## [8.33.0] 2026-12-31

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/), items listed in [package-deploy-on-change-only.xml](https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/#what-is-compared):
  - They are no longer deployed again when their XML is written differently but means the same as in the target org.
  - A change in a sharing rule or a custom label is no longer missed when its XML tag has an attribute.
- GitHub:
  - The VS Code extension can [connect with your GitHub CLI login](https://sfdx-hardis.cloudity.com/salesforce-devops-git-tokens/#use-the-github-cli), and the GitHub CLI fallback of coding agents now tells when the GitHub CLI is not logged in to the host.
  - Repositories hosted on GitHub Enterprise Cloud with data residency (`*.ghe.com`) are recognized and reached on their own API, and the new [gitProvider](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-github/#github-enterprise) property declares the git provider of a host that does not name it.
- ServiceNow: the [instance URL](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-servicenow/#instance-url) can be set once in `.sfdx-hardis.yml`, and ServiceNow records are then linked even where no ServiceNow credentials are available.
- Documentation: the [DevOps Pipeline](https://sfdx-hardis.cloudity.com/vscode-extension-devops-pipeline/) and [command execution panel](https://sfdx-hardis.cloudity.com/vscode-extension-command-runner/) guides show the new design of the VS Code extension.
- Security: upgrade ws to 8.23.4 and glob to 15.0.14 to fix security advisories.

## [8.32.0] 2026-12-29

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): the tips of three frequent Apex errors are now shown in the job log and the Pull Request comment: `Variable does not exist`, `Invalid type` and `Invalid field for upsert`.
- [Development orgs list](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/):
  - Choose the [default org](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/#default-org-and-tags) of each target branch and give tags to the orgs, so a coding agent finds the one to work in. The project can define the list of allowed tags.
  - [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/) can start a User Story in the default org, in the org that has a tag, or in a new or reused scratch org.
  - [hardis:project:dev-org:list](https://sfdx-hardis.cloudity.com/hardis/project/dev-org/list/) tells which orgs your computer is logged in to, and with which username.
  - The org a User Story is started in with `--target-org` becomes the default org of the project folder, like the ones chosen in the prompts.
- The logins of your orgs are kept out of the log files of these commands:
  - [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/): the password of the scratch org is still shown at the end on your computer, but no longer in the log of a CI job.
  - [hardis:scratch:pool:create](https://sfdx-hardis.cloudity.com/hardis/scratch/pool/create/): the login URL of the Dev Hub is still shown on your computer so you can copy it, but no longer in the log of a CI job.
  - [hardis:scratch:pool:refresh](https://sfdx-hardis.cloudity.com/hardis/scratch/pool/refresh/) and [hardis:config:get](https://sfdx-hardis.cloudity.com/hardis/config/get/): passwords, login URLs, tokens and package installation keys are shown as `***`, as in every message about saved settings. The `--json` result still holds the real values.
- GitLab:
  - A merge no longer cancels the deployment of the previous merge while it is still waiting to start. It needs GitLab 16.10 or later, and [a few settings](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-init-project/#cancelled-pipelines) in an existing project.
  - [release versioning](https://sfdx-hardis.cloudity.com/salesforce-ci-cd-release-versioning/) takes the next version when the tag name is already used, also on a server whose proxy hides the error messages. The deployment had no version tag there.

## [8.31.0] 2026-12-27

### New commands

- New [hardis:project:audit:profile-references](https://sfdx-hardis.cloudity.com/hardis/project/audit/profile-references/): lists what your Profiles refer to that an org does not have, so you know what to remove before deploying them.

### CI/CD pipeline

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/):
  - The beta auto-fix of deployment errors by a coding agent (`codingAgentAutoFix`) is [removed](https://sfdx-hardis.cloudity.com/salesforce-deployment-agent-autofix/), so your CI/CD jobs are easier to secure. The tips in the Pull Request comments do not change.
  - Items listed in [package-deploy-on-change-only.xml](https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/#package-deploy-on-change-onlyxml) are deployed only when they differ from the target org (`packageDeployOnChange.xml` is still read, but Profiles are now refused in it).
  - The deployment components report (CSV and Excel) gives the reason and the tip of each failed component.
- A `package.xml` that lists the same metadata type in several `<types>` blocks is now read entirely: only one of the blocks was used, so the items of the other ones were ignored, or lost when filtering the file.
- Communication subscription, engagement channel type, scheduling policy and CRM Analytics Data Cloud field metadata types are now recognized.

### Org monitoring

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/):
  - The backup [warns](https://sfdx-hardis.cloudity.com/salesforce-monitoring-metadata-backup/#incomplete-list-of-the-org) when metadata types that the org still has are missing from its list, instead of skipping them silently (#2392).
  - New `monitoringBackupCommandsPostRetrieve` property to run your own commands on the retrieved files before the changes are listed and notified (#2607).
  - Metadata types are less likely to be missing from the list of the org, which is now read with 20 requests at a time (`SF_LIST_METADATA_BATCH_SIZE` to change it). Deployments that list the target org use it too (#2392).
- [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/): the weekly PowerPoint report is now attached to the summary email. It no longer runs a coding agent, and uses the configured AI provider only to write the executive summary and the recommendations.

### Other commands

- [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/): scratch org features that the Salesforce CLI does not list, such as `Pardot` or `CustomerCommunityPlus`, now only log a warning instead of stopping the creation, like `sf org create scratch` (#2636).

### Integrations

- [Jira](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-jira/#jira-deployments): optional setting in the GitHub and GitLab CI/CD templates to show deployments in the Deployments view of Jira Cloud (#2574).

### Doc site and others

- [Security](https://sfdx-hardis.cloudity.com/salesforce-security-privacy/):
  - Every version, betas included, now becomes public on npm and in the Docker images only once a maintainer approves it with two-factor authentication.
  - The Security & Privacy page recalls the [warranty and liability](https://sfdx-hardis.cloudity.com/salesforce-security-privacy/#warranty-and-liability) terms of the license, and vulnerabilities are now reported privately on GitHub.
- The PowerPoint report dependency no longer installs image-size 1.2.1, which has two high severity advisories (it is now pinned to image-size 2.3.0, never loaded by pptxgenjs).
- The Apex documentation dependency (apexdocs 3.24.3) no longer installs js-yaml 4.1.1 and old copies of minimatch, which have known advisories.
- Jira unit tests now retry rejected credentials without contacting a Jira server.
- The Mermaid Docker command test now simulates Windows consistently on macOS and Linux.
- The Codex and HTTP unit tests now restore `PATH` and the proxy variables on Windows, instead of removing them for the test files that run after them.

## [8.30.0] 2026-12-18

### CI/CD pipeline

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/):
  - A successful deployment no longer ends with an error line when no ticketing system is connected, as in a local run without the CI/CD variables: a warning names the variables to set for the `ticketingProvider` the project declares, and a project without one gets a plain line.
  - A partial wildcard in `manifest/package-no-overwrite.xml`, like `MyPrefix_*`, now protects the matching items that exist in the target org, instead of deploying (overwriting) them.
  - The `--json` output gives the job id and the status of the deployment. When the wait for the result runs out, the error gives the job id of the deployment still running in the org, so it can be followed or resumed.
- [data deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-data/): data steps can now stop at the first SFDMU warning (such as rows rejected by the Bulk API) with the opt-in `failOnWarning` parameter or the `dataFailOnWarning` key. Rows already written stay written.
- [Deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#wait-for-an-org-condition) and [org initialization steps](https://sfdx-hardis.cloudity.com/salesforce-devops-org-initialization/#wait-for-an-org-condition): a new `waitFor` property, on any action type, waits after the action until SOQL queries return rows or none (for example permission set group recalculation after `deploy-sources`, or a feature provisioned after a settings deployment), with a poll interval and a timeout, instead of a fixed sleep. For work started by the metadata deployment itself (for example decision table activation), the new [`deploymentWaitFor`](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#wait-for-the-org-after-the-deployment) config key waits after the deployment of `sf hardis:project:deploy:smart`, before the post-deployment actions.

### Documentation generation

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): the object diagrams list their objects and relationships in the same order on each run, so a monitoring backup no longer commits object pages that changed only in order.

### Other commands

- [hardis:package:install](https://sfdx-hardis.cloudity.com/hardis/package/install/): lists and installs packages on the selected org. Keyed installs require a successful CLI exit and JSON status zero. Installation keys are passed through private temporary flag files and masked in command output, logs, editor events and errors. If the initial list fails, the command reports the error and stops before installation. Choosing Other now offers the installed version for configuration and skips the selection prompt when there are no new packages. It also skips installation when the same version is listed with a different ID length. After installation, it checks the requested versions before saving configuration or reporting success. If saving fails, the command confirms the packages are installed and explains how to retry.
- [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/): `--alias` names the new scratch org in normal creation too (it cannot be combined with `--pool`). `--create-only` with `--alias` and `--skip-hardis-hooks` creates a fresh scratch org for one day without changing defaults, generating a password or running Hardis initialization. The `--json` result has the same keys as normal creation, and passwords and auth URLs are `null`. New in both modes: `scratchOrgId`, `scratchOrgDevHubUsername` and `scratchOrgExpirationDate`.

## [8.29.0] 2026-12-13

### New commands

- New [hardis:project:replacement:apply](https://sfdx-hardis.cloudity.com/hardis/project/replacement/apply/): write the replacement rules that are the same for every org in the sources for good, also as a `hardis:work:save` cleaning.

### CI/CD pipeline

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/):
  - A Pull Request that changes no metadata no longer deploys metadata, delta or not: its deployment actions still run, and [FORCE_DEPLOY](https://sfdx-hardis.cloudity.com/salesforce-devops-smart-deployment/#skip-deployments-without-metadata-changes) in its title or description deploys anyway.
  - The pre-deployment actions, the metadata deployment and the post-deployment actions can run as [separate CI jobs](https://sfdx-hardis.cloudity.com/salesforce-devops-config-danger-zone/#split-deployment-jobs), a Danger Zone setting that is not recommended.
- New [disablePullRequestComments](https://sfdx-hardis.cloudity.com/salesforce-devops-config-danger-zone/#disable-pull-request-comments) setting to stop posting the Validation and Deployment results comments on Pull Requests.
- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): agent mode never waits for an answer anymore, and the org type can be chosen up front.
- [Release versioning](https://sfdx-hardis.cloudity.com/salesforce-ci-cd-release-versioning/):
  - With `releaseVersioningDataDictionary: true`, the data dictionary of a released version and its change log since the previous version are attached to the Release.
  - The branch setting `releaseVersioningCreateRelease` chooses which branches publish a Release: only the highest versioned branch by default.
- [One job at a time per org](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-init-project/#one-job-at-a-time-per-org):
  - GitHub, Bitbucket and Jenkins: optional settings in the CI/CD templates, so deployment checks and deployments of the same org wait for each other.
  - Azure: optional setting so the deployments of a branch run one at a time and in order.
  - GitLab: deployment checks and deployments targeting the same org no longer run at the same time.

### Org monitoring

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): `AUTO_UPDATE_GITLAB_CI_YML` now updates the `.gitlab-ci.yml` of a GitLab monitoring repository during the backup job, so the pipeline commits it. Before, only the deprecated monitoring command read the variable.
- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): in a repository that already has files, keeps them (`package.json`, Git hooks, MegaLinter and sfdx-hardis settings) and adds only the missing ones, and adds the monitoring lines its `.gitignore` lacks.

### Documentation generation

- [hardis:doc:data-dictionary](https://sfdx-hardis.cloudity.com/hardis/doc/data-dictionary/): new mode that reads the objects and fields from the repository metadata with no org, and a Change Log sheet of the fields changed since a past git ref.

### Integrations

- Azure Pipelines: the MegaLinter job of the Pull Request check template lints the files of the Pull Request, compared with its target branch instead of `main`.

### Doc site and others

- MegaLinter: the Code Analyzer runs use the sfdx-hardis `code-analyzer.yml` on GitHub and Azure too, and LWC, Aura and Flow no longer report a missing `apex-pmd-ruleset.xml` (a repository's own file goes at its root, named `code-analyzer.yml`).
- Docker images:
  - The Ubuntu image installs the latest Ubuntu security patches of its base packages, as the Alpine image already does.
  - The Salesforce CLI plugins that publish an Experience Cloud site and manage scratch org shapes and snapshots are included, so CI jobs no longer download them.
- Settings JSON schema:
  - Schema validators (v8r, MegaLinter) accept `.sfdx-hardis.yml` again.
  - Custom menus and commands accept `welcomeIconClass`, the color of their VS Code Welcome page tile.
- Dependencies upgraded, and their exact versions now ship with sfdx-hardis, so a plugin install gets the versions it was tested with.
  - Breaking: a YAML file whose multi-line list closes its bracket at the indentation of its key (`]` under `mergeTargets:`) is now refused: indent the bracket, or write the list on one line.
  - Node.js 22.21.1 or later is required.
- Doc: new [Danger Zone settings](https://sfdx-hardis.cloudity.com/salesforce-devops-config-danger-zone/) page, with why each setting is not recommended and when to use it anyway.
- Doc: the npm downloads, GitHub stars and contributors numbers of the [home page](https://sfdx-hardis.cloudity.com/) link to their pages.

## [8.28.0] 2026-11-29

- No longer in Beta: [promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/), [backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/), [replacement rules](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/), [org initialization](https://sfdx-hardis.cloudity.com/salesforce-devops-org-initialization/), [delta deployment with dependencies](https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/), custom Apex test classes during deployments and [hardis:org:diagnose:unusedlicenses](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unusedlicenses/).
- New [hardis:auth:logout](https://sfdx-hardis.cloudity.com/hardis/auth/logout/): revoke in the org the session a CI/CD job opened with `hardis:auth:login`, so frequent pipelines no longer pile up sessions against a concurrent sessions limit. Other sessions of the same user are left alone. The CI/CD templates of every git provider hold a commented step to run it at the end of each deployment job.
- New [hardis:project:connection:check](https://sfdx-hardis.cloudity.com/hardis/project/connection/check/): tell a coding agent whether the git provider and the ticketing system are connected, and how to fix it when they are not. In agent mode, a missing or refused GitHub, GitLab or Azure DevOps token is now read from `gh`, `glab` or `az`. Outside CI, the generic `PAT` and `ACCESS_TOKEN` variables are no longer read as GitHub or GitLab tokens.
- [Deployment assistant](https://sfdx-hardis.cloudity.com/salesforce-deployment-agent-error-list/): 85 more deployment errors come with their solution, tips point to the sfdx-hardis feature that solves them, and failed Apex tests and deployment level errors get a tip too.
- [hardis:work:backpromote](https://sfdx-hardis.cloudity.com/hardis/work/backpromote/): refuse to run from a detached HEAD, which left the checkout on the backpromote branch with a **Back to HEAD** button that did nothing.
- [Org monitoring](https://sfdx-hardis.cloudity.com/salesforce-monitoring-config-home/):
  - [hardis:org:test:agents](https://sfdx-hardis.cloudity.com/hardis/org/test/agents/): the output latency and an instruction adherence rated high or uncertain no longer fail agent test cases, and the report shows the result returned by Salesforce.
  - The lists of notification types skipped from the logs and metrics sent to Grafana now accept spaces after the commas.
- [hardis:git:pull-requests:extract](https://sfdx-hardis.cloudity.com/hardis/git/pull-requests/extract/): in agent mode, never asks for the git provider, and says why it cannot be used.
- Azure DevOps: the links to Pull Requests and branches posted from a workstation name the repository again.
- Fewer dependencies and faster startup: the Excel, browser and Apex documentation libraries load only when a command needs them.
- [AI](https://sfdx-hardis.cloudity.com/salesforce-ai-setup/): OpenAI, Anthropic, Gemini and Ollama are called directly instead of through LangChain, for a smaller install, and the [LangChain settings are renamed](https://sfdx-hardis.cloudity.com/salesforce-ai-setup/#renamed-settings) (the former names still work).
- Upgrade **i18next** to 26.7.2, which fixes a denial of service through recursive object merging (CVE-2026-63402).
- Docker images: keep TypeScript 6, as the TypeScript 7 compiler binary ships a vulnerable golang.org/x/text (CVE-2026-56851, CVE-2026-56852).
- [hardis:project:skills:import](https://sfdx-hardis.cloudity.com/hardis/project/skills/import/) is deprecated and always fails: Cloudity Agentic Factory is now distributed as private plugins of your coding agent.
- [hardis:doc:plugin:generate](https://sfdx-hardis.cloudity.com/hardis/doc/plugin/generate/): an `index.md` written by hand is kept instead of being rebuilt from README.md.
- Doc: new [home page](https://sfdx-hardis.cloudity.com/), with header links on every page, and a [Professional services](https://sfdx-hardis.cloudity.com/salesforce-professional-services/) page.
- Doc: new [Community plugins](https://sfdx-hardis.cloudity.com/sfdx-hardis-plugins/#community-plugins) list on the plugins page, with [apex-code-coverage-transformer](https://github.com/mcarvin8/apex-code-coverage-transformer) and [apex-test-list](https://github.com/wisefoxme/apex-test-list).

## [8.27.0] 2026-11-23

- **Release versioning** ([doc](https://sfdx-hardis.cloudity.com/salesforce-ci-cd-release-versioning/)): each successful deployment gets a semver tag, from release candidates in UAT to the plain version in production.
  - Release candidates such as v1.5.0-rc.3 come from UAT, and the plain version such as v1.5.0 comes from production, with a GitHub or GitLab Release holding its release notes.
  - Each branch can name its release candidates its own way, such as v1.5.0-pi2-it4-uat-rc1, with variables you raise in the config or with CI/CD variables.
  - The version shows in the Pull Request comment and the notification, and can optionally be written on tickets.
  - The VS Code DevOps Pipeline shows the versions on demand, with a **Versions** button that is off by default.
  - New [hardis:project:version:list](https://sfdx-hardis.cloudity.com/hardis/project/version/list/): lists the version of each versioned branch, the version each promotion would create, and the history of the version tags.
  - [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/): with a plain version tag, the release notes start from the previous plain version instead of one of its release candidates.
- New [hardis:project:deploy:cancel](https://sfdx-hardis.cloudity.com/hardis/project/deploy/cancel/): when a CI job is cancelled, its deployment simulation is now cancelled in the Salesforce org too, and a deployment after a merge is no longer cancelled by the next merge ([update your workflow files](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-init-project/#cancelled-pipelines)).
- CI/CD templates: settings to uncomment and documentation to deploy every merge of a major branch, for projects using Quick Deploy or delta deployments.
- Target branches configured with a label (`preprod,HOTFIX tickets`) are accepted by [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/) and [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/) in agent mode, and by backpromote ([#2505](https://github.com/hardisgroupcom/sfdx-hardis/issues/2505)).
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): an sf plugin can choose the Apex tests of a validation or a deployment with the new [sfdx-hardis:test-selection](https://sfdx-hardis.cloudity.com/sfdx-hardis-plugins/#choose-the-apex-tests) event.
- [Monitoring](https://sfdx-hardis.cloudity.com/salesforce-monitoring-config-home/):
  - [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): no longer fails when the org refuses to retrieve more than 10000 files: it leaves out the least useful types and sends a warning explaining how to fix the filters.
  - `NOTIF_API_SKIP_LOGS=UNUSED_USERS` now also keeps the user rows of the other active and inactive user checks out of the logs.

## [8.26.0] 2026-11-19

- [hardis:project:deploy:start](https://sfdx-hardis.cloudity.com/hardis/project/deploy/start/), [hardis:project:deploy:validate](https://sfdx-hardis.cloudity.com/hardis/project/deploy/validate/) and [hardis:project:deploy:quick](https://sfdx-hardis.cloudity.com/hardis/project/deploy/quick/): no longer fail with an unknown flag error when run from VS Code.
- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): a documentation that cannot be generated or published no longer fails the backup job, it sends a warning notification instead.
- [hardis:org:diagnose:instanceupgrade](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/instanceupgrade/): the days left before the Salesforce upgrade are no longer shown as a negative number, the log line shows the org URL instead of raw markdown, and the notification is a warning only in the last 15 days.
- [hardis:org:diagnose:unusedlicenses](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unusedlicenses/): the reports of deleted and failed assignments no longer overwrite the report of unused assignments.
- [hardis:doc:mkdocs-to-cf](https://sfdx-hardis.cloudity.com/hardis/doc/mkdocs-to-cf/): the AI and diagram caches are no longer published as pages, and the site of a large org fits the Cloudflare Pages file size limit.
- [hardis:doc:plugin:generate](https://sfdx-hardis.cloudity.com/hardis/doc/plugin/generate/): command pages can show screenshots of the command and list the reports it writes.
- [hardis:doc:fieldusage](https://sfdx-hardis.cloudity.com/hardis/doc/fieldusage/): no longer fails with an unknown flag error when run from VS Code.
- [hardis:org:community:update](https://sfdx-hardis.cloudity.com/hardis/org/community/update/): no longer fails with an unknown flag error when run from VS Code.
- [hardis:org:purge:apexlog](https://sfdx-hardis.cloudity.com/hardis/org/purge/apexlog/): the Apex logs are purged in the org given with `--target-org`, not in the default org, and their count no longer includes the CSV header.
- [hardis:org:purge:flow](https://sfdx-hardis.cloudity.com/hardis/org/purge/flow/): the Flow interviews report fills its Created By column.
- [hardis:org:purge:profile](https://sfdx-hardis.cloudity.com/hardis/org/purge/profile/): the profiles given with `--profiles` are used without asking again, and the run ends in error when the muted profiles cannot be deployed.
- [hardis:org:user:freeze](https://sfdx-hardis.cloudity.com/hardis/org/user/freeze/) and [hardis:org:user:unfreeze](https://sfdx-hardis.cloudity.com/hardis/org/user/unfreeze/): the report fills the Profile column of each user.
- [hardis:package:version:list](https://sfdx-hardis.cloudity.com/hardis/package/version/list/): lists the versions of the Dev Hub given with `--target-dev-hub`, not only of the default one.
- [hardis:project:create](https://sfdx-hardis.cloudity.com/hardis/project/create/): the org type, project name and development branch given as flags are used without asking again.
- [hardis:project:clean:profiles-extract](https://sfdx-hardis.cloudity.com/hardis/project/clean/profiles-extract/): the workbook opens in Excel without asking to repair it.
- [hardis:project:generate:gitdelta](https://sfdx-hardis.cloudity.com/hardis/project/generate/gitdelta/): no longer crashes when HEAD or the oldest commit of the branch is picked as the starting commit, and the delta up to the local files not committed yet works again.
- Doc: every command page shows the command running in VS Code, and the reports it writes opened in Excel.
- Doc: the site is built with the command pages of the merged code, not with those of the previous beta.

## [8.25.0] 2026-11-16

- **What will break** ([doc](https://sfdx-hardis.cloudity.com/salesforce-monitoring-what-will-break/)): one report tells what dated Salesforce changes will break in your org, when, and what to do before, and confirms when nothing will.
  - New [hardis:org:diagnose:what-will-break](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/what-will-break/), run every day by the monitoring, from authentication changes to retired API versions and release updates.
  - [hardis:org:diagnose:legacyapi](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/legacyapi/) and [hardis:org:diagnose:releaseupdates](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/releaseupdates/) are deprecated: the monitoring runs What will break instead, and keeps their settings.
  - [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/): the Connected Apps usage report tells which apps to move to External Client Apps before Summer '27, the notification attaches its report again, and the usernames of that report are anonymized in CI.
  - Each thing that will break gets its own row, naming the app, user or data source, with the exact steps to fix it and keep it from breaking again.
  - A release update that enforces a change another check already covers is not listed twice: that check shows its due date and when to enable it.
  - Each known release update says in plain words what stops working and what to do, with a link to its official Salesforce page.
  - Only what really breaks is listed: Salesforce's own apps and people who are simply asked to log in again are left out.
  - In VS Code, each check shows its progress while it runs.
  - [hardis:org:diagnose:legacyapi](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/legacyapi/): one API clients file per range of API versions, so two ranges of the same severity no longer overwrite each other, and an org with millions of calls gets its report in minutes (CSV only above 100,000 calls).
  - Grafana: new What will break row on the Org Security dashboard.
- [Browser deployment action](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-browser/#deployment-errors-a-browser-action-solves):
  - The deployment assistant suggests it for the errors it can solve, with the command that adds it to your Pull Request.
  - The AI deployment assistant and the coding agent that fixes deployment errors suggest it too.
  - Each Browserforce setting links to its documentation page.
  - New with Browserforce 7.2.0: rename in the target org a picklist value renamed in the sources, and turn on Einstein Conversation Insights before deploying Call Summaries.
- [sfdx-hardis plugins](https://sfdx-hardis.cloudity.com/sfdx-hardis-plugins/#react-to-sfdx-hardis-events): plugins receive the validation, deployment and Apex test run results that Salesforce returns to sfdx-hardis, and can post their own Pull Request comment through your git provider.
- [sfdx-hardis plugins](https://sfdx-hardis.cloudity.com/sfdx-hardis-plugins/#available-events): two new events, so a plugin can decompose metadata after a retrieve and recompose it before a deployment.
  - `sfdx-hardis:retrieve-done`: sent by [hardis:source:retrieve](https://sfdx-hardis.cloudity.com/hardis/source/retrieve/) once the retrieve is over, with its status and what was asked.
  - `sfdx-hardis:validation-start` and `sfdx-hardis:deployment-start`: sent by [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/), [hardis:project:deploy:start](https://sfdx-hardis.cloudity.com/hardis/project/deploy/start/) and [hardis:project:deploy:validate](https://sfdx-hardis.cloudity.com/hardis/project/deploy/validate/) before anything reads the local sources.
- [hardis:project:deploy:start](https://sfdx-hardis.cloudity.com/hardis/project/deploy/start/), [hardis:project:deploy:validate](https://sfdx-hardis.cloudity.com/hardis/project/deploy/validate/) and [hardis:project:deploy:quick](https://sfdx-hardis.cloudity.com/hardis/project/deploy/quick/):
  - They no longer fail in agent mode.
  - Start and validate keep the source folder given with its short flag.
  - Validate only validates the deployment: it deployed the metadata unless asked for a dry run.
  - Quick runs the Quick Deploy of a validated job instead of failing.
- [hardis:org:diagnose:unused-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unused-connected-apps/):
  - New `--days` flag and **UNUSED_CONNECTED_APPS_DAYS** env var to choose after how many days without OAuth token use a Connected App is reported (default 180).
  - The XLSX report is attached to the notification (it was generated after the notification was sent).
  - The LastOAuthUsageBy column shows the user instead of the date.
  - Names in **ALLOWED_INACTIVE_CONNECTED_APPS** are trimmed, so `My App 1, My App 2` works.
- [hardis:doc:flow2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/flow2markdown/) and [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Flow diagrams drawn with Docker no longer fail with a permission error in the sfdx-hardis Docker images.
- [hardis:doc:mkdocs-to-cf](https://sfdx-hardis.cloudity.com/hardis/doc/mkdocs-to-cf/) and [hardis:doc:mkdocs-to-salesforce](https://sfdx-hardis.cloudity.com/hardis/doc/mkdocs-to-salesforce/): the site is built with the Zensical Docker image when Zensical cannot be installed with pip, as in the Ubuntu Docker image.
- [hardis:org:test:apex](https://sfdx-hardis.cloudity.com/hardis/org/test/apex/): failing tests fail the command when an Apex class or test method name contains "Outcome" (its coverage row was read as the outcome of the test run, so the command exited with code 0).
- [hardis:project:generate:flow-git-diff](https://sfdx-hardis.cloudity.com/hardis/project/generate/flow-git-diff/): compare a Flow between 2 branches (ex: `--commit-before origin/main --commit-after origin/integration`), and the prompts list the branches after the commits of the Flow.
- GitHub: QuickDeploy finds the validation of Pull Requests merged long after they were created (closed Pull Requests are now searched by update date instead of creation date).
- Docker images: lighter, with the Docker client and a Java runtime instead of the full Docker engine and JDK, and no bundled Codex.
- Ubuntu Docker image: the build falls back to the kernel.org Ubuntu mirror when archive.ubuntu.com cannot be reached.
- VS Code: the main report of a command is the first report button, before its detail reports (What will break, Apex and Flow errors, legacy API calls, Connected Apps, storage stats, object field usage, DORA report).
- [Codex AI provider](https://sfdx-hardis.cloudity.com/salesforce-ai-setup/#with-codex-directly): sfdx-hardis no longer bundles Codex, install the Codex CLI or use a with-agents Docker image.
- Doc: the [window of a Pull Request](https://sfdx-hardis.cloudity.com/vscode-extension-devops-pipeline/#find-and-open-any-pull-request) in VS Code explains its new search bar (Ctrl+F).
- Doc: the DevOps Pipeline pictures show the **Major branches | Feature branches | Dev orgs** switch, and the settings menu lists Replacement Rules and Register a development org.
- Upgrade **fast-xml-parser** to 5.12.0 to fix security advisory GHSA-474x-hrwr-fgx4.

## [8.24.0] 2026-11-08

- **Browserforce** ([doc](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-browser/)): apply the Setup settings the Metadata API cannot deploy, with your Pull Request.
  - New [Browser](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-browser/) deployment action type, for example to change the API name of a picklist value.
  - The [User Access Policy](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-user-access-policy/) action now activates User Access Policies and runs Apply To All.
  - Both types can also be [org initialization steps](https://sfdx-hardis.cloudity.com/salesforce-devops-org-initialization/).
- **Scratch org snapshots** ([doc](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-scratch-org-pool/#use-scratch-org-snapshots-for-pull-requests)), off by default: the scratch org of a Pull Request starts from a snapshot of its target branch and only gets what changed since, instead of the whole project.
  - New [hardis:scratch:snapshot:refresh](https://sfdx-hardis.cloudity.com/hardis/scratch/snapshot/refresh/): takes a new snapshot of a major branch at each push, from a job of the CI/CD templates of every git platform.
  - A scratch org pool comes first, and its refresh fills the pool from the snapshot instead of a full deployment.
  - A Pull Request that changes an org initialization step gets an empty scratch org, so the change is tested.
  - [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): with an empty pool, starts the scratch org from the snapshot of the branch.
  - [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/): new **SCRATCH_ORG_SNAPSHOT** env var to start from a given snapshot.
- **Development orgs list** ([doc](https://sfdx-hardis.cloudity.com/salesforce-devops-dev-orgs/)): see which dev sandboxes and scratch orgs miss Pull Requests merged into their target branch, so their owners know when to backpromote.
- **Agentforce agents in CI/CD** ([doc](https://sfdx-hardis.cloudity.com/salesforce-ci-cd-agentforce-agents/)): retrieve an agent as Agent Script, deploy it with your Pull Request, then publish and activate it in each org.
  - New [hardis:org:retrieve:agent](https://sfdx-hardis.cloudity.com/hardis/org/retrieve/agent/): retrieves a version of an agent as one Agent Script with its dependencies, so a new version shows as a plain change in the Pull Request.
  - New cleaning `autoAddAgentsDeploymentActions` ([hardis:project:clean:agents-deployment-actions](https://sfdx-hardis.cloudity.com/hardis/project/clean/agents-deployment-actions/)), run by [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/): adds the deployment actions of each changed agent.
  - New deployment actions to [publish an agent](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-agent-publish/), [create its running user](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-agent-running-user/) and [activate its latest version](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-agent-activate/), in each org.
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): the running user of a service agent is replaced by the user of the target org.
  - New deployment tip for [an agent running user without access to the agent](https://sfdx-hardis.cloudity.com/sf-deployment-assistant/Agent-running-user-has-no-access-to-the-agent/).
  - The MegaLinter configuration no longer lints the agent files as JSON.
- New [hardis:project:action:types](https://sfdx-hardis.cloudity.com/hardis/project/action/types/): describes what each deployment action type expects, for AI agents and scripts.
- [Deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/): documentation split into an overview and one page per action type, each with a screenshot of its editor in VS Code.
- [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/): a file already modified before the cleaning and changed again by it, such as the draft deployment actions, is now committed with the cleaned files instead of being left out of the push.
- Delta deployment with `useDeltaDeploymentWithDependencies`: a command that reads two manifests no longer extends the second delta with the components of the first.
- [hardis:doc:plugin:generate](https://sfdx-hardis.cloudity.com/hardis/doc/plugin/generate/): every generated page has a title and a meta description for search engines.
- Documentation site: new [llms.txt](https://sfdx-hardis.cloudity.com/llms.txt), which lists every page, command and setting for coding agents, with a link to its Markdown source.

## [8.23.0] 2026-11-06

- [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/#3-answer-the-conflicts-if-any) (Beta), [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/):
  - New "solve the conflicts now" answer, which opens the conflicting files in VS Code and continues once they are solved.
  - New risky `take-source` answer (also `--on-conflict take-source`), which keeps the source branch version of the conflicting lines and lists those files in the Pull Request for review.
  - Committing a story with its conflict markers no longer fails on the git hooks of the project (Husky, pre-commit...).
- [Major branch deployment check](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-major-branch-check/):
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): new mode to check every night that a major branch can still be deployed to its org, without commenting the last merged Pull Request nor replaying its deployment actions.
  - The default CI/CD templates hold the job, ready to schedule. On GitLab, add `--major-branch-check` to your existing `check_deploy_to_current_branch_org` job.
  - The VS Code DevOps Pipeline can color each major branch with the result of its last check.
- [Replacement rules](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/) (Beta): the logs and the Pull Request comment name the elements each rule removed or changed in each file, like the user permissions removed from a Profile, never their values.
- Default CI/CD files now start with the URL of the template they come from, to upgrade them by hand or with a coding agent.

## [8.22.0] 2026-11-02

- [hardis:ticket:list](https://sfdx-hardis.cloudity.com/hardis/ticket/list/), [hardis:ticket:whoami](https://sfdx-hardis.cloudity.com/hardis/ticket/whoami/), [hardis:ticket:meta](https://sfdx-hardis.cloudity.com/hardis/ticket/meta/) and [hardis:ticket:set-label](https://sfdx-hardis.cloudity.com/hardis/ticket/set-label/): **new commands** to search tickets with the same criteria on every ticketing system, show the authenticated account, list the types and statuses of a project, and label a ticket.
- [hardis:ticket:post-comment](https://sfdx-hardis.cloudity.com/hardis/ticket/post-comment/) can qualify the ticket in the same run (prefix, label, status, story points, assignee mention), its `--servicenow-field` becomes `--comment-field` (the former name still works), and [hardis:ticket:get](https://sfdx-hardis.cloudity.com/hardis/ticket/get/) reads several tickets at once.
- Ticket comments: on Azure Boards they are read and posted in the project of the work item, on JIRA Server / Data Center a code block no longer breaks the rest of the comment, and ServiceNow reports a tag it could not attach.
- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): the monitoring repository gets its `.gitignore` again, so `hardis-report/`, `config/user/` and certificates are no longer committed ([sfdx-hardis-training#196](https://github.com/hardisgroupcom/sfdx-hardis-training/discussions/196)).
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) and [hardis:doc:flow2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/flow2markdown/): no failed `sf org display` step in VS Code when no `TECHNICAL_ORG` is defined ([sfdx-hardis-training#141](https://github.com/hardisgroupcom/sfdx-hardis-training/discussions/141)).
- Doc: the [Install packages](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-install-packages/) page shows that `installPackagesDuringCheckDeploy` goes at the root of `.sfdx-hardis.yml` ([#2426](https://github.com/hardisgroupcom/sfdx-hardis/discussions/2426)).

## [8.21.0] 2026-10-30

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): deployment keywords in the Pull Request description or the latest commit (like NO_DELTA or nodelta) match in any case, and are ignored inside HTML comments and code blocks ([#2423](https://github.com/hardisgroupcom/sfdx-hardis/issues/2423)).
- [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/) and [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): System Administrator is now selected by default as the profile of the External Client App, in every org language.
- Doc: the [Replacement rules](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/) page shows an example and a screenshot of the rule editor for each rule type (`xml-value`, `xml-remove`, `text`), and its Rules and Values per org screenshots are zoomed out so every column can be read.
- Doc: the [Aha! integration](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-aha/) page explains how to pass the Aha! variables to pipelines created before 8.14.0.
- [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/#stories-cherry-picked-by-hand-before-promotion-branches-beta) (Beta): new `detectManualCherryPicks` setting, so the User Stories already cherry-picked by hand into the next branch, even through a squashed release branch, are no longer offered for promotion.
- Upgrade **picomatch** to 4.0.7.

## [8.20.1] 2026-10-27

- [Replacement rules](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/) (Beta): backpromotes, org initializations and deployments no longer fail or skip the rules with "Cannot find package 'picomatch'" ([#2403](https://github.com/hardisgroupcom/sfdx-hardis/issues/2403)).
- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): an org whose instance URL ends with a slash no longer stops the command with "is not a valid branch name" ([sfdx-hardis-training#248](https://github.com/hardisgroupcom/sfdx-hardis-training/issues/248)).
- [hardis:org:configure:data](https://sfdx-hardis.cloudity.com/hardis/org/configure/data/): the `export.json` it creates ends with a newline, so MegaLinter no longer pushes a fix commit on the Pull Request.
- Upgrade **fast-uri** to 3.1.9, which fixes four URI parsing and normalization flaws (CVE-2026-110180, CVE-2026-110306, CVE-2026-110095, CVE-2026-110725).

## [8.20.0] 2026-10-24

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/#flow-deletion-in-destructive-changes): Flows that are already deleted no longer show in the Flow deletion section of the Pull Request comments.
- [Deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#activate-user-access-policies): new action to activate User Access Policies after a deployment, which leaves them in Design and turns their automation off, with an option to Apply To All.
- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): on GitHub, running the command again after GitHub refused the push of the workflow on `main` now pushes it, instead of saying it was done.
- Reports: when a CSV or Excel report is open in Excel, the new one is written next to it as `report-2.xlsx` with a warning, instead of not being generated.
- [Docker images](https://sfdx-hardis.cloudity.com/installation/#trusted-certificate-authorities): Node.js 24.22.1 or later (October 2026 security release, 10 CVEs fixed), and git, Java and Python tools (pip, requests) stop trusting the emSign root certificates of the compromised eMudhra authority, like Node.js. Python `requests` now uses the system certificate bundle (`REQUESTS_CA_BUNDLE`): add a corporate proxy CA with `update-ca-certificates`, not to `certifi`.

## [8.19.0] 2026-10-19

- [Replacement rules](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/) (Beta): change metadata right before each deployment for the target org, with values per org, secrets from CI/CD variables, and removal of the XML elements an older API version refuses, edited from the new Replacement Rules panel of VS Code.
  - New [hardis:project:replacement:list](https://sfdx-hardis.cloudity.com/hardis/project/replacement/list/), [create](https://sfdx-hardis.cloudity.com/hardis/project/replacement/create/), [update](https://sfdx-hardis.cloudity.com/hardis/project/replacement/update/), [delete](https://sfdx-hardis.cloudity.com/hardis/project/replacement/delete/) and [preview](https://sfdx-hardis.cloudity.com/hardis/project/replacement/preview/): manage the rules from the terminal or a coding agent.
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): applies the rules, also on scratch orgs and backpromotes, and lists them with their warnings in the Pull Request comments.
- [Org initialization](https://sfdx-hardis.cloudity.com/salesforce-devops-org-initialization/) (Beta): one ordered list of steps sets up new scratch orgs and sandboxes, edited from the new Org Initialization panel of VS Code.
  - New [hardis:org:init](https://sfdx-hardis.cloudity.com/hardis/org/init/): run these steps on an existing scratch org or sandbox.
  - New [hardis:config:org-init](https://sfdx-hardis.cloudity.com/hardis/config/org-init/): the steps and the scratch org definition for a UI, with the languages, countries and releases of the Dev Hub, and settings or org shape features read from an org.
  - [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/): a scratch org taken from the pool is now fully initialized, brought up to date with your branch and given a clean source tracking, scratch orgs can use the org shape of their major branch, and errors in the scratch org definition or the steps are reported before the org is requested, and a project without devHubAlias can create scratch orgs again.
  - [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): no longer offers to initialize a selected sandbox.
- New [hardis:ticket:post-comment](https://sfdx-hardis.cloudity.com/hardis/ticket/post-comment/): post a markdown comment on JIRA, Azure Boards, ServiceNow or Aha! tickets, or update the one posted before.
- New [hardis:ticket:test-cases:init](https://sfdx-hardis.cloudity.com/hardis/ticket/test-cases/init/): write the test cases of a ticket into a notebook a tester fills in: an Excel workbook, a CSV or a markdown table.
- New [hardis:ticket:test-cases:upsert](https://sfdx-hardis.cloudity.com/hardis/ticket/test-cases/upsert/): create or update the test cases of a notebook in Azure DevOps, ServiceNow or Xray Cloud, and post their summary on the ticket.
- [hardis:org:data:import](https://sfdx-hardis.cloudity.com/hardis/org/data/import/) and [hardis:org:data:delete](https://sfdx-hardis.cloudity.com/hardis/org/data/delete/): in a production org without `sfdmuCanModify`, the command asks to confirm the modification of the org and authorizes SFDMU to modify it, instead of failing with "Entered instance URL '' does not match" ([vscode-sfdx-hardis#499](https://github.com/hardisgroupcom/vscode-sfdx-hardis/issues/499)). As in SFDMU, a Developer Edition org is not a production org: deleting its data no longer requires `"runnableInProduction": true`. hardis:org:data:delete now also reads the `SFDMU_CAN_MODIFY` environment variable, as hardis:org:data:import already did
- [hardis:scratch:pool:refresh](https://sfdx-hardis.cloudity.com/hardis/scratch/pool/refresh/): fills the pool from a Windows computer again.
- Ticketing: the deployment comments of JIRA, Azure Boards, ServiceNow and Aha! tickets now say the same thing, and the sfdx-hardis link of the JIRA one works again.
- [hardis:doc:data-dictionary](https://sfdx-hardis.cloudity.com/hardis/doc/data-dictionary/): documents Data Cloud Data Model Objects and Data Lake Objects, with their keys and a Data Cloud Relationships sheet.

## [8.18.1] 2026-10-15

- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/), [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/), [hardis:org:create](https://sfdx-hardis.cloudity.com/hardis/org/create/) and [hardis:org:connect](https://sfdx-hardis.cloudity.com/hardis/org/connect/): where no browser can be opened (Agentforce Vibes, a dev container, CI), the login link of the org is shown with a button to open it, instead of nothing. The link is kept out of the log file. On Windows, the browser now opens every time: `sf org open` run by a command exited before its browser launcher had run, so the org opened only sometimes.
- CI/CD pipeline templates: the check deploy, deployment and Apex test jobs now declare a job timeout above the deployment wait on every git platform, with a comment telling where to raise it.
- Pull Request comments: the carried Pull Requests are listed in numeric order, the fold says "N other Pull Requests" when the one being read is left out, and no sentence writes "Pull Request(s)" anymore
- Pull Request comments: banners with an orange badge for a validation waiting for manual actions and for a deployment whose post-deployment action failed, no "To do by hand" section once everything is done, the Backpromotes comment in the navigation line of feature Pull Requests, developer orgs named by the sandbox part of their instance URL or by their alias instead of an org id
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): an org given on the command line now takes precedence over the target org of the branch config file, and the whole deployment goes to that same org instead of mixing two orgs.

## [8.18.0] 2026-10-13

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/):
  - Deletes the files of the components deleted from the org: the first backup after the upgrade removes all the files left by past deletions.
  - Backs up complete Profiles, as the Metadata Retriever does in Auto mode: the first backup after the upgrade reports every Profile as updated.
  - Lists the metadata and the installed packages of the org given with `--target-org`, instead of the default org.
- [hardis:mdapi:read](https://sfdx-hardis.cloudity.com/hardis/mdapi/read/) reads several batches of components in parallel, up to 3 times faster on Profiles.
- Scratch orgs:
  - [hardis:scratch:pool:create](https://sfdx-hardis.cloudity.com/hardis/scratch/pool/create/): the scratch org pool can now be stored in the git provider, in a "Scratch Orgs Pool Dashboard" (an issue on GitHub and GitLab, a work item on Azure DevOps, a Pull Request on Bitbucket), with encrypted scratch org credentials.
  - GitHub, Azure DevOps, Bitbucket and Jenkins pipeline templates can now create a scratch org (or take one from the pool) and run Apex tests on it, like GitLab already did. Off by default.
  - [hardis:scratch:pool:view](https://sfdx-hardis.cloudity.com/hardis/scratch/pool/view/) no longer outputs scratch org credentials, and shows the last scratch orgs taken from the pool and the Dev Hub limits.
  - [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/): scratch orgs are signed up with the Salesforce CLI built-in app by default, so a Dev Hub authenticated through an External Client App no longer fails with error C-1016 (Salesforce CLI 2.147.7 or later).
- Documentation and command help now link to the [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com/) course at its final address.

## [8.17.0] 2026-10-11

- [hardis:doc:dora-report](https://sfdx-hardis.cloudity.com/hardis/doc/dora-report/): DORA metrics are now computed for each major org from the deployment jobs and Pull Requests of the git provider, without any org login, with the time each change takes to reach production and where it waits.
  - Deployments made outside the CI/CD pipeline are no longer counted, so the numbers of an existing report can change. A git provider token that can read CI jobs is now required.
- New [hardis:git:artifacts:download](https://sfdx-hardis.cloudity.com/hardis/git/artifacts/download/): download the report files a CI job published as artifacts (GitHub, GitLab, Azure DevOps), also behind the new Files button of the VS Code Pull Request view.
- ServiceNow: new option to keep the deployment job read-only on the tickets (no work note written), while they stay listed in the Pull Request comments and the notifications.
- ServiceNow: the ticket links of the Pull Request comments open the record directly, instead of a "Page not found" page on the Next Experience UI.
- Bitbucket: the list of Pull Requests already deployed through a promotion branch is drawn as a list in the Pull Request comments, instead of one long paragraph.
- [Deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/): a manual step to do before the deployment now holds the validation of the Pull Request even when it was declared for the deployment job only.
- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/) says the secrets go in the monitoring repository, and explains how to fix a push GitHub refuses for a missing `workflow` scope.
- [hardis:org:diagnose:legacyapi](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/legacyapi/): the link to the French article, whose site no longer exists, is removed.
- Doc: new [Pipeline Settings](https://sfdx-hardis.cloudity.com/vscode-extension-pipeline-settings/) page, listing every setting of the VS Code panel tab by tab, with the key it writes in `.sfdx-hardis.yml`.
- Doc: the [DevOps Pipeline](https://sfdx-hardis.cloudity.com/vscode-extension-devops-pipeline/) guide shows the running jobs and the job durations of the VS Code Pull Request view.
- [hardis:org:test:apex](https://sfdx-hardis.cloudity.com/hardis/org/test/apex/) retries when the network drops during a long test run, no longer reports failed tests with a 0% coverage when the run times out or its results cannot be retrieved, and waits 2 hours by default instead of 1.

## [8.16.0] 2026-10-09

- [Pull Request comments](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/#pull-request-comments):
  - Open on a verdict and a short table of checks, say whether the metadata was deployed and how to merge, fold the details, and stay under the size limit of each git provider.
  - Deployment errors show again when the Salesforce CLI prints warnings next to its result, instead of "There has been an issue parsing errors".
  - A deployment stopped by a lost connection to Salesforce says so in the job log and the comment, and asks to run the job again instead of reporting a parsing issue.
  - A deployment error on a component whose name holds a space, like a page layout, shows the whole name in bold.
  - A failed deployment action names the **Retry** button of the VS Code Deployment Actions tab, the label the extension shows.
  - Bitbucket: HTML tags and technical markers no longer show as text: folded sections become titled sections, and the markers are hidden. Upgrade the pipelines and the local CLIs of a Bitbucket project together: an older version does not read the comments written by this one.
  - Azure DevOps: the comments tell to mark a manual action as done with the Mark as done button of the VS Code extension, since only the author of a comment or a project administrator can tick its boxes there.
- [Deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/):
  - [hardis:project:action:set-status](https://sfdx-hardis.cloudity.com/hardis/project/action/set-status/):
    - Stops with an explanation when the git provider refuses to update the Deployment Actions comment, instead of saying the action was recorded.
    - Azure DevOps: a contributor can mark a deployment action as done (with this command or with Mark as done in VS Code) on a Pull Request whose comments were written by the pipeline: the update is added to the Deployment Actions thread and read by the next job.
  - Actions declared in the config of a branch whose name holds a slash (like `release/uat`) are found again by [hardis:project:action:run](https://sfdx-hardis.cloudity.com/hardis/project/action/run/) and [hardis:project:action:create](https://sfdx-hardis.cloudity.com/hardis/project/action/create/).
- Azure DevOps:
  - The Pull Request window of the DevOps Pipeline shows the Deployment Actions statuses and the validation and deployment results, which stayed empty because the commands run outside a pipeline could not read the Pull Request comments.
  - A command run outside a pipeline no longer ignores the Pull Requests of its own repository as belonging to another one.
  - [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/) no longer says the conflict prompt is in the Pull Request description when it was too long to fit there.
- Bitbucket: the `--json` output of the commands is no longer preceded by a banner of the Bitbucket client, which a program reading that output could not parse.
- Flow documentation and Flow diff comments show the value of an "Is Null" filter or condition (True or False) instead of leaving it empty, since "Is Null False" means "is not null".
- A damaged sfdx-hardis cache file (`~/.sfdx/.sfdx-hardis-cache.json`) no longer stops the commands: it is reset to an empty cache.

## [8.15.0] 2026-10-07

- [hardis:mdapi:read](https://sfdx-hardis.cloudity.com/hardis/mdapi/read/) can leave out the Profile and Permission Set entries that grant nothing.
- [hardis:project:clean:emptyitems](https://sfdx-hardis.cloudity.com/hardis/project/clean/emptyitems/) removes the empty CustomObject files that break deployments, and can run at each User Story save.
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/#flow-deletion-in-destructive-changes): a Flow that can not be deleted after the deployment no longer fails it, and a Flow referenced by another deleted Flow is retried once that Flow is gone.
- GitHub Actions: the validation and deployment comments of a Pull Request show again in the Pull Request window of the DevOps Pipeline, and the navigation line between the comments is filled again.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Apex class and Flow pages can now be protected with `DO_NOT_OVERWRITE_DOC=TRUE`, like the other pages, so what a person writes in them survives the next generation.
- The shared MegaLinter configuration no longer names two removed linters, so MegaLinter comments stop warning about them.

## [8.14.0] 2026-10-06

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/):
  - [Pull Request comments](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/#deployment-components-report) count the deployed components per metadata type, show the components protected by package-no-overwrite.xml, and an Excel report lists every component.
  - The code coverage comes first in Pull Request comments, and the protected metadata and Flow deletion tables are collapsed by default.
  - The [Flow deletion table](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/#flow-deletion-in-destructive-changes) of a validation Pull Request comment now says that nothing has been deleted yet and that the Flows are deleted during the real deployment.
- [Deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/):
  - A pre-deployment manual action not marked as performed no longer stops the validation by default: set [`failValidationOnPendingManualActions: true`](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#manual-step) to turn it back on.
  - The deployment action commands ([create](https://sfdx-hardis.cloudity.com/hardis/project/action/create/), update, delete, reorder) no longer add a `when` key to the actions already in the file.
- Ticketing:
  - New [Aha! integration](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-aha/): Aha! features are listed in Pull Request comments and notifications, and get a comment and a tag when they are deployed.
  - When `ticketingProvider` is defined in `.sfdx-hardis.yml`, ticket references are only looked for with that ticketing provider.
- New [hardis:project:pipeline:describe](https://sfdx-hardis.cloudity.com/hardis/project/pipeline/describe/): Describe the major branches of a project and the steps between them, so scripts and coding agents stop assuming the pipeline is integration, uat, preprod and main.
- The [coding agents guides](https://sfdx-hardis.cloudity.com/salesforce-devops-agent-skills/#deployment-actions-commands-hardisprojectaction) now cover trying, retrying and closing deployment actions, their status by org, and list every command that accepts `--agent`.
- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/) never reuses an existing branch: when the name is taken, it asks for another one, or adds a number suffix in CI and agent mode.
- [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/) and [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/) no longer ask for the org a second time when you pick one that is not your default org.
- [Org Monitoring](https://sfdx-hardis.cloudity.com/salesforce-monitoring-home/) jobs that ran to their end are now green even when they found issues: a red job means the job could not run.
- Git:
  - Git credentials asked by a command are typed once and kept by the credential helper of git, on every platform. The token is never displayed, and the command says what git answered when it is refused.
  - Upgrade simple-git to v4 to fix security advisories, keeping the git environment variables of CI runners and proxies.
  - Git hooks, aliases and merge drivers run by sfdx-hardis git commands must spell git options in full: an abbreviation such as `--dry` for `--dry-run` is now refused.

## [8.13.0] 2026-10-04

- [Deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/):
  - [Recover a failed action](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#recover-a-failed-action) without redeploying: retry it with [hardis:project:action:run](https://sfdx-hardis.cloudity.com/hardis/project/action/run/), close it with [hardis:project:action:set-status](https://sfdx-hardis.cloudity.com/hardis/project/action/set-status/), or move it to a fix Pull Request.
  - [Try the actions of your Pull Request](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#try-your-actions-in-your-own-org) in your own developer org before the merge, with [hardis:project:action:run](https://sfdx-hardis.cloudity.com/hardis/project/action/run/).
  - New [Run Batch](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#run-an-apex-batch) action, to run an Apex batch once before or after a deployment and optionally wait for its result.
  - A Schedule Batch action can schedule a class of an installed package, a global class of a managed package being written `ns.ClassName`.
  - [Identical actions run once](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#identical-actions-run-once): when several Pull Requests of one deployment carry the same action, it runs once and the others are recorded as done.
  - Two Pull Requests reusing the same action id no longer skip each other's action.
  - The validation of a Pull Request stops while one of its pre-deployment manual actions is not marked as performed in the target org, except on a draft Pull Request or with `failValidationOnPendingManualActions: false`.
  - Deployment jobs stop with the line to add to the CI workflow when git refuses the checkout ("detected dubious ownership"), instead of skipping the deployment actions; the GitHub Actions templates now include it.
- [VS Code DevOps Pipeline](https://sfdx-hardis.cloudity.com/vscode-extension-devops-pipeline/):
  - A **Pull Requests explorer** finds any Pull Request and shows its tickets, deployment actions, test classes, validation and deployment results without leaving VS Code.
  - Deployment Actions tab: a **Total** row adds up the pills of its Pull Requests and filters the actions by status, for the status in the branch and for the next promotion ([#2274](https://github.com/hardisgroupcom/sfdx-hardis/issues/2274)).
  - Deployment Actions tab: **Mark as done** shows its result about twice as fast, and reading the statuses no longer opens a command tab.
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) no longer lists the whole target org when no item of the deployment package matches package-no-overwrite.xml, even when their metadata types match; the split packages of a deployment plan are checked too.
- [hardis:org:select](https://sfdx-hardis.cloudity.com/hardis/org/select/) asks for the alias of an org before the browser opens when its URL is known, and an org you reconnect keeps the alias it has ([#2269](https://github.com/hardisgroupcom/sfdx-hardis/issues/2269)).
- [hardis:doc:plugin:generate](https://sfdx-hardis.cloudity.com/hardis/doc/plugin/generate/) can regenerate the documentation of chosen commands only, keeps a page for removed commands, and no longer writes broken or machine-dependent parameter tables ([#2270](https://github.com/hardisgroupcom/sfdx-hardis/issues/2270)).
- Documentation and command help now link to the [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.github.io/) course at its new address.

## [8.12.1] 2026-10-02

- [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/) (Beta): the upcoming promotion notes of a branch no longer list the User Stories a merged promotion branch already carried to the target branch. In the VS Code extension, the DevOps Pipeline reads the merged promotions of each step from the git provider, so a promoted story stays out of the branch it left after the next branch goes live.

## [8.12.0] 2026-09-26

- [hardis:doc:metadata-deps](https://sfdx-hardis.cloudity.com/hardis/doc/metadata-deps/): Identify which metadata items use a Salesforce component, or what it uses, and export a dependency report.
- New [VS Code user guides](https://sfdx-hardis.cloudity.com/vscode-extension/): one step by step page per workbench of the extension, with numbered screenshots and what you can customize.
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/#metadata-rest-api) deploys with the Metadata REST API by default, which is faster and accepts larger packages than SOAP. Set `useRestDeploy: false` or `SFDX_HARDIS_USE_REST_DEPLOY=false` to deploy with SOAP. Your sf configuration is not modified.
- New [hardis:org:list:metadata](https://sfdx-hardis.cloudity.com/hardis/org/list/metadata/): List the metadata components of a type in an org, for scripts, agents and the VS Code extension.
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) no longer lists the whole target org when no metadata type of the deployment package is in package-no-overwrite.xml, which saves minutes on large orgs.
- [hardis:org:user:unlink-security-key](https://sfdx-hardis.cloudity.com/hardis/org/user/unlink-security-key/): the Slack, Teams and email notification shows the usernames of the users whose MFA methods were unlinked, instead of pseudonyms.

## [8.11.1] 2026-09-26

- [Monitoring backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/) sends an error notification when it fails, and the Grafana Fleet Overview and backup alert rule report failed backups and orgs without a successful backup for 36 hours.
- [Monitoring backup](https://sfdx-hardis.cloudity.com/salesforce-monitoring-metadata-backup/#query-the-monitoring-history-in-grafana): the `AGENTS.md` of a monitoring repository lets coding agents query the logs and metrics sent to Grafana, using the new `grafanaUrl` property.
- [Grafana](https://sfdx-hardis.cloudity.com/salesforce-monitoring-grafana-v2/): a notification with thousands of rows, like a day of Apex errors, is no longer refused by Loki.

## [8.11.0] 2026-09-26

- [Monitoring backup](https://sfdx-hardis.cloudity.com/salesforce-monitoring-metadata-backup/#ask-questions-with-a-coding-agent) writes an `AGENTS.md` file explaining the monitoring repository, so a coding agent can answer questions about the org, also from the deployment repository and the pipeline logs when the new `deploymentRepository` property is set.
- [Monitoring](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/): the `MONITORING_DISABLE` env variable has priority over the `monitoringDisable` property, and spaces around its keys are ignored.
- New [Free training](https://sfdx-hardis.cloudity.com/salesforce-devops-training/) page presenting the hands-on Salesforce DevOps course, linked from the menu, the home page and the guides.
- [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/) (Beta):
  - New `promotionConflictMarkersIgnoredFiles` property to list the files allowed to hold git conflict markers, so a repository whose own content holds them can promote again.
  - [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/) and [hardis:project:promotion:list-candidates](https://sfdx-hardis.cloudity.com/hardis/project/promotion/list-candidates/) now require the git provider connection, so a promotion behaves the same on GitHub, GitLab, Bitbucket and Azure DevOps. From a terminal or an agent, the token can come from a `.env` file at the repository root, and the commands warn when that file is not git-ignored.
  - The Pull Request number of a GitHub squash merge is read from the commit subject, so a story is matched from the git history the same way on every platform. [Backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/) (Beta) benefits from it too.
- [Release notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/): the notes of a first promotion list its metadata changes, and each deployment action shows its status in the org of the branch the notes are for.
- [Backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/) (Beta) works in a fork again: a Pull Request number from the history of the forked repository is no longer read as a Pull Request of the fork.
- [Backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/) (Beta) names a scratch org by its alias in its messages and questions, not by its org id.
- Deployment actions and custom functions are saved in the YAML style Prettier writes, so MegaLinter no longer pushes a fix commit onto the Pull Request.
- The build scripts and the tests use native `fs` instead of `fs-extra`, which was no longer a dependency and only worked because another package installed it.
- Docker images: the `beta` and `latest` images always hold the sfdx-hardis version published by the same run, never the previous one.

## [8.10.0] 2026-09-23

- French translations: a CI/CD pipeline is feminine, so the messages now read "la pipeline" and "la CI/CD".
- [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/) are no longer experimental: the feature is now in Beta, and the docs, the JSON schema and the VS Code labels say so.

## [8.9.2] 2026-09-22

- VS Code: [hardis:project:function:list](https://sfdx-hardis.cloudity.com/hardis/project/function/list/) and [hardis:scratch:pool:view](https://sfdx-hardis.cloudity.com/hardis/scratch/pool/view/) no longer open a command execution tab when a panel reads them in the background to fill itself, which the DevOps Pipeline did on every click and every refresh.

## [8.9.1] 2026-09-22

- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): `newTaskNameRegex` is checked against the User Story name as typed, so a pattern with a space such as `^MYPROJECT-[0-9]+ .*` accepts a name again, instead of rejecting every name because the spaces had already been replaced by `-`.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) and [hardis:doc:plugin:generate](https://sfdx-hardis.cloudity.com/hardis/doc/plugin/generate/): Google Analytics is now declared in `mkdocs.yml` under `extra.analytics`, and a measurement id already set in `docs/javascripts/gtag.js` is moved there on the next run: the page a reader lands on is counted, instead of nothing being counted until they click a link.
- `WebSocketClient.sendCommandLabelMessage()`: a command can name itself in the VS Code command execution panel. The label replaces the command line in the header, which becomes its tooltip.
- GitHub monitoring workflow: the Apex tests and monitoring checks jobs refresh the branch before running, instead of failing the pull on `detected dubious ownership` because `safe.directory` was only set after it.
- Monitoring: the MegaLinter job no longer fails on the Flows Salesforce ships in every org. The Code Analyzer flow engine was the only Salesforce linter still blocking, so `sfdc_default_ReportExport_Protection_Flow` turned the nightly run red on metadata nobody wrote.

## [8.9.0] 2026-09-20

- [Backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/) (Beta): a Developer Edition org used as a development environment is now an allowed target, instead of being refused as production.
- [hardis:misc:servicenow-report](https://sfdx-hardis.cloudity.com/hardis/misc/servicenow-report/): tickets separated by spaces are read as several tickets, and each one is looked up on its own, instead of the whole field being reported as NOT FOUND.
- Deployment actions:
  - [Custom functions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-custom-functions/): package a node, python or bash script as a deployment action type of your project, with its own inputs, outputs and secrets.
  - [hardis:project:action:update](https://sfdx-hardis.cloudity.com/hardis/project/action/update/): move an action between pre-deployment and post-deployment with `--new-when`.
- [Generic ticketing](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-generic-ticketing/):
  - New optional `genericTicketingProviderDetailsUrlBuilder`, so that Pull Request comments, release notes and notifications show the title and status of each ticket, read from one JSON document per ticket.
  - `genericTicketingProviderRegex` and `genericTicketingProviderUrlBuilder` declared in `.sfdx-hardis.yml` now work, and with them declared, a ticket is no longer listed a second time with a placeholder JIRA link, and a release name such as `2026-09` is no longer listed as a JIRA ticket.
  - JIRA references are kept unless the project declares its own ticketing system, instead of disappearing on a pipeline that happens to expose Azure DevOps variables.
- Monitoring:
  - New configuration key `monitoringRepository`: the address of the monitoring repository of a CI/CD project, which the Org Monitoring Workbench of VS Code offers to open.
  - [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): works in a freshly cloned empty repository with no default org, and on GitHub it now writes the monitoring workflow on `main` with the org in it, so that the nightly run starts without copying and editing the file by hand, and the GitHub monitoring job no longer fails on its commit step after the backup.
  - [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): the monitoring workflow reaches `main` again, instead of being refused by the certificate key the command had just rewritten, so the nightly run is scheduled without copying a file by hand.
  - [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): the monitoring workflow on `main` keeps the orgs somebody else added since your last fetch, instead of dropping them from the nightly run.
  - GitHub monitoring workflow: the nightly backup commits the org state again, instead of reporting no change on every run.
- [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/):
  - Connected Apps that allow users to authorize themselves were reported as secured when their OAuth tokens were fetched with the Bulk API: they are now reported as unsecured, so the number of findings can rise after upgrading.
  - A Connected App migrated to an External Client App is no longer reported as unsecured when the External Client App requires admin pre-approval, its OAuth tokens are now checked against the External Client App policy. When that policy can not be read, the Connected App settings are kept, and the apps whose status comes from an External Client App are logged so they can be checked.
  - OAuth tokens issued before a Connected App was reinstalled are now matched to it by name, instead of being reported as unsecured whatever the app settings.
- CI authentication:
  - An `SFDX_AUTH_URL_TECHNICAL_ORG` no longer becomes the default org of the job, so the commands that follow keep running against the org they were meant for.
  - `SFDX_AUTH_URL_<ALIAS>` now sets the org as the default one, like JWT already did: the job authenticated and the next command failed with `NoDefaultEnvError`.
- [hardis:doc:dora-report](https://sfdx-hardis.cloudity.com/hardis/doc/dora-report/):
  - The deployments of the current week are shown in the weekly chart and table again, and weeks are numbered the ISO way, starting on Monday.
  - Without a git provider token, squash-merged Pull Requests of GitHub and Azure DevOps are counted too.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/):
  - Profiles, permission sets, roles, rules and field references are read from the package directories of `sfdx-project.json` only, so another copy of the metadata elsewhere in the repository no longer documents the same item twice or writes an invalid JSON file.
  - Now keeps the comments of an existing `mkdocs.yml`, including inside the sections and lists it adds to, and only rewrites what it changes.
- [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/):
  - The merges of a major branch that exists only locally, or read offline, are found again instead of coming back empty.
  - The notes of a promotion that was just merged list its Pull Requests and tickets again instead of none, and the merge commits offered are read from the git server, so the latest merge is there even when the local branch was not pulled.
- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/):
  - No longer asks whether to update the sandbox, unless the project sets `offerSandboxInit: true`. Metadata reaches a sandbox through a backpromote.
  - The scratch orgs offered to build a User Story in are read fresh, so a scratch org deleted and created again under the same alias is no longer offered in its old version.
  - The scratch orgs your major branches deploy to are no longer offered as orgs to build a User Story in.
  - When it puts uncommitted changes aside to start the new branch clean, it now says so, names the files and says how to get them back.
- [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/):
  - Deleting a standard profile from the repository no longer adds it to `destructiveChanges.xml`, where it failed every deployment with "cannot delete profile".
  - The cleaning keeps the final line break of the XML files it rewrites, so a cleaned file no longer shows a change on its last line.
- List views:
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) and [hardis:org:fix:listviewmine](https://sfdx-hardis.cloudity.com/hardis/org/fix/listviewmine/): list views are set back to Mine again on current Lightning pages, and a failure to do so no longer fails a deployment that succeeded.
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): a project with no list view to restore no longer starts a browser after the deployment, which failed the job with a navigation timeout although the deployment had succeeded.
  - [hardis:project:clean:listviews](https://sfdx-hardis.cloudity.com/hardis/project/clean/listviews/): the log names the list view it converted instead of printing `[object Object]`.
- Orgs:
  - [hardis:org:select](https://sfdx-hardis.cloudity.com/hardis/org/select/): an org you connect is now given an alias, suggested from its instance URL, so it appears under a short name instead of its username.
  - Working on a scratch org no longer prints a "please create an issue" warning: a scratch org has no connection status to report, and its lifecycle status is read instead.
- Configuration:
  - A command that stores a value in a `.sfdx-hardis.yml` file now keeps the comments and the formatting of that file instead of rewriting it.
  - A project that declares a single `availableTargetBranches` is no longer asked which target branch to use, and `--agent` no longer stops on that question.
  - [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/): the branch being configured is no longer offered as one of its own merge targets.
- `sf commands` no longer crashes with `ReferenceError: DS_PROMETHEUS is not defined`: a command description containing `${...}` made oclif evaluate it while reading its own manifest.
- Upgrade **adm-zip** to 0.6.1, which fixes an uncontrolled memory allocation when reading a zip header (CVE-2026-77301) and a symlink path traversal at extraction (CVE-2026-76845).
- Documentation:
  - [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/): the documentation page now explains the feature with diagrams and screenshots of the DevOps Pipeline.
  - [Retrofit](https://sfdx-hardis.cloudity.com/salesforce-devops-retrofit/) has its own documentation page, split from [Hotfixes](https://sfdx-hardis.cloudity.com/salesforce-devops-hotfixes/), and both are illustrated with diagrams.
  - [hardis:org:retrieve:sources:retrofit](https://sfdx-hardis.cloudity.com/hardis/org/retrieve/sources/retrofit/) is deprecated: recover a change made by hand in an org as a User Story instead.

## [8.8.1] 2026-09-14

- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): duplicate commits are no longer shown in the Pull Request selection list when branches merge both ways.

## [8.8.0] 2026-09-13

- [Backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/) (Beta), reworked: bring into your developer sandbox what your teammates merged, from the new VS Code panel or with a coding agent, with its history kept on the Pull Requests. It replaces `hardis:work:refresh`.
- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): updating an existing sandbox no longer deploys the target branch metadata, use [backpromote](https://sfdx-hardis.cloudity.com/salesforce-devops-backpromote/) for that.
- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): on GitLab, stories can be selected by their merge request number even when GitLab cannot be reached, and an undone promotion no longer ends with a misleading error.
- Git and ticketing providers: large projects load faster, with calls slowed down only when the provider asks for it, and a Pull Request comment is never written twice.
- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): a promotion branch deleted after its merge no longer blocks the next promotion of the same day, whose name is now also taken from the merged Pull Requests, the target branch history and the stale remote-tracking refs.
- [Promotion branches](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/#naming): new branches are named `promotion/<source>/<target>/<YYYY-MM-DD>-<HHMM>` (UTC), with `-2`, `-3`... only when that name is already taken, and the `<YYYY-MM-DD>-<counter>` names of earlier promotions are still recognized.

## [8.7.1] 2026-09-09

- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): a merge that only moves other merges (`integration -> uat`, a promotion merged into its target) is now opened up, so each User Story is a candidate of its own instead of the whole sync window being a single selectable row.
- A configuration file left unreadable while a command runs (git conflict markers in `config/.sfdx-hardis.yml`) no longer crashes it: the configuration read earlier during the command is used, with a warning naming the file to fix.
- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): a cherry-pick conflict can now be answered once for the whole promotion, and the coding agent prompt asks for a commit message explaining how each conflict was solved.
- When a Pull Request cannot be created automatically, sfdx-hardis now says what the git provider answered and gives a link to the provider's own creation form, with the branches, the title and the description already filled in.
- A promotion Pull Request stopped because its branch still holds git conflict markers now says so in its validation comment, instead of failing the job with no comment at all.
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): a deployment job running from a promotion branch now stops with an error naming the CI setting to fix, since a promotion branch must only run the validation of its Pull Request.
- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): a User Story a promotion carried and an ordinary sync merge delivered again is now offered on a single candidate row.
- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): a machine without the GitHub CLI no longer stops with `not found: gh` when a Pull Request cannot be created, and gets the manual creation link.
- GitLab: a `CI_PROJECT_ID` left over from another repository in a local `.env` is now detected and replaced by the one of the git remote, instead of making every API call answer about the wrong project.
- Azure DevOps: the Pull Request number of a merge completed without fast-forward is now read, so a User Story a promotion carried can be selected on its own in the next promotion.
- [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/): a promotion description too long for the git provider now drops the embedded conflict prompt instead of failing the Pull Request creation.

## [8.7.0] 2026-09-08

- [Promotion branches (experimental)](https://sfdx-hardis.cloudity.com/salesforce-devops-promotion-branches/): ship a subset of the approved User Stories of a major branch with a `promotion/<source>/<target>/<date>-<counter>` branch created by [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/) that declares the Pull Requests it carries (`enablePromotionBranches`), so their deployment actions, Apex test classes, custom behaviors and release notes follow them.
  - [hardis:project:promotion:list-candidates](https://sfdx-hardis.cloudity.com/hardis/project/promotion/list-candidates/): **new command** listing the User Stories waiting for promotion from a major branch to the next one, without creating anything, so agents and automation can choose what a promotion will carry.
  - Promotion branches: `allowedPromotionSteps` declares the source and target branches a release manager can create a promotion between (ex: only from uat to preprod). It is required to use the feature, and is applied by [hardis:project:promotion:create](https://sfdx-hardis.cloudity.com/hardis/project/promotion/create/) and by the DevOps Pipeline.
- [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/): the Pull Requests that move other Pull Requests (merges between two major branches, and promotion branches) are left out of the notes, so what is listed is the work the release delivers. Use `--include-promotions` to list them too.
- DevOps
  - The Pull Requests a merge brought in are now read from the git graph instead of the commit dates, so a cherry-picked commit is attributed to the merge that really carried it: this is what the promotion and backpromote candidate lists are built from.
  - Several ```yaml blocks in a Pull Request description now add up instead of the last one replacing the first: appending a block to declare one more Apex test class no longer drops the ones above it.

## [8.6.0] 2026-09-04

- [ServiceNow ticketing integration](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-servicenow/):
  - ServiceNow records referenced in your commits, branches and Pull Requests are now shown in Pull Request comments and deployment notifications, with their description and state, like Jira issues already were.
  - A work note naming the org, the branch and the Pull Request is posted on each record deployed in a major org.
- Azure Boards: work items linked to the commits of a Pull Request are collected again, and a failure to read them no longer costs the whole Pull Request comment.

## [8.5.0] 2026-09-03

- Fixed the [deployment assistant error pages](https://sfdx-hardis.cloudity.com/salesforce-deployment-agent-error-list/) whose error message contains a quote or a regular expression: their page metadata was invalid, so they were missing from the site and their links were dead.
- [hardis:ticket:get](https://sfdx-hardis.cloudity.com/hardis/ticket/get/):
  - **New command** that reads a **single ticket in full** from JIRA, Azure Boards or ServiceNow and returns it as structured JSON, or as a markdown extract with `--output-file`. Where the Pull Request flows collect a one-line summary of every referenced ticket, this one gives you the whole requirement: description, acceptance criteria, all comments, subtasks, linked items and attachments, without opening the ticketing system.
  - The ticketing system is **deduced from the identifier**: `ACME-4567` is JIRA, `1234` / `AB-4567` is Azure Boards, `INC0012345` is ServiceNow. `--provider` forces one when you need to.
  - **Attachments are downloaded** next to the extract, so screenshots and wireframes can be looked at and PDF or Office documents opened. Text attachments come back inline in the JSON.
  - The extract highlights the lines of the ticket that mention an operation deployable metadata will not carry (permission set assignment, org setting, scheduled job, data load), so they can be registered as [deployment actions](https://sfdx-hardis.cloudity.com/hardis/project/action/create/) rather than discovered at promotion time.
  - Reuses the ticketing variables you already configure (`JIRA_HOST` / `JIRA_TOKEN`..., `SERVICENOW_URL`...), from CI/CD variables or a local `.env`, and works outside of a Salesforce project.
  - **Azure Boards needs a token and nothing else.** The organization and the project are read from the git remote of the repository you are standing in, so `SYSTEM_COLLECTIONURI` and `SYSTEM_TEAMPROJECT` are only needed to override that. `AZURE_DEVOPS_EXT_PAT` - the variable the Azure CLI uses, so one you probably already have - is accepted alongside `CI_SFDX_HARDIS_AZURE_TOKEN` and `SYSTEM_ACCESSTOKEN`.
  - **New ServiceNow ticketing connector**, using the same `SERVICENOW_URL` / `SERVICENOW_USERNAME` / `SERVICENOW_PASSWORD` variables as `hardis:misc:servicenow-report`. It is only used by this command: the content of your Pull Request comments and release notes is unchanged. When `sys_journal_field` is ACL-restricted (ServiceNow answers a denied read with an empty result rather than an error, so a ticket full of comments would otherwise look like a ticket with none), the comments are read from the record's own `comments` / `work_notes` / `close_notes` fields instead, and the log says so.
- [hardis:doc:mkdocs-to-confluence](https://sfdx-hardis.cloudity.com/hardis/doc/mkdocs-to-confluence/):
  - Pages that Confluence used to refuse now publish. Confluence reads the storage format as strict XHTML and rejects a whole page on the first malformed tag, which cost you the **home page** (its section cards are laid out with `<div>` containers Confluence knows nothing about), any **object page** whose validation rule formula holds a `||`, and the pages carrying **generic Apex code** such as `Map<Id,List<Opportunity>>`.
  - **Collapsible sections** (`<details>` / `<summary>`, used by the manifest pages) now become the Confluence **expand** macro, instead of being printed to the reader as raw markup. A section left unclosed no longer costs the page.
  - Fixed **`&nbsp;`** and the other named entities being sent as they are, which Confluence answers with "the entity was referenced, but not declared". They are now written as the character they stand for.
  - The **banner** at the bottom of every page is an image inside a link, and its markup used to be printed as text on every single page. It is now an image.
  - Fixed emphasis running from one **table cell** into the next: the `*` of a formula multiplication was read as italic, and a row holding an unpaired `**` turned the rest of the table bold.
  - The colors a **Flow diagram** table uses are kept, and the CSS classes the website styles itself with no longer reach the reader as `{ .some-class }`.

## [8.4.2] 2026-09-02

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/):
  - The **home page** is now a grid of cards, one per section, saying in plain language what the section holds and how many pages are behind it. Only the sections your project actually has are listed, instead of links to pages that were never generated.
  - `DO_NOT_OVERWRITE_INDEX_MD=true` no longer freezes your home page on the version that first generated it: as long as `docs/index.md` is still exactly what a previous run wrote, it is refreshed with the latest home page. The first edit you make to it keeps the page yours for good.
  - A section that documents nothing, and a section whose metadata is gone since the last run, no longer leave behind an index page listing nothing, absent from the menu but still built into the site.
  - An **object page** now lists the assignment rules, auto-response rules, escalation rules, approval processes, workflow rules and Lightning Web Components that touch it: building those tables raised an error the documentation swallowed, which silently dropped the sections from every object page.
  - Fixed the **validation rules table** of an object breaking apart when a rule description or a formula spans several lines, and formulas no longer lose the `||` of their OR conditions.
  - **Wide tables** now fit the page instead of hiding their last column behind a horizontal scrollbar, and a table longer than **15 rows** gets a **filter box**, so a 500 field object can be searched instead of scrolled.
  - Every page now carries its **own title**, so section pages are no longer all called "Index" in the browser tab and in search results.
  - Documentation pages ship about **30 times less navigation markup**, which is what made a large project's site slow to open.
  - Fixed the site title, the repository link and the whole **footer** being written in near-black on the navy bar, and added **breadcrumbs** and a **back to top** button.
  - Fields without a description no longer display the text **"undefined"**, and user licenses are no longer mangled into "B2 B M A Integration User".
  - **Process Builders** now have their own section title instead of appearing as a second "Flows" list, and every index table is **sorted by name**.
  - An object whose page **fails to generate** is now reported, instead of leaving the page short of a few sections with nothing said about it.
  - The **manifest pages** now carry a title too, instead of being called "Package.Xml" and "Destructivechanges.Xml" after their file name.
  - The links inside a **mermaid diagram** are now relative, so they still work on a site that is not served from the root of a domain, such as a Salesforce static resource or a GitHub Pages project site.
  - `docs/javascripts/gtag.js` is refreshed while it still holds the placeholder measurement id, so an existing documentation stops calling googletagmanager on every page load. A **real id you configured is never touched**.
  - Documentation styling and behavior moved to **`docs/stylesheets/sfdx-hardis-doc.css`** and **`docs/javascripts/sfdx-hardis-doc.js`**, rewritten on every run, so an existing documentation receives the fixes. Your own customizations stay in `extra.css` and `tables.js`.

## [8.4.1] 2026-09-02

- Fixed the documentation site failing to build with Zensical on projects whose menus were generated by an earlier version: sub-menus were written as a single block, and Zensical stops on it with "Unknown nav item value type". Your `mkdocs.yml` is repaired the next time you run a doc command, and any menu you added by hand is kept as it is.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Apex classes carrying a `@group` tag now get their documentation page, instead of being left out with dead links pointing at them.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Generated pages no longer link to pages that do not exist, so the site builds without "page does not exist" warnings.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Documentation menus are now sorted alphabetically, so entries like Lightning Web Components and packages no longer come out in file system order.
- New [Deployment assistant](https://sfdx-hardis.cloudity.com/salesforce-deployment-agent-error-list/) tip for "Must specify a non-empty label for the CustomObject", telling how to fix a custom object committed without its attributes.
- Deployment notifications, Pull Request comments, job logs and [Grafana dashboards](https://sfdx-hardis.cloudity.com/salesforce-monitoring-grafana-v2/) now tell how many items a deployment created, updated, deleted or left unchanged, so a full deployment no longer reports only the size of package.xml.
- Fixed a failed authentication being reported as a command success: errors raised by the auth hook were swallowed, so [hardis:org:select](https://sfdx-hardis.cloudity.com/hardis/org/select/) could display "Org () connected" after a web login that never completed.
- The list of authenticated orgs is now announced with a log line, so the VS Code UI no longer looks stuck while it is built.
- Fixed the org integration tests leaving their Apex class in the scratch org they reuse between runs, which dragged its org-wide coverage under 75% and made every deployment scenario fail on the coverage gate.

## [8.4.0] 2026-08-31

- New expert mode: set [SFDX_HARDIS_EXPERT_MODE](https://sfdx-hardis.cloudity.com/all-env-variables/) to `true` and [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/) skips its confirmation questions and opens the Merge Request page at the end.
- Documentation sites now build with [Zensical](https://zensical.org/) instead of mkdocs-material. It is installed for you, and your existing `mkdocs.yml` keeps working.
- Documentation sites get a refreshed Cloudity look: blue header, updated brand colors, and the same font as cloudity.com, shipped with the site instead of fetched from Google Fonts.
- You can now comment on any page of the [sfdx-hardis documentation](https://sfdx-hardis.cloudity.com/) with your GitHub account.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Document Visualforce pages, Visualforce components and Aura components, with their "Uses" and "Where Used" tables.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): A failing CustomObject source convert no longer aborts the whole run: object names fall back to the project source folders and the other sections are still generated.
- Fixed URLs opened in the browser from Windows getting a `^` inserted before every `&`, which broke the pre-filled Merge Request creation pages.
- Fixed `EBUSY: resource busy or locked` failing [hardis:org:refresh:before-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/before-refresh/) on Windows while deleting its temporary folder.

## [8.3.0] 2026-08-26

- The org authentication check that ran before every command is now disabled outside of CI (as if `--skipauth` was always sent), saving time on each command and removing the repeated "You are already connected as..." lines. CI/CD and monitoring pipelines keep the check, so the org they target is still set as default org for the sf commands started next. Set [SFDX_HARDIS_AUTH_CHECK](https://sfdx-hardis.cloudity.com/all-env-variables/)=`true` to also run it locally. The DevHub authentication check of scratch org commands is kept. When the check is skipped, the project configuration is no longer loaded either, saving about 1 more second per command.
- Fixed Azure Pipelines check and deployment jobs failing on the publish artifact step when there is nothing to deploy (missing hardis-report folder).
- Fix GitLab validation jobs scanning thousands of historical Merge Requests during the Deployment Actions phase, making pipelines exceed their timeout
- New [disableDeploymentActions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#disable-deployment-actions) config property (or SFDX_HARDIS_DISABLE_DEPLOYMENT_ACTIONS env var) to fully disable the deployment actions feature.
- The major orgs list (config/branches files) is now read once per command instead of being re-globbed and re-parsed at every call.
- [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/) now states whether frequency gating is active or forced, and lists skipped commands with their frequency in the run summary.
- [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/) now cleans Flow positions only on the Flows of the git delta, instead of scanning all Flows of the repository.
- [hardis:project:clean:references](https://sfdx-hardis.cloudity.com/hardis/project/clean/references/) now runs its cleanings without starting a new Salesforce CLI process for each one, saving several seconds per cleaning.
- Salesforce CLI commands started by sfdx-hardis skip telemetry, log file, version and autoupdate checks, and `sf org display` / `sf config get` / `sf config set` run in-process: several seconds saved per call. Set [SFDX_HARDIS_ENHANCE_PERFORMANCE](https://sfdx-hardis.cloudity.com/all-env-variables/) to `false` to disable.
- When run from VS Code, a command now loads its implementation while waiting for the extension's go-ahead instead of after it: with extension versions that answer late (or never), the first prompt shows up to 3 seconds earlier. The matching extension fix removes the remaining 10-second wait.
- The VS Code Command Runner panel switches from "Starting" to "Running" several seconds earlier: commands like [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/) and [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/) announced themselves to the extension only after loading their whole implementation (measured: 5.1 s and 3.8 s from launch, now 0.7 s for both).

## [8.2.0] 2026-08-25

- Personal data is now anonymized in all reports, notifications, and monitoring output when running in CI - see [Security & Privacy](https://sfdx-hardis.cloudity.com/salesforce-security-privacy/#data-anonymization) for details.
- URLs are now clickable in every generated XLSX file.
- All configured JIRA credentials are now tried until one works, instead of only the first one.
- A progress bar replaces per-ticket log lines while collecting JIRA and Azure Boards ticket information.
- JIRA authentication failures are now reported in the release notes and Pull Request comments instead of passing unnoticed.

## [8.1.0] 2026-08-23

### Core

- **Queries report their number of records to VS Code**: SOQL, Tooling API, Bulk API and Data Cloud queries now tell the VS Code extension when they start, when they complete (with the number of records retrieved) and when they fail, so the Command Runner can show a record count chip next to each query. A failed query now also logs a `Query failed` line with the error message.
- **A skipped action no longer erases the record that it was performed**: when a manual action ticked as done was later skipped by its execution context or branch filter on another job, the skip overwrote the success entry in the Deployment Actions state, and the next job's checkbox sync recorded the tick again - re-dating the entry and rewriting the Pull Request comment on every deployment. A skip now leaves an existing success entry for the same action and org branch untouched.
- **A ticked manual action of a Pull Request outside the deployment scope is no longer recorded again on every run**: the validation comment of a promotion lists the manual actions of every Pull Request it carries, and a tick placed there belongs to a Pull Request whose state was not loaded with the scope. The tick was recorded again with the date and job of every later run scanning that comment, and that Pull Request's Deployment Actions comment rewritten each time, losing the original completion date. The source Pull Request's state is now loaded on demand before the check.
- **Action Details of the Deployment Actions comment rendered as tables**: each action now shows its properties (ID, type, context, run-once, allow-failure, target branches, type-specific parameters) in a two-column table and its results in an org-by-org table (status, date, job link), with the outputs below. Manual instructions stay a readable block under the properties table. The former one-line run of bold key/value pairs and italic per-org lines was hard to scan.
- **Deployment action allowed to fail reported as a warning**: an action with `allowFailure: true` that fails now shows `warning` (⚠️) in the Pull Request comments instead of `failed`, and no longer turns the Deployment Actions comment banner red, since the deployment went on. The action still runs again on the next deployment.
- **Validation job of a feature Pull Request scoped to that Pull Request**: the check deployment collected the deployment actions, manual actions and Apex test classes of every Pull Request ever merged upstream (341 on one project), because the promotion window has no meaning for a branch that was never merged into its target. The validation job now applies the same rule as the deployment job: a feature branch carries only its own Pull Request, a major or retrofit branch carries the whole promotion window. The check comment no longer lists manual actions belonging to other Pull Requests.
- **Release notes: Pull Requests and Commits columns in the Metadata Changes XLSX tab**: each metadata item of [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/) now lists the Pull Requests (number, title, author) and the commits (title, author, date) that touched it, one per line.
- **Progress bars instead of log spam in VS Code**: loading the deployment actions state of many Pull Requests and cross-referencing release notes metadata with commits now show a progress bar, and the per-PR git commands are no longer logged. The Markdown report button of the release notes is labeled "(MD)" to match the PDF and XLSX ones.
- **Release notes of an intermediate major branch titled Promotion Notes**: merging into a major branch that still has a merge target (for example integration to uat) is a promotion, and only merging into the last branch of the pipeline (for example main) is a release. The document generated by [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/) for an intermediate branch is now titled `Promotion Notes` instead of `Release Notes`, and the mode and merge commit prompts now say `release or promotion`.
- Fixed the `Fetching batch X/{{MAX}}` log line of paginated SOQL queries showing a raw placeholder instead of the maximum number of batches.
- Fixed the VS Code UI looking stuck after an org selection prompt: the org connection check now logs its action before running `sf org display`.

### Dependencies

- **Smaller supply-chain attack surface**: 14 more npm dependencies removed (`@actions/github`, `jsdoc-to-markdown`, `inquirer`, `fs-extra`, `ora`, `open`, `sort-array`, `farmhash`, `cross-spawn`, `which`, `debug`, `dotenv`, `form-data`, unused `langchain`), replaced by Node.js built-ins and small internal helpers; `yarn test` now fails when a dependency is unused or the lock file grows past a ceiling. Node.js 22 or more is required (like the Salesforce CLI).

### Documentation

- The [Installation page](https://sfdx-hardis.cloudity.com/installation/) is **rewritten for first-time users**: a table to pick between **VS Code**, the **CLI plugin** and the **Docker images**, then the VS Code setup **step by step**, with the IDE compatibility table and the troubleshooting tips moved to the end.
- [Deployment Actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/#choose-the-target-orgs): the **Target orgs** section now shows two screenshots of the editor, one action restricted to `uat` and `main` to enable an integration, and one running everywhere except `main` to upsert the sample records used to test the agents.

## [8.0.0] 2026-08-21

### Summary

- **Deployment Actions are now generally available**, and are the major enhancement of this version: define the data loads, Apex scripts, commands, Experience Cloud publications, scheduled batches and manual steps that must run with your Pull Request, restrict them to the **major branches** of your choice, and follow their execution org by org from the Pull Request itself.
- **Pull Request comments are redesigned**: colored **banners**, **navigation** between the three comments, a **status matrix** for deployment actions, and **manual actions you tick as done**.
- **Deleting a Flow is now supported in destructive changes**: it is deactivated then deleted through the **Tooling API**, version by version.
- **CI/CD pipelines run in the sfdx-hardis Docker image** on **GitHub**, **Azure** and **Bitbucket** like they already did on **GitLab**, so jobs start faster and are no longer broken by a bad release of a dependency.
- **Lighter and safer install**: the npm dependency tree is **~20% smaller** (axios, xml2js, openai, cloudflare, md-to-pdf and others removed), so there is **less third-party code to trust**, a **smaller supply-chain attack surface**, and a **faster install** of the plugin and of the CI/CD Docker images.
- **Usage and cost monitoring**: three new commands and a **Grafana dashboard** for **entitlement consumption**, **Salesforce utilization alerts** and **Agentforce credits**, with the amounts converted **in your own currency**.
- **Sandbox refresh covers what it could not before**: **Connected Apps** to convert into **External Client Apps**, **Scheduled Apex** rescheduled with its original owners, and restores that can be **resumed after a failure**.
- **Documentation reorganized for v8**, with every **VS Code extension** screenshot and animation refreshed.

### Deployment & CI/CD

- **Deployment Actions** leave beta and become **generally available**:
  - [hardis:project:action:create](https://sfdx-hardis.cloudity.com/hardis/project/action/create/): Restrict an action to **some major branches**, or to all of them except a few, and target developer sandboxes with **`dev-sandboxes`**.
  - Actions now also run on merges into the **production branch**, and are **replayed downstream** when a **retrofit branch** brings a hotfix to another major branch.
  - Merging a **feature branch** now processes **only the Pull Request just merged**, while merges between major branches keep replaying the whole batch of upstream Pull Requests.
  - Fix actions **never running on GitHub push-triggered deployment jobs**.
  - A **failed action displays why it failed**, in the job log and in the Pull Request comment. Actions whose command ends with `--json` used to fail with no output at all.
  - **Manual actions** are reported as **waiting for manual execution** and keep their markdown formatting, and distinct actions sharing the same label are flagged instead of looking like a duplicated row.
- **Pull Request comments** are much easier to read:
  - A colored **banner** at the top of each comment says which of the three comments you are reading (**Validation**, **Deployment**, **Deployment Actions**) and how it went.
  - A **navigation line** links the three comments together, and the same navigation is added at the top of the **Pull Request description**.
  - The **Deployment Actions comment** shows a **status matrix** (one row per action, one column per org branch), a **pending manual actions checklist**, a legend and a last-updated date.
  - **Manual actions can be marked as done by ticking their checkbox** in any comment: the next job records them for the org branch and ticks the same checkbox everywhere else.
  - Comments only mention what they actually contain, say **which Pull Requests** the deployment actions and Apex test classes come from, and explain **when Quick Deploy applies**, so "Apex tests: none run" on a merge job is no longer a surprise.
  - The **commits summary** is collapsed by default, hides technical merge commits and truncates very long commit bodies. The **Tickets** section warns when ticket details could not be retrieved from **JIRA**.
  - Fix the **deployment comment** displaying no banner and no result title when the deployment used **Quick Deploy**: a successful Quick Deploy recorded no deployment status, so the comment stayed in its "waiting for a result" state.
  - A deployment that succeeds now displays **success alone**: when a job is run again after a failure, for example once a manual action has been performed, the failure title and the failure banner of the previous attempt are replaced instead of being kept.
  - Set `SFDX_HARDIS_PR_COMMENT_BANNERS=false`, `SFDX_HARDIS_PR_COMMENT_NAV=false` or `SFDX_HARDIS_PR_DESCRIPTION_NAV=false` to opt out of banners and navigation.
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/):
  - **Delete the Flows listed in destructive changes**: they are removed from the manifest sent to the org and deleted through the **Tooling API** (deactivate, then delete every version), because a Flow deletion can neither be validated by a `--check` deployment nor survive a **Quick Deploy**. A `--check` reports the **deletion plan** in the Pull Request comment, and fails if **Flow Interviews** block a deletion.
  - New **`FLOW_DELETE_INTERVIEWS`** Pull Request keyword and **`flowDeleteInterviews`** property, to authorize deleting the Flow Interviews that block a Flow deletion.<br/>**Caution: deleting Flow Interviews is irreversible and destroys in-flight process state.**
  - **Warn before deploying when the package lists the same Report or Dashboard API name under several folders**: their API name is unique in the whole org, so the org keeps a single component and moves it at every deployment.
  - CI logs display a **readable deployment summary** instead of the complete deployment JSON, which is published as a **CI job artifact**.
- [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/):
  - New **Update the Deployment Actions of your Pull Request** button at the end of the command, opening the **DevOps Pipeline** on the deployment actions of your branch. Requires **VS Code extension sfdx-hardis v7.19.0 or later**.
  - When a Pull Request is already open between your branch and its target branch, propose to **Update Pull Request** and link to it, instead of proposing to create a new one.
- [hardis:org:purge:flow](https://sfdx-hardis.cloudity.com/hardis/org/purge/flow/): Flow version deletion is **much faster**, with far fewer API calls.
- **`package-no-overwrite.xml`**: Fix **Reports and Dashboards being overwritten** when the target org holds them in another folder than the sources, as their API name is unique in the whole org.
- **Azure DevOps**: Fix the links to Pull Requests, which opened the **raw JSON of the REST API response** instead of the Pull Request page.
- **Deployment logs explain what each filtering step means**: what changed between the compared commits, what is **protected because it already exists in the target org**, and how many items of each type are skipped versus deployed. The **really final package.xml** is now displayed after the package-no-overwrite filtering.
- A **destructive changes manifest configured but missing on disk** now logs a warning, instead of being skipped silently.
- The two CI/CD jobs are now consistently called the **validation job** and the **deployment job**, in job logs, Pull Request comments and documentation. **Existing configurations keep working** without any update.
- The default **GitHub Actions**, **Azure Pipelines** and **Bitbucket Pipelines** workflows (CI/CD and Org Monitoring) now run in the **sfdx-hardis Docker image**, like **GitLab** always did: jobs no longer install Node.js, the Salesforce CLI and its plugins at every run, so they **start faster** and can no longer be broken by a bad release of a dependency. **Existing pipelines keep working**, as the templates only apply when initializing a new project or monitoring repository.
- To let the pipeline **auto-fix deployment errors with coding agents**, switch to the `ghcr.io/hardisgroupcom/sfdx-hardis-ubuntu-with-agents:latest` image instead of uncommenting npm install lines.
- Docker images are published to **GitHub Container Registry** (`ghcr.io/hardisgroupcom/sfdx-hardis`, the recommended default, whose publication does not rely on any long-lived token) and mirrored on **Docker Hub**.
- New [CI/CD Setup Checklist](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-checklist/) page, to verify that a CI/CD setup is complete: what to do before the initialization merge request, what to check after it, and the integrations grouped by platform.
- New [documentation page](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-publish-artifacts/) explaining how to add the **hardis-report artifacts upload step** to existing GitHub, GitLab, Azure, Bitbucket or Jenkins pipelines.

### Org Monitoring & Grafana

- New [hardis:org:diagnose:usage-entitlements](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/usage-entitlements/): Monitor **usage-based entitlements** like **Einstein Requests**, **Flex Credits**, **Data 360 credits** and **API calls**, and **warn when consumption is on track to exceed the allowance** before the end of the billing period.
- New [hardis:org:diagnose:consumption-alerts](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/consumption-alerts/): Report the **consumption and license utilization alerts** Salesforce raises on the org.
- New [hardis:org:diagnose:ai-usage](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/ai-usage/): Break down **Agentforce and Data 360 credit consumption by agent and action** (requires Data 360).
- Declare your contracted rates in **`usageCost`**, and monitoring reports entitlement overage and Agentforce credits **in your own currency**, next to the percentages.
- New **"08 - Usage & Cost"** Grafana dashboard, and a new **"MFA readiness"** section on the **"05 - Security Posture"** dashboard listing the privileged users who are **not passkey-ready** yet.
- [hardis:org:diagnose:mfa](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/mfa/):
  - Fix **privileged users and MFA-bypass users being missed when their permissions come from a Permission Set Group**, which made them face the Salesforce passkey requirement without ever appearing in the report.
  - Report an error when **neither built-in authenticators nor security keys are enabled** in the org, because no user can then register the phishing-resistant method Salesforce requires.
- [hardis:org:diagnose:audittrail](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/audittrail/): New **monitoringAllowedUsersActions** property to allow **expected actions for specific users**, like an integration user whose portal provisioning automatically creates account roles. Any other action from the same user is still flagged as suspect.
- [hardis:org:user:unlink-security-key](https://sfdx-hardis.cloudity.com/hardis/org/user/unlink-security-key/): Notifications and reports show **who triggered the run**.

### Documentation

- The [Salesforce CI/CD documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-home/) is **reorganized for v8**: the overview page presents the **contribution workflow from User Story to production**, and the **Contributor**, **Release Manager** and **Setup** guides get their own overview pages and numbered steps.
- Every **VS Code extension screenshot and animation** is refreshed with the new design of the extension, with sample data modeled on real projects. The animations are **10 to 100 times lighter** than before, so the pages displaying them load much faster.
- The [deployment actions guide](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/) is **rewritten for end users**, with one illustrated section per action type and the YAML reference moved into collapsible technical sections.
- [VS Code extension](https://sfdx-hardis.cloudity.com/vscode-extension/): Document the **DevOps Pipeline** view, the **Org Monitoring Workbench** and the **command execution panel**.
- Redraw the **CI/CD schemas** of the Release and Delta-deployment pages, and update the [events list](https://sfdx-hardis.cloudity.com/events/) with the latest talks and photos.

### Sandbox Refresh

- [hardis:org:refresh:before-refresh](https://sfdx-hardis.cloudity.com/salesforce-sandbox-refresh/):
  - List the **Connected Apps not yet converted to External Client Apps**, and pause so they can be converted before the refresh.
  - Generate **one Apex script per user to reschedule Scheduled Apex jobs with their original owners**, to run with "Login As" + Execute Anonymous.
  - Keep selections and action reports **separate for each sandbox**, so preparing several refreshes no longer overwrites each other's choices.
  - No longer fail on **Connected Apps that cannot be retrieved**, like external OAuth apps (OwnBackup and other tools connected via "Log in with Salesforce"): their **re-authentication needs** are captured and displayed later as a **manual actions checklist**.
- [hardis:org:refresh:after-refresh](https://sfdx-hardis.cloudity.com/salesforce-sandbox-refresh/):
  - **Detect the restore steps already performed by a previous run**, and ask for confirmation before doing them again.
  - When a metadata restore fails, **list the components rejected by the org with their error**, so they can be removed from package-metadata-to-restore.xml before running the command again.

### Core

- **Commands start faster in VS Code**: they connect to the extension about **5 seconds earlier**, so the command panel opens right after the click, and the **upgrade check no longer delays startup**.
- **VS Code UI**: log lines, tables and command outputs displayed **right after a prompt are no longer hidden**, and tables that can hold more than 20 rows **always come with a CSV/XLSX report**.
- [hardis:org:data:import](https://sfdx-hardis.cloudity.com/hardis/org/data/import/), [hardis:org:data:export](https://sfdx-hardis.cloudity.com/hardis/org/data/export/) and [hardis:org:data:delete](https://sfdx-hardis.cloudity.com/hardis/org/data/delete/):
  - **Follow the real progress of SFDMU jobs** (phase, object, records processed and failed, Bulk job id) instead of a progress bar stuck at "almost done" for the whole data load.
  - **Display what the SFDMU workspace will do, object by object, and ask for confirmation** before touching any data.
- [hardis:project:clean:profiles-extract](https://sfdx-hardis.cloudity.com/hardis/project/clean/profiles-extract/):
  - **Much faster extraction**, with a progress bar in VS Code.
  - The **SObject selection is remembered between runs** and proposed as the default selection on the next one.
  - Items are **sorted alphabetically** in every sheet of the XLSX report, and profile field access is **limited to profiles of active users**.
- Fix the **project name prompt**, whose answer was not awaited: `projectName` and `devHubAlias` were written to `.sfdx-hardis.yml` as `[object Promise]` the first time a command asked for them.

### Technical

- **Behavior changes to check before upgrading:**
  - **Post-deployment actions are no longer run when the metadata deployment failed.** They are reported as `not run` in the Pull Request comment, and the job fails on the deployment error. The **`skipIfError` property is removed**, and ignored if still present in your configuration.
  - **`packageXmlToDeploy`, `packageXmlToDelete` and `packageXmlToDeletePreDeploy` are no longer ignored.** A bug made the default `manifest/` and `config/` paths always win, so a project pointing to a custom destructive manifest could delete nothing at all and still exit with success. These properties (and the `--packagexml` flag) are now honored, which **can deploy and delete a different set of metadata than in your previous runs**.
  - **A Flow listed in destructive changes is no longer deleted inside the deployment transaction.** Its deactivation and its deletion are committed on their own, so a deployment that fails leaves the Flow deactivated or deleted instead of rolling it back. Every step is **re-runnable**, so retrying the pipeline converges.
  - **`--check` no longer validates Flow destructive members against the org.** A Flow missing from the target org, a typo included, is reported as **`FLOW_DELETE_NOOP`** and passes, because the same destructive changes are replayed along the promotion chain.
  - **Connected Apps can no longer be restored after a sandbox refresh.** Convert them to **External Client Apps** before refreshing: `before-refresh` now lists the ones left to convert and pauses.
- Reduce the npm dependency tree by **~20%** (14 packages removed, among which axios, xml2js, openai, cloudflare and md-to-pdf), with no functional change: fewer transitive packages to trust and to audit, so a **smaller supply-chain attack surface**, and **fewer packages to download**, so a faster install of the plugin and of the Docker images.
- Upgrade **puppeteer-core** to 25.6.0, which drops the unmaintained and vulnerable `extract-zip` transitive dependency (GHSA-jmr9-qjv8-65gv, CVE-2026-56876), and **MegaLinter** to v10.
- **`.sfdx-hardis.yml` schema fixes**, so validation and autocompletion match what the commands accept: `commandsPostDeploy` accepts the **`schedule-batch`** action type, whose `className`, `cronExpression` and `jobName` parameters are now declared.
- New **`flowDeleteMaxAttempts`** and **`flowDeleteRetryDelayMs`** properties (and their env variables) to tune how many times a Flow version deletion is retried when a Flow Interview still blocks it, and how long to wait between attempts.
- New **`SFDX_HARDIS_DEPLOY_CHECK_ID`** env variable to force the **Quick Deploy job id** instead of reading it from Pull Request comments.
- The ubuntu Docker images now include **`sudo`**, so custom steps added to Azure Pipelines container jobs (which run as a non-root user) can elevate privileges when they need to.
- **Job logs are lighter**: the resolved Pull Request scope on a single line, a **major orgs table** instead of a raw JSON dump of every branch configuration, provider fetch internals kept out of the UI log, and repeated JIRA errors aggregated into a single warning.
- **Plugin API**: `bulkDeleteTooling` now always returns `{ results: [{ Id, success, errors }] }`, and the CSV/XLSX reports of the Bulk API helpers are written **in the reports directory** like every other report.
- Fix a misleading **"Image file not found"** warning displayed for remote image URLs used in Pull Request comments.

## [7.23.0] 2026-07-26

### Org Monitoring & Grafana

- New [Grafana dashboard set v2 Org Monitoring by sfdx-hardis](https://sfdx-hardis.cloudity.com/salesforce-monitoring-grafana-v2/) with fleet overview, trends, limit forecasts, org health score, and paused alerts.
- New [hardis:org:configure:grafana-dashboards](https://sfdx-hardis.cloudity.com/hardis/org/configure/grafana-dashboards/): Install the Org Monitoring Grafana dashboards and alert pack on any Grafana instance through its HTTP API.
- [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/): Always sends a summary notification (daily heartbeat, sent to observability backends only unless an AI executive summary is generated) and computes a weekly org health score.
- [hardis:org:monitor:errors](https://sfdx-hardis.cloudity.com/hardis/org/monitor/errors/): Now reports impacted user counts and a top failing Apex operations breakdown.
- [hardis:doc:dora-report](https://sfdx-hardis.cloudity.com/hardis/doc/dora-report/): DORA metrics are now sent with stable locale-independent names, so they reach Grafana whatever the configured language (series previously sent under translated names keep their history under the old name).

### Notifications

- Successful deployment notifications now list the pre and post-deployment actions that ran, grouped by phase, alongside an entry for the metadata deployment with its deployed and deleted counts.
- Notifications to API channels in CI now anonymize user-identifying fields by default (set NOTIF_API_ANONYMIZE=false to disable).
- API notifications can now be written to a local JSON file only, without an API endpoint (NOTIF_API_LOGS_JSON_FILE without NOTIF_API_URL).
- Fix: a misconfigured notification channel (like email without NOTIF_EMAIL_ADDRESS) no longer fails monitoring commands nor blocks the other channels from receiving notifications (failures are counted in a ChannelsFailed metric on the monitoring summary).
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Send real deployment metrics (components, Apex tests, code coverage, duration, quick deploy and delta flags) in DEPLOYMENT notifications, instead of always zero.
- Slack, Teams and Google Chat notifications are now trimmed when too long for the platform to accept, instead of being silently dropped.
- Deployment notification messages now stay in English by default: set `notifTranslateDeploymentMessages` to follow the configured locale.
- `MANUAL ACTION:` commit markers are now flagged as legacy in notifications, pointing to [deployment actions](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/) instead.

### CI/CD

- MegaLinter no longer overwrites your local `code-analyzer.yml` and `pmd-ruleset.xml`: they are downloaded only when missing, so your custom rules are kept.
- Default CI/CD and monitoring pipelines now pull the MegaLinter image from GitHub Container Registry (`ghcr.io`), avoiding Docker Hub pull rate limits.

## [7.22.1] 2026-07-22

- [hardis:org:diagnose:legacyapi](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/legacyapi/): Flag SOAP/REST/Bulk API versions 31.0-40.0, deprecated in Summer 27 and retired in Summer 28.
- Successful deployment notifications are now sent to messaging channels (Slack, Teams, Google Chat) by default, instead of being filtered out by the severity threshold.

## [7.22.0] 2026-07-19

- New [hardis:org:test:agents](https://sfdx-hardis.cloudity.com/hardis/org/test/agents/): Run Agentforce agent tests in your org and report test results through your monitoring channels.
- New [hardis:org:diagnose:unsecure-permissions](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-permissions/): Audit dangerous permissions (Modify All Data, Author Apex, Manage Users, View All Data) granted through Profiles, Permission Sets, and Permission Set Groups, and report which active users hold them.
- Add `metadataRetrieverPresets` and `metadataRetrieverPresetsOverrideDefaults` to the config schema so the VS Code Metadata Retriever presets are validated and autocompleted in `.sfdx-hardis.yml`.
- Generated Excel reports now word-wrap long text columns at a capped width instead of stretching them, making reports easier to read.

## [7.21.0] 2026-07-17

- All generated commits now follow Conventional Commits format so they pass commitlint.
- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/): Fix incorrect option name passed to git operations so configured commit messages are applied.
- [hardis:org:diagnose:mfa](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/mfa/):
  - Fix crash when the MFA-bypass field is unavailable in the target org edition.
  - Update MFA enforcement dates to Salesforce's revised schedule (sandboxes since July 10 2026, production starting July 20 2026).
- Fix deployment command actions that refresh their session mid-run (like `sf agent publish`) crashing in CI because the JWT certificate file was deleted too early.
- New `remove-packagexml-items` pre-deploy action type removes metadata items from package.xml before deployment.
- Git delta operations now filter to only package directories when sfdx-project.json exists, preventing unrelated metadata changes from being deployed.

## [7.20.0] 2026-07-12

- New [hardis:doctor](https://sfdx-hardis.cloudity.com/hardis/doctor/): Gather your local install info and open a pre-filled GitHub issue to report a bug faster.
- Update instructions to setup sandboxes for CI/CD pipeline

## [7.19.2] 2026-07-06

- Fix Docker images (Alpine and Ubuntu) hanging on Salesforce CLI auth: install a Node.js 24 patch that carries the fix for the CVE-2026-48931 http.Agent regression (24.18.0+), instead of the broken Node 24.17.0 still served by Alpine's package repo (closes #1972).

## [7.19.1] 2026-07-05

- Fix JWT login to a DevHub defaulting to `https://login.salesforce.com`: read `devHubInstanceUrl` from config when authenticating to a DevHub, instead of always reading `instanceUrl` (closes #1979).
- Fix broken MegaLinter badge on the README and documentation home page.
- Fix the Docker Pulls badge count by aggregating pull counts across all sfdx-hardis images on both Docker Hub and ghcr.io, refreshed weekly.

## [7.19.0] 2026-06-28

- New [hardis:doc:data-dictionary](https://sfdx-hardis.cloudity.com/hardis/doc/data-dictionary/): Export an Excel data dictionary of one or more Salesforce objects, with their fields, validation rules and record types read live from the org.
- New [hardis:mdapi:read](https://sfdx-hardis.cloudity.com/hardis/mdapi/read/) and [hardis:mdapi:upsert](https://sfdx-hardis.cloudity.com/hardis/mdapi/upsert/): Read and deploy whole metadata components (such as Profiles and Permission Sets) via the CRUD-based Metadata API, so types that file-based retrieve returns incomplete are captured in full.

## [7.18.0] 2026-06-25

- Support running sfdx-hardis from git worktrees: [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/) and other git operations no longer fail when the target branch is checked out in another worktree, and give a clear error instead of a cryptic git failure (closes #1946).
- [hardis:org:monitor:errors](https://sfdx-hardis.cloudity.com/hardis/org/monitor/errors/): Fix swapped Apex and Flow error notification types.
- CI/CD: Fix the JIRA personal access token being read from the wrong variable in the pipeline templates.

## [7.17.0] 2026-06-21

- New [hardis:org:ext-client-app:rotate-credentials](https://sfdx-hardis.cloudity.com/hardis/org/ext-client-app/rotate-credentials/): Rotate the OAuth consumer key and secret of an External Client App directly in the org, with credentials displayed copy-pastable and kept out of logs.
- [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/): Name the auth config after the org domain instead of a Git branch, name the External Client App directly, keep the encrypted certificate out of the repository with `--external-storage`, set the app description from its usage (CI/CD or monitoring docs link, or a custom one with `--usage other`), recover from an existing-app deploy error with a Setup link plus retry/give-up, and always create an External Client App (Connected Apps can no longer be created in Salesforce orgs).
- [hardis:auth:login](https://sfdx-hardis.cloudity.com/hardis/auth/login/): Authenticate to an org by name reusing a config created by hardis:project:configure:auth, and read the encrypted certificate from a file with `--encrypted-cert-file`.
- [hardis:doc:object-field-usage](https://sfdx-hardis.cloudity.com/hardis/doc/object-field-usage/): Restrict the analysis to specific fields per object using the `Object:Field1,Field2` syntax in `--objects`, with an optional `(WITH_SUM)` modifier to add a column with the sum of a numeric field's values.
- [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/): Add a report listing OAuth tokens grouped by user, with each user's Connected Apps and their last usage date.
- [hardis:org:user:unlink-security-key](https://sfdx-hardis.cloudity.com/hardis/org/user/unlink-security-key/): Send Slack, Teams, email and API notifications summarising which users had their security key / passkey (MFA) unlinked.
- Bitbucket: support both a repository/workspace Access Token and an Atlassian account API token for authentication.
- Fix Bitbucket merged Pull Request detection on busy branches by matching abbreviated commit hashes and paginating Pull Request and commit lookups.
- [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/):
  - Match the Pull Request and ticket list shown in the VS Code pipeline view when generating from a merge commit: scope to the Pull Requests of that release (excluding unrelated hotfixes merged at other times) and read ticket keys from source branch names and the release Pull Request description. Works across GitHub, GitLab, Azure DevOps and Bitbucket.
  - Populate the Pull Request merge dates (previously blank) in the generated release notes for all git providers.
  - Generate the PDF in landscape orientation by default so the wide Pull Request and ticket tables fit, with `--portrait` to switch back.
  - List only the deployment actions that were processed (skipped ones are excluded) and remove duplicate rows.

## [7.16.3] 2026-06-15

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Fix Bitbucket + Jenkins post-merge deployments not finding the merged Pull Request to post the deployment comment, even when the Pull Request Commit Links app is not installed.
- [hardis:project:clean:hiddenitems](https://sfdx-hardis.cloudity.com/hardis/project/clean/hiddenitems/): Clean hidden managed package sources and handle directories, not only files.
- CI: Re-enabled Trivy vulnerability scanning and SBOM generation on the Alpine and Ubuntu Docker images, with all GitHub Actions pinned to commit SHAs.
- Upgrade npm dependencies (esbuild, oclif).

## [7.16.2] 2026-06-09

- Upgrade npm dependencies

## [7.16.1] 2026-06-06

- Update skills importer

## [7.16.0] 2026-06-05

- New [hardis:org:diagnose:mfa](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/mfa/): Audit MFA configuration and prepare for Salesforce's July 1 2026 phishing-resistant MFA enforcement.
- New [hardis:org:user:unlink-security-key](https://sfdx-hardis.cloudity.com/hardis/org/user/unlink-security-key/): Disconnect lost or compromised MFA registrations from users.
- Fix: in all commands in CI mode, an explicit `--target-org` on the command line is now respected instead of being overridden by the current git branch name.
- External Client Apps satellite metadatas: Fixed the hardcoded suffixes to query actual names from the org
- Email notifications now print actionable fix steps when Salesforce rejects an outgoing email.
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): More engaging intro on the generated documentation home page.
- Refreshed the [Salesforce Project Documentation](https://sfdx-hardis.cloudity.com/salesforce-project-documentation/) landing page.

## [7.15.0] 2026-05-24

- Prepare for the Salesforce CLI credential redaction effective 2026-05-27.
  - [hardis:scratch:create](https://sfdx-hardis.cloudity.com/hardis/scratch/create/), [hardis:org:multi-org-query](https://sfdx-hardis.cloudity.com/hardis/org/multi-org-query/), and the `TECHNICAL_ORG` connection now retrieve credentials via `sf org auth show-access-token` and `sf org auth show-sfdx-auth-url` instead of parsing `sf org display --verbose`.
  - Automatic fallback: if the new `sf org auth show-*` commands are unavailable (older Salesforce CLI) or also return redacted values, sfdx-hardis transparently falls back to `sf org display --verbose` with `SF_TEMP_SHOW_SECRETS=true`, logs a warning, and points to https://github.com/forcedotcom/cli/issues/3560.
  - Documentation and CI variable retrieval instructions updated to recommend `sf org auth show-sfdx-auth-url --target-org <alias> --no-prompt --json`.
- [hardis:project:skills:import](https://sfdx-hardis.cloudity.com/hardis/project/skills/import/): Support a main Claude Code skills repo plus complementary add-on repos.
  - New `--addon` boolean flag.
  - When set, the resolved repository URL is appended (deduplicated) to the new `skillsRepoAddOns` array config property instead of replacing the main `skillsRepo` string in `.sfdx-hardis.yml`.
- New [Google Chat](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-google-chat/) notification channel.
  - Set `GOOGLE_CHAT_WEBHOOK_URL` to receive deployment and monitoring notifications as Google Chat Card v2 messages.
  - Optional `GOOGLE_CHAT_WEBHOOK_URL_<BRANCH>` and `GOOGLE_CHAT_WEBHOOK_URL_ERRORS_WARNINGS` overrides.
  - Uses the same per-type severity routing as Slack and Microsoft Teams.
- Notification text is now authored once in standard Markdown and translated per channel.
  - Slack: renders Markdown headings, bold, tables, and links correctly.
  - Microsoft Teams: collapses Markdown headings to bold.
  - Email: bodies produced from the same Markdown source as the other channels.
  - Console and API log payloads: strip Markdown markers to plain text.
- Notification bodies across monitoring and diagnose commands now use proper Markdown.
  - Bullet lists use `-`.
  - Key counts and names are highlighted in bold.
  - Section labels render as bold rather than appearing as raw `*text*` or `•` characters.
- [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/): The Slack monitoring summary now renders correctly.
  - Headings, bold, links, and tables emitted by the AI summary are translated into Slack's mrkdwn syntax.
  - Previously, these appeared as raw `##`, `**bold**`, and pipe-table characters in the channel.
- CI: Default MegaLinter configuration now treats `osv-scanner` and `zizmor` findings as warnings instead of build-failing errors.
  - Controlled by `REPOSITORY_OSV_SCANNER_DISABLE_ERRORS` and `ACTION_ZIZMOR_DISABLE_ERRORS`.
- CI: Run tests from forked repos' Pull Requests.

## [7.14.1] 2026-05-18

- Update CI/CD documentation about using Mac + create git API tokens
- Prerun hook: handle git config write failures gracefully (e.g. missing rights on Mac) by displaying a warning that invites the user to run the command manually in a terminal.

## [7.14.0] 2026-05-17

- Features

  - [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/): Override individual monitoring command fields without restating the full entry, set frequency (`daily | weekly | biweekly | monthly | off`), and configure per-channel notification thresholds including dedicated email recipients per notification type.
  - [hardis:config:monitoring-defaults](https://sfdx-hardis.cloudity.com/hardis/config/monitoring-defaults/): New command returning the built-in monitoring and notification defaults, used by configuration UIs such as the VS Code sfdx-hardis extension. The payload now groups each entry under a translated category (Org Activity, User Activity, Apex Tests & Security, Org Info, Technical Debt, Licenses & Packages, Other) so configuration UIs can render notification types as sections, and startup is faster because the WebSocket client is no longer initialized for this CLI-only command.
  - Configuration: New `manualActionsMode` and `orgAuthenticationMode` options to suppress irrelevant pipeline-view warnings in the VS Code extension.
  - Configuration: New `availableTargetBranchesLabels` option to customize branch name labels in the UI.
  - [hardis:org:diagnose:legacyapi](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/legacyapi/): Report now includes a reason column showing why each API client was flagged (e.g. `SOAP login`, `REST API v3.0`).
  - CI/CD authentication: support bring-your-own CA-signed certificate (issue [#1900](https://github.com/hardisgroupcom/sfdx-hardis/issues/1900)).

- Fixes

  - [hardis:auth:login](https://sfdx-hardis.cloudity.com/hardis/auth/login/) / [hardis:org:connect](https://sfdx-hardis.cloudity.com/hardis/org/connect/): Fix silent failure when the browser window is closed or the login times out during web authentication.
  - [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/): When `manualActionsMode` is `sfdxHardis`, open the DevOps Pipeline panel in VS Code directly instead of showing a missing manual actions file warning.
  - [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): Fix checkout failure when the parent branch has no upstream tracking.

- Performance

  - [hardis:config:get](https://sfdx-hardis.cloudity.com/hardis/config/get/) and [hardis:cache:clear](https://sfdx-hardis.cloudity.com/hardis/cache/clear/): Faster startup - WebSocket client is no longer initialized for these CLI-only commands.

- CI
  - Disable flavor suggestions in the default MegaLinter configuration (not needed).
  - Upgrade to MegaLinter v9

## [7.13.0] 2026-05-10

- New command

  - [hardis:org:configure:generic-prompt](https://sfdx-hardis.cloudity.com/hardis/org/configure/generic-prompt/): Deploys the `SfdxHardisGenericPrompt` GenAiPromptTemplate metadata to a Salesforce org and optionally assigns the `EinsteinGPTPromptTemplateUser` Permission Set to the current user, enabling AI prompt integration via Agentforce.

- DevOps

  - Send deployment notifications even when no metadata deployed after merge (ex: automated actions associated to the PR)
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): When a deployment (or deployment check) is successful but `package.xml` is empty, the PR comment now renders as a successful deployment with a "No metadata to deploy" message instead of an empty body.
  - [hardis:work:backpromote](https://sfdx-hardis.cloudity.com/hardis/work/backpromote/) enhancements
    - Offer to open VS Code's native side-by-side diff editor for each conflicting file after org-conflict detection (skipped when running outside VS Code or in agent/CI mode).
    - Ignore whitespaces diff to reduce noise

- Security: replaced unmaintained npm dependencies with actively maintained alternatives or lightweight inline helpers:
  - `moment` - replaced by a new `DateHelper` class (`src/common/utils/dateHelper.ts`) using native `Date` and `Intl` APIs
  - `set-value` - replaced by a new `setDeepValue()` helper (`src/common/utils/objectUtils.ts`)
  - `pascalcase` - replaced by a new `toPascalCase()` helper (`src/common/utils/stringUtils.ts`)
  - `he` - replaced by a new `decodeHtmlEntities()` helper (`src/common/utils/stringUtils.ts`)
  - `string-template` - replaced by a new `formatTemplate()` helper (`src/common/utils/stringUtils.ts`)
  - `email-validator` - replaced by a new `isValidEmail()` helper (`src/common/utils/stringUtils.ts`)
  - `extract-zip` - replaced by `adm-zip` (actively maintained)
  - `split` - replaced by Node.js built-in `readline.createInterface`
  - `fs-readdir-recursive` - replaced by Node.js built-in `fs.readdirSync` with `{ recursive: true }` option

## [7.12.1] 2026-05-05

- [hardis:packagexml:remove](https://sfdx-hardis.cloudity.com/hardis/packagexml/remove/): Add `--metadatatypes` and `--metadatanames` CLI flags to remove specific metadata types and members directly without providing a filter `package.xml` file.
- Make Git providers compliant with Jenkins by translating Jenkins variables into Git provider expected variables (Azure DevOps, Bitbucket, GitHub, GitLab).
- Make JIRA integration compliant with Jira Data Center / Server
- [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/): Auto-Format generated worksheets

## [7.12.0] 2026-05-04

- New commands

  - [hardis:work:backpromote](https://sfdx-hardis.cloudity.com/hardis/work/backpromote/) (Beta) - backpromotes changes from a parent branch (e.g. integration) to a developer's feature branch and deploys them to their dev sandbox. Lists merged PRs with commits, computes metadata delta via sfdx-git-delta, detects org conflicts with Excel + PDF diff reports, handles deployment actions with LoginAs support, and tracks backpromote state for incremental runs. Deprecates `hardis:work:refresh`.
  - [hardis:doc:release-notes](https://sfdx-hardis.cloudity.com/hardis/doc/release-notes/) - generates release notes from git tags, pull requests, tickets, metadata changes (via sfdx-git-delta), and deployment actions. Supports prepare (preview) and post (document) modes. Outputs markdown + PDF + multi-tab XLSX into a dedicated subfolder with `package.xml` and `destructiveChanges.xml`. Bidirectional PR/ticket cross-references, contributor list, AI-powered summary, and Slack/Teams/Email notifications for production releases.
  - [hardis:doc:dora-report](https://sfdx-hardis.cloudity.com/hardis/doc/dora-report/) - generates a DORA metrics report (Deployment Frequency, Lead Time, Change Failure Rate, MTTR, Rework Rate) from Tooling API deployments, Git provider PRs, and ticket references. Outputs markdown with Mermaid diagrams, CSV export, and notifications. Classifies metrics against industry benchmarks (Elite/High/Medium/Low).
  - [hardis:packagexml:remove-managed](https://sfdx-hardis.cloudity.com/hardis/packagexml/remove-managed/) - strips all managed-package items from a `package.xml` while preserving custom metadata built on top of managed objects (e.g. a custom field on `SBQQ__Quote__c` is kept, `SBQQ__Quote__c.SBQQ__Status__c` is removed). Namespaces are resolved automatically from `InstalledPackage` entries or API name patterns, or supplied explicitly via `--namespaces`. Detection strategy selectable with `--namespace-detection` (`api-name` default, or `installed-packages`).

- Deployment & project

  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Handle strings with wildcards in package-no-overwrite.xml (ex: `<member>*__dlm`)
  - [hardis:project:create](https://sfdx-hardis.cloudity.com/hardis/project/create/): Clean manifest/package.xml after creation. Add CLI flags and behaviors for Agent mode.
  - [hardis:project:clean:standarditems](https://sfdx-hardis.cloudity.com/hardis/project/clean/standarditems/): Improved logging and automatic removal of standard application files during cleanup.
  - [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): Add **retrofit** value for default branch prefixes choices.

- Utilities

  - [hardis:org:select](https://sfdx-hardis.cloudity.com/hardis/org/select/): Optimize user path to improve performance

- CI/CD pipelines

  - Jenkins CI/CD pipeline (`defaults/ci/Jenkinsfile`): refactored to use a single top-level Docker agent, scoped `withCredentials()` blocks per stage (no global `environment` credentials), parallel MegaLinter + Validation on PRs, fixed `branch` condition syntax, added `options` and `post` cleanup blocks, and comprehensive setup comments. Updated [Jenkins CI/CD documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-jenkins/).
  - Jenkins CI support for Monitoring: added a ready-to-use `Jenkinsfile` template in `defaults/monitoring/` and a new [Jenkins configuration documentation page](https://sfdx-hardis.cloudity.com/salesforce-monitoring-config-jenkins/).
  - Add .gitattributes files to CI/CD and Monitoring defaults to ensure consistent line endings across platforms

- VsCode integration

  - Allow to identify missing CI/CD variables only from found tokens in ENV vars (Git Providers, Ticketing providers)

- Documentation
  - Rewrite package-no-overwrite documentation to make it more explicit, and with a diagram.
  - Improve CI/CD home page documentation.
  - Add SKILL for sfdmu management to configure data exports in natural language.
  - Activate Cloudity banner

## [7.11.0] 2026-04-26

- Added `--agent` flag for non-interactive headless execution to **100+ commands**. Commands skip all interactive prompts and use sensible defaults or require explicit flags when running in agent mode.
- New deployment action management commands with full `--agent` support for non-interactive execution:
  - Deployment Actions management
    - [hardis:project:action:create](https://sfdx-hardis.cloudity.com/hardis/project/action/create/) - Create deployment actions (command, data, apex, publish-community, manual, schedule-batch)
    - [hardis:project:action:update](https://sfdx-hardis.cloudity.com/hardis/project/action/update/) - Update existing deployment actions
    - [hardis:project:action:delete](https://sfdx-hardis.cloudity.com/hardis/project/action/delete/) - Delete deployment actions
    - [hardis:project:action:reorder](https://sfdx-hardis.cloudity.com/hardis/project/action/reorder/) - Reorder actions (single move or full reorder)
    - [hardis:project:action:list](https://sfdx-hardis.cloudity.com/hardis/project/action/list/) - List actions by scope and phase
    - [hardis:project:action:link-pull-request](https://sfdx-hardis.cloudity.com/hardis/project/action/link-pull-request/) - Link draft actions to a pull request
  - Selective Apex Tests management
    - [hardis:project:action:test-class:list](https://sfdx-hardis.cloudity.com/hardis/project/action/test-class/list/) - List Apex test classes configured for deployment (`deploymentApexTestClasses`)
    - [hardis:project:action:test-class:add](https://sfdx-hardis.cloudity.com/hardis/project/action/test-class/add/) - Add one or more Apex test classes to the deployment list; interactive multiselect from sources, or `--class-name` (repeatable) in agent mode
    - [hardis:project:action:test-class:remove](https://sfdx-hardis.cloudity.com/hardis/project/action/test-class/remove/) - Remove Apex test classes from the deployment list; supports `--class-name` (repeatable) or `--all-class` to empty the list
  - Documentation: updated agentic automation command catalog to reflect all currently `--agent`-enabled commands and aligned command count references to 130+.
- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/)
  - Feature: Data Cloud backup coverage has been expanded and made more reliable.
  - Feature: Added an option to skip Data Cloud backup when needed.
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Enhance the command to easily simulate deployments from local computer.
- [hardis:org:user:freeze](https://sfdx-hardis.cloudity.com/hardis/org/user/freeze/) and [hardis:org:user:unfreeze](https://sfdx-hardis.cloudity.com/hardis/org/user/unfreeze/): Added `--usernames` flag to target specific Salesforce usernames directly (takes priority over profile flags; makes `--includeprofiles`/`--excludeprofiles` optional in all modes including agent/CI).
- Deployment Actions: `runOnlyOnceByOrg` now defaults to `true` and uses a dedicated PR comment ("Deployment Actions") as the sole state store - replacing the `SfdxHardisTrace__c` Salesforce custom object. The comment table (action / org branch / status / job) is readable by both humans and automation across all CI workflows on the same PR.
- Fix: display error when JWT auth failed.
- Add schedule-batch in JSON Schema

## [7.10.0] 2026-04-24

- [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/)
  - AI-powered monitoring summary: generates a consolidated executive summary from monitoring notifications when an AI provider is configured
  - Weekly PPTX monitoring report (beta): on weekly runs, generates a PowerPoint report with a coding agent (Claude, Codex, Gemini, or Copilot) and attaches it to notifications
  - New `--force-all` flag to force all checks including weekly ones (equivalent to `MONITORING_IGNORE_FREQUENCY=true`)
  - Commands summary now includes execution duration per command
  - Monitoring notification files and coding-agent prompts are kept in report folders for auditability and troubleshooting
- Monitoring commands now run in formal non-interactive agent mode for automation scenarios
- Coding agents
  - `codingAgent` config property is now required (no auto-detection)
  - Local use: when the selected coding agent is already authenticated (for example Claude via `claude login`), commands run with that local agent without requiring API key environment variables

## [7.9.1] 2026-04-21

Note: Can be used with `sfdx plugins:install sfdx-hardis@beta` and docker image `hardisgroupcom/sfdx-hardis@beta`

- New command [hardis:project:skills:import](https://sfdx-hardis.cloudity.com/hardis/project/skills/import/) to import Claude Code skills, agents, and rules from a remote git repository
- Implement Claude skills for sfdx-hardis repo

## [7.9.0] 2026-04-21

- Allow DevOps command to be call by headless agents using **--agent**
  - [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/)
  - [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/)
- Allow to send auth headers to enterprise OpenAI servers

## [7.8.0] 2026-04-19

- Allow coding agents (claude, codex, gemini, copilot) to solve deployments errors
- Override text of prompts in markdown file extension, not .txt (but .txt still supported for backward compatibility)
- New command [hardis:org:diagnose:flex-queue](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/flex-queue/) to monitor AsyncApexJob Holding backlog and get alerts before the flex queue is full (available in sfdx-hardis monitoring)
- Document the Smart Deployment workflow
- Upgrade dependencies
- Configure osv-scanner

## [7.7.1] 2026-04-09

- Handle verification code for web org authentication

## [7.7.0] 2026-04-08

- Add more conditions to open WebSocketClient (exclude hidden commands, hardis-commands to list custom menus and known plugins)
- Allow to use encrypted certificate in a secret variable instead of in local files

## [7.6.4] 2026-04-05

- Support localized configuration and CLI overrides for documentation publishing (Cloudflare & Confluence)
- Update documentation related to sfdx-hardis plugins menus and commands discovery
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/):
  - Generate PDF files in a single final batch to improve Puppeteer reuse and reduce timeouts
  - Improve tables display to avoid overflow
- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/):
  - When not running in CI and `--skip-doc` is not provided, prompt the user after backup completion and before doc generation
- [hardis:doc:mkdocs-to-confluence](https://sfdx-hardis.cloudity.com/hardis/doc/mkdocs-to-confluence/): Fix markdown/mermaid conversion to Confluence issues
- CI: Scope SFDX_HARDIS_GITHUB_IO_SSH_PRIVATE_KEY to environment "doc" (also has been rotated)

## [7.6.3] 2026-04-01

- Expose more methods in plugin API

## [7.6.2] 2026-03-31

- Pin axios version to stay safe regarding its hack (we already were, it's a preventive action !)

## [7.6.1] 2026-03-30

- [hardis:org:purge:profile](https://sfdx-hardis.cloudity.com/hardis/org/purge/profile/): Empty Record types and Applications from Profiles.
- Fix carriage returns in translations

## [7.6.0] 2026-03-29

- New command [hardis:org:diagnose:deployments](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/deployments/) to analyze metadata deployments and validations by querying DeployRequest records via the Tooling API (available in sfdx-hardis monitoring)
- [hardis:org:monitor:errors](https://sfdx-hardis.cloudity.com/hardis/monitor/errors/): Add aggregated summary report
- Auto-update Grafana dashboards using yarn run sync:grafana

## [7.5.0] 2026-03-24

- Org Monitoring workflows: Fallback when git pull fails to avoid crash
- [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/):
  - Now also checks **External Client Apps** in addition to Connected Apps
  - New `App Type` column in reports (`Connected App` or `Ext Client App`)
  - Security for External Client Apps is determined via `ExtlClntAppOauthPlcyCnfg.PermittedUsersPolicyType` (`AdminApprovedPreAuthorized` = secured)
  - AppName-based matching fallback when External Client App tokens have no `AppMenuItem` link
  - New stale-token cleanup: warns when a secured app still has old unsecured OAuth tokens and offers to delete them interactively

## [7.4.0] 2026-03-23

- Direct OpenAI integration: Migrated to OpenAI ResponsesAPI and Implemented service tier and reasoning options.
- Update Metadata list
- Add translation in Italian
- Add translation in Dutch
- CI: Disable trivy until they fix their security issues
- Fix crash when XML is too large to be parsed (Entity expansion limit exceeded)

## [7.3.0] 2026-03-18

- Add summary files for sfdmu and file export templates
- Jira connector: allow to use a service account and connect with client id and client secret
- New command [hardis:doc:mkdocs-to-confluence](https://sfdx-hardis.cloudity.com/hardis/doc/mkdocs-to-confluence/) to export MkDocs documentation to Confluence wiki pages
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Fix wrong labels when generating doc over another language

## [7.2.0] 2026-03-17

- Update Org Monitoring documentation
- New commands
  - [hardis:org:diagnose:apex-api-version](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/apex-api-version/) to identify custom Apex classes and triggers in a Salesforce org running on older API versions, with details and notifications (available in sfdx-hardis monitoring)
  - [hardis:org:diagnose:minimalpermsets](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/minimalpermsets/) to identify custom permission sets in any SFDX project with very few permissions or no permissions (available in sfdx-hardis monitoring)
  - Allow to [override MermaidJS theme](https://sfdx-hardis.cloudity.com/salesforce-project-doc-mermaid-theme/) used to generate Flow documentation
  - Fix banner typo

## [7.1.0] 2026-03-16

- Add brazilian portuguese translation
- Fix typo in GitHub CI/CD workflow

## [7.0.1] 2026-03-15

- [hardis:org:sandbox:after-refresh](https://sfdx-hardis.cloudity.com/hardis/org/sandbox/after-refresh/)
  - Integrate WebSocket progress messages for the custom settings restoration loop
  - Reorder External Client App restoration steps to delete existing ECAs before handling conflicting Connected Apps, ensuring a cleaner state for deployment.

## [7.0.0] 2026-03-14

- Add translation support

  - English (en) is the default language
  - French (by [Nicolas Vuillamy](https://www.linkedin.com/in/nicolas-vuillamy/))
  - Spanish (by [Yamilet Oliva](https://www.linkedin.com/in/yamiletoliva/)
  - German (by [Roman Hentschke](https://www.linkedin.com/in/derroman/))
  - Polish (by [Dagmara Ryborz](https://www.linkedin.com/in/dagmara-ryborz-7618b991/))
  - Japanese (by [Shinnosuke Takakura](https://www.linkedin.com/in/shinnosuke-takakura-9041ba217/))
  - [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Add support for translations in generated documentation
  - [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): If set, use prompts language to generate documentation

- New commands

  - [hardis:org:diagnose:underusedpermsets](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/underusedpermsets/) to identify underused Permission Sets and Permission Set Groups in a Salesforce org, with details and notifications (available in sfdx-hardis monitoring)
  - [hardis:monitor:errors](https://sfdx-hardis.cloudity.com/hardis/monitor/errors/) to collect and generate reports about Apex and Flow errors, then post notifications. (also added in daily task of sfdx-hardis monitoring)

- Updated commands

  - [hardis:org:refresh:before-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/before-refresh/) and [hardis:org:refresh:after-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/after-refresh/): Handle External Client App save then restore with identical credentials
  - [hardis:org:monitor:limits](https://sfdx-hardis.cloudity.com/hardis/org/monitor/limits/): Add Apex character limit monitoring (custom classes + triggers, excludes @isTest)
  - [hardis:org:purge:flow](https://sfdx-hardis.cloudity.com/hardis/org/purge/flow/): Generate report files of flows to delete then of deletion results.
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): New deployment action type 'schedule-batch' to schedule an Apex batch class.

- Core improvements

  - Generate XSLX reports with tables for better readability in Excel and other spreadsheet software
  - Internal: Build internal Metadata List from https://raw.githubusercontent.com/forcedotcom/source-deploy-retrieve/refs/heads/main/src/registry/metadataRegistry.json (use `yarn run build`)

- Fixes
  - Add quotes around arguments that can contain spaces (folders, paths, etc.) to avoid issues when running commands from CLI or CI/CD
  - Deployment actions: fix issue that made a successful data import appear as failed
  - Removed invalid Env Var already handled in getPullRequestInfo()

## [6.27.2] 2026-03-10

- Fix fatal error in 6.27.1 (fast-xml-parser dependency wrongly managed)

## [6.27.1] 2026-03-10

- Authentication: Ensure that target username is not lost to devhub
- Azure integration: Make # optional in PR message
- Update package description
- Fix doc formatting
- Configurable pollTimeout for bulk update
- Make glob search OS agnostic

## [6.27.0] 2026-02-27

- Improve hooks by parallelizing dynamic imports
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/):
  - Display Triggers in generated documentation
  - Fix issue with command parameters
- AI Integration: Add [OpenAI Codex](https://sfdx-hardis.cloudity.com/salesforce-ai-setup/#with-codex-directly) in AI providers
- [hardis:doc:fieldusage](https://sfdx-hardis.cloudity.com/hardis/doc/fieldusage/): Fix crash when a custom object has hundreds of custom fields.

## [6.26.3] 2026-02-24

- Update sfdmu-based commands documentation
- Add Jenkins config in menu
- New refresh event for Data Workbench UI

## [6.26.2] 2026-02-22

- Improve sfdmu commands to send progress notifications
- Enhance [hardis:project:clean:filter-xml-content](https://sfdx-hardis.cloudity.com/hardis/project/clean/filter-xml-content/) to support more precise filter targeting and matching

## [6.26.1] 2026-02-18

- Fix issues related to langchain packages upgrade
- Update CI/CD setup doc

## [6.26.0] 2026-02-17

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/):
  - Fix mkdocs layout to better utilize screen space on FHD+ monitors
  - Fix flows parsing errors when they contain special characters in their labels
- [hardis:doc:fieldusage](https://sfdx-hardis.cloudity.com/hardis/doc/fieldusage/): Add field usage documentation: Execute dependencies query in batches
- [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/): Fix active / unused users commands calls
- Doc: Fix small typo
- Upgrade npm dependencies

## [6.25.1] 2026-02-10

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/):
  - Add Workflow and Process Builder
  - Add option **--excel** to output an excel file with the whole list

## [6.25.0] 2026-02-09

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/):
  - Refactor to parallelize generation and LLMs invocation (default: 5, can be overridden with property promptsParallelCallNumber or variable PROMPTS_PARALLEL_CALL_NUMBER )
- [hardis:org:diagnose:unusedusers](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unusedusers/) Enhance unused users diagnosis with new license types and notification types
- LLM Integration: allow to configure settings in .sfdx-hardis.yml.

## [6.24.1] 2026-02-03

- [hardis:misc:servicenow-report](https://sfdx-hardis.cloudity.com/hardis/misc/servicenow-report/): Allow to add ORDER BY and LIMIT in the query definitions
- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): Fix filtering of namespaced metadatas

## [6.24.0] 2026-02-01

- New command [hardis:org:monitor:health-check](https://sfdx-hardis.cloudity.com/hardis/org/monitor/health-check/) to analyze Salesforce Security Health Check and report deviations from recommended baseline.
- [hardis:project:clean:manageditems](https://sfdx-hardis.cloudity.com/hardis/project/clean/manageditems/) fix: OS agnostic folderscan for local items in clean managed items command
- [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/): Fix External Client App creation according to Api Version
- Upgrade dependencies
- CI improvements:
  - Test docker images security using package generated from local sources
  - Test security on Ubuntu based docker images
  - Avoid duplicate jobs

## [6.23.5] 2026-01-28

- Authentication: When callback url port is busy, try to kill the ghost process then try again to run `sf org login web`
- Display error in case of parsing issue in .sfdx-hardis.yml files
- Switch MegaLinter LLM Advisor to Google Gemini 2.5 flash

## [6.23.4] 2026-01-27

- Always use `sf org login web` as `sf org login device` has been retired
- Update [BUILD/RUN documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-hotfixes/) to add info to activate [sf-git-merge-driver](https://github.com/scolladon/sf-git-merge-driver) to auto-solve conflicts during retrofits

## [6.23.3] 2026-01-22

- Improve OIDC deployment config

## [6.23.2] 2026-01-20

- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/) enhancements:
  - Before deploying External Client App, check that there is not an already existing one with the same name
  - Suggest to git add+commit+push as soon as the branch is created to simplify configuration on Azure Pipelines
  - Improve assistance messages and links to documentation
- Enhance CI/CD documentation and error messages for Azure, GitHub, and Jenkins variable referencing

## [6.23.1] 2026-01-19

- [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/): Make External Client App metadata compliant with the remote org api version (format differs between 65.0 and 66.0)
- Improve developer experience by not running all tests at each commit (it will be done by CI/CD jobs anyway)

## [6.23.0] 2026-01-18

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) enhancements & fixes:
  - Implement usage of **RunRelevantTests** deployment mode
  - Fix issue when using skipCodeCoverage=true
  - Check if a deployment is only caused by coverage failure but components and tests are ok (testCoverageNotBlocking)
  - Deploy with NoTestRun if deployment simulation has been performed with testCoverageNotBlocking=true
  - smartDeploymentTests: Add more metadata types that can not break apex test classes
- [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/) enhancements & fixes:
  - Fix creation of External Client App
  - Improve prompts when selecting branches (filter those with / in their name)
- Update default api version to 64.0
- Improve logging and documentation generation for Flow to Markdown and Flow Visual Git Diff commands

## [6.22.0] 2026-01-13

- [hardis:project:configure:auth](https://sfdx-hardis.cloudity.com/hardis/project/configure/auth/):
  - Use Connected App by default because issues have been reported with External Client Apps in some Salesforce editions / setups.
  - Add copy tags around values so VsCode SFDX-Hardis can display a copy button
- [hardis:doc:object-field-usage](https://sfdx-hardis.cloudity.com/hardis/doc/object-field-usage/): Add a summary message
- Upgrade farmhash package to about issues when installing npm packages with --no-script
- Upgrade dependencies + package.json according to yarn.lock
- Migrate from @gitbeaker/node (deprecated) to @gitbeaker/rest

## [6.21.1] 2026-01-09

- Update Security Documentation
- Update Azure Pipelines setup documentation
- [hardis:doc:object-field-usage](https://sfdx-hardis.cloudity.com/hardis/doc/object-field-usage/) enhancements
  - Filter fields from managed packages
  - Add field creation date in the reports
  - Update CSV generation options to avoid sending WebSocket notifications in some contexts

## [6.21.0] 2026-01-06

- [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/) enhancements:
  - Add OAuth Token usage details
  - Find application using AppMenuItem Id when its name is not matching
  - Allow to ignore some connected apps using `monitoringUnsecureConnectedAppsIgnore` (project config) or `MONITORING_UNSECURE_CONNECTED_APPS_IGNORE` (env var) config property.
  - Allow to delete "ghost" OAuth Tokens if user confirms it

## [6.20.0] 2025-12-31

- [hardis:doc:object-field-usage](https://sfdx-hardis.cloudity.com/hardis/doc/object-field-usage/): Analyze field usage and data completeness for Salesforce objects
- Improve display of data export logs

## [6.19.0] 2025-12-30

- [hardis:project:generate:bypass](https://sfdx-hardis.cloudity.com/hardis/project/generate/bypass/): Added ability to apply the bypass to flows
- [hardis:org:configure:auth](https://sfdx-hardis.cloudity.com/hardis/org/configure/auth/): Allow to create External Client Apps (metadata-based connected apps) for CI/CD authentication
- [hardis:project:clean:sensitive-metadatas](https://sfdx-hardis.cloudity.com/hardis/project/clean/sensitive-metadatas/): Remove secrets from more metadata types:
  - Connected Apps
  - Auth Providers
  - Named Credentials
- DevOps: Improve identification of Pull Request in Azure Pipelines context
- DevOps: Do not post a pull request comment when a flow has been created or deleted
- Monitoring: Allow to override Grafana notification Monitoring key using SFDX_HARDIS_MONITORING_KEY
- Docs: Improve clarity of manual steps for hiding standard applications

## [6.18.0] 2025-12-26

- Add capability to **select specific Apex Test Classes (beta)** to run during deployments in Smart Deploy feature.
  - New config property `enableDeploymentApexTestClasses` (boolean, default: false): Enable the use of custom Apex Test Classes list during deployments. Not recommended, as real DevOps best practice is to run all local tests: use only if you have specific needs.
  - New config property `deploymentApexTestClasses` (array of strings): List of Apex Test Classes that will be run during deployments. Requires `enableDeploymentApexTestClasses` to be set to true (Not recommended, use only if you have specific needs).
- Add capability to override Pull Request config properties **deploymentApexTestClasses**, **commandsPreDeploy** and **commandsPostDeploy** directly in Pull Request description using special syntax.

Example:

```yaml
deploymentApexTestClasses:
  - MyTestClass1
  - MyTestClass2
```

- Disable deploymentPlan feature by default (can be re-enabled with `enableDeprecatedDeploymentPlan` in project configuration)

## [6.17.1] 2025-12-22

- [hardis:datacloud:extract:agentforce-conversations](https://sfdx-hardis.cloudity.com/hardis/datacloud/extract/agentforce-conversations/):
  - Fix duplicate results
  - Send notifications

## [6.17.0] 2025-12-22

- [hardis:org:select](https://sfdx-hardis.cloudity.com/hardis/org/select/): Fix default org prompt whose response was ignored.
- New command [hardis:datacloud:sql-query](https://sfdx-hardis.cloudity.com/hardis/datacloud/sql-query/) allowing to query Data Cloud tables with Ansi SQL
- New command [hardis:datacloud:extract:agentforce-conversations](https://sfdx-hardis.cloudity.com/hardis/datacloud/extract/agentforce-conversations/) allowing to generate reports of Agentforce conversations, including feedback
- New command [hardis:datacloud:extract:agentforce-feedback](https://sfdx-hardis.cloudity.com/hardis/datacloud/extract/agentforce-feedback/) allowing to generate reports of positive and negative Agentforce chats feedback, with full transcript and notifications.
- Allow to force sending notifications if postNotifications is called with `alwaysSend: true`
- CI: Add stale workflow
- Doc: Add events and videos about sfdx-hardis

## [6.16.1] 2025-12-16

- Notif Provider: Add NOTIF_API_SKIP_LOGS and NOTIF_API_SKIP_METRICS env variables to skip posting logs or metrics to API for all notification types or specific ones. (See details in [documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-api/#skip-configuration))
- CI: Use npm trusted providers to deploy package

## [6.16.0] 2025-12-14

- [hardis:org:diagnose:legacyapi](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/legacyapi/) enhancements:
  - Detect calls to API Login to anticipate their [deprecation in Summer 27](https://help.salesforce.com/s/articleView?id=005132110&type=1)
  - Make the command more efficient when handling a high number of log files
  - Api Versions 21 to 30 are now flagged as errors.
- Add new Grafana Dashboard "Search Salesforce Org by Org Identifier"
- Fix default ConnectedApp name if it contains multiple `_`
- Fix tsconfig & vscode settings to improve VsCode performances

## [6.15.1] 2025-12-10

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Fix crash when generating documentation when a formula is just `true`
- Jira Provider: Fix label of jira server in output message when coming from config file.

## [6.15.0] 2025-12-08

- Ticketing: replace the deprecated `jira-client` dependency with the `jira.js` SDK to improve Atlassian Cloud API v3 compatibility and authentication handling.
- Node.js 20 compatibility: force `parse5@6.0.1` through Yarn resolutions to avoid the `ERR_REQUIRE_ESM` crash caused by newer jsdom transitive dependencies.
- Ticketing: while collecting Jira tickets, also capture assignee/reporter identifiers so downstream logs and notifications can surface owners.
- Add yarn.lock in the released package
- GitHub Actions: consolidate the alpha, canary, beta and release deployment workflows into a single `deploy.yml` to reduce duplication and keep security tooling aligned.

## [6.14.4] 2025-12-08

- Ignore a trivy issue located in @salesforce/cli package (will be fixed by Salesforce)

## [6.14.3] 2025-12-07

- Optimize gitlab-ci workflow for scratch orgs testing step
- Upgrade dependencies

## [6.14.2] 2025-12-03

- Add Java (JDK 11+) to Docker image to support PMD engine in Salesforce Code Analyzer

## [6.14.1] 2025-12-01

- [hardis:org:refresh:before-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/before-refresh/): Display a different message in case of empty Custom Settings or export error.
- MegaLinter config: disable CodeSpell

## [6.14.0] 2025-11-30

- Upgrade MegaLinter default config + code-analyzer.yml + updated rulesets

## [6.13.0] 2025-11-28

- New command [hardis:org:purge:profile](https://sfdx-hardis.cloudity.com/hardis/org/purge/profile/): Removes or "mutes" Permission Sets attributes from selected Salesforce Profile metadata files and redeploys the cleaned profiles to the target org.
- New command [hardis:project:clean:profiles-extract](https://sfdx-hardis.cloudity.com/hardis/project/clean/profiles-extract/)
- Adds site/ to .gitignore only in monitoring repositories

## [6.12.10] 2025-11-25

- Temporary downgrade isomorphic-dompurify package (jsdom dep not compliant with NodeJS < 20.19.5 and CodeBuilder / Agentforce Vibes is below)

## [6.12.9] 2025-11-25

- Fixes compatibility issues caused by upgrading to parse5 v8.0.0.

## [6.12.8] 2025-11-25

- Upgrade isomorphic-dompurify

## [6.12.7] 2025-11-24

- Include stack trace in warning log for Flow diff generation errors
- Upgrade dependencies

## [6.12.6] 2025-11-18

- QuickFix typo in deployment actions

## [6.12.5] 2025-11-18

- Improve JIRA authentication and display
- [hardis:project:deploy:notify](https://sfdx-hardis.cloudity.com/hardis/project/deploy/notify/): Make default org optional
- Improve pre/post deployment commands details display in PR comments

## [6.12.4] 2025-11-18

- Upgrade dependencies

## [6.12.3] 2025-11-17

- Add more logs to help investigation in case of issue
- Fix: Issue with extraCommands defined in PR description text (#1540)
- Fix: Resolve duplicate WHERE clause in bulkQueryByChunks pagination (#1539)

## [6.12.2] 2025-11-11

- Deployment Actions: When a custom username is defined, authenticate using the current Pull Request target branch, and not the origin Pull Request
- Fix detection of deployment actions during deployments

## [6.12.1] 2025-11-11

- Optimize & fix git providers integrations

## [6.12.0] 2025-11-10

- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/): If there are multiple `-` in a generated branch name , replace by single `-`, otherwise it messes with mermaid diagrams
- Update json schema to add allowFailure & runOnlyOnceByOrg
- Fix File Export SOQL with LIMIT Clause
- [hardis:org:purge:flow](https://sfdx-hardis.cloudity.com/hardis/org/purge/flow/): Do not prompt user in CI context

## [6.11.5] 2025-11-09

- Excludes training branches from merge target suggestions
- GitHub integration: Includes error stack in logs for easier debugging
- Fix display of commands in GitHub Actions logs
- Add permissions to Github deployment workflow
- Upgrade npm dependencies

## [6.11.4] 2025-11-06

- [hardis:org:test:apex](https://sfdx-hardis.cloudity.com/hardis/org/test/apex/): Fix bug when there are no Apex classes in the org
- GitHub integration: Fix way to get Pull Request number
- As SF Cli now requires NodeJs >= 24, set the same requirement to sfdx-hardis default workflows

## [6.11.3] 2025-11-04

- Handles errors from pull request commands

## [6.11.2] 2025-11-03

- Enhances storage stats with breakdown and filtering

## [6.11.1] 2025-11-02

- Fix manual checkbox display in PR comments

## [6.11.0] 2025-11-02

- New feature: [**Deployment actions**](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions/) at Pull Request level
  - Define pre-deploy and post-deploy commands to be executed during CI/CD deployments
  - Display summary in Pull Request with details of each command execution
- Update CI/CD documentation & screenshots
- Do not display generated time in JSON Schema doc

## [6.10.0] 2025-10-31

- New command [hardis:org:diagnose:storage-stats](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/storage-stats/) to analyze storage usage per object and per year of creation / last update
- Add explicit message in case of error when authenticating to Git provider API
- Allow to override SFDX_TEST_WAIT_MINUTES and SFDX_DEPLOY_WAIT_MINUTES using CI/CD variables, and set 120 minutes as default value everywhere
- Fix Validation Rules formula field in doc generation

## [6.9.0] 2025-10-23

- Bring back Microsoft Teams notifications [using Teams Workflow](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-ms-teams/)
- Update servicenow-report to add validity rows management

## [6.8.1] 2025-10-22

- Update Metadata List to use v65 one
- Update servicenow-report command to handle more use cases

## [6.8.0] 2025-10-19

- Ticketing providers: Add more variables that can be defined in .sfdx-hardis.yml
  - ticketingProvider
  - genericTicketingProviderRegex
  - genericTicketingProviderUrlBuilder
  - jiraHost
  - jiraTicketRegex

## [6.7.4] 2025-10-14

- Enhances git commit logging with file status
- Fix some grammar issues

## [6.7.3] 2025-10-13

- Handle cases where Azure DevOps is hosted on visualstudio.com
- Hide credentials from user logs when they are in remote.origin.url

## [6.7.2] 2025-10-13

- Add 2 events to come where sfdx-hardis will be demonstrated
  - DevOps Dreamin: Why you don't need Salesforce DevOps vendors
  - French Touch Dreamin: Refresh your full sandboxes without needing to reconfigure everything
- CodeBuilder: Prompt user when Git remote is not authenticated, then update Git remote URL to use token authentication

## [6.7.1] 2025-10-12

- [hardis:org:diagnose:releaseupdates](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/releaseupdates/): Add Pending in list of statuses checked by the command
- Update JSON schema to indicate useDeltaDeploymentWithDependencies is in beta
- Fix activate-decomposed documentation formatting

## [6.7.0] 2025-10-12

- New command: [hardis:project:metadata:activate-decomposed](https://sfdx-hardis.cloudity.com/hardis/project/metadata/activate-decomposed/): Activate decomposed metadata types in `sfdx-project.json` and convert existing sources.

- Improvements & Fixes

  - Cast descriptions to string before formatting to avoid rendering issues.
  - Avoid unnecessary file writes during builds to improve performance and CI speed.
  - Update JSON Schema to reflect new features and validation rules.
  - Add support for **Vector** (vector.dev) to enable ingestion by DataDog and other observability platforms.

- Integrations

  - BitBucket: show a clear message when the Pull Requests app must be installed.
  - Azure Comment Reporter: create a Work Item and attach images when an item approaches the attachments limit.

- Documentation
  - Update CI/CD documentation with the latest integration and workflow changes.
  - Update contributing documentation to include guidance for the vscode-sfdx-hardis extension.
  - Ensure docs reference the new JSON Schema and decomposed metadata command where relevant.

## [6.6.0] 2025-10-05

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Enhance beta feature **useDeltaDeploymentWithDependencies** to add more dependencies to the delta deployment package (see [related documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/#delta-with-dependencies-beta))
- Remove `dev` or `config` parts of the new git branches, as it is not relevant
- Update global variables documentation to add AI related ones
- Add more events about sfdx-hardis in the documentation
- Update CI/CD Home Page documentation

## [6.5.4] 2025-09-27

- Update installation instructions
- Update doc to explain how to remove metadatas from repository without deleting them from orgs.
- Fix: adjust LIMIT_THRESHOLD_ERROR env var + align docs threshold values

## [6.5.3] 2025-09-23

- Install Chrome in Ubuntu docker image

## [6.5.2] 2025-09-21

- Display alias in org selection

## [6.5.1] 2025-09-20

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/) enhancements:
  - Creates the 'force-app/main/default' directory if it doesn't exist before retrieving metadatas
- [hardis:org:configure:monitoring](https://sfdx-hardis.cloudity.com/hardis/org/configure/monitoring/):
  - Display the connected App XML in logs (while hiding sensitive info)
  - When production org, run the first found test class (or allow to force its selection using ENV variable `SFDX_HARDIS_TECH_DEPLOY_TEST_CLASS` )
  - Add instructions to use ghcr.io Docker image in case of rate limits reached on Docker Hub
- Handle progress component in UI when generating documentation

## [6.5.0] 2025-09-17

- Files export enhancements:
  - Resume + validate downloaded files
  - Improves API limit handling for file export/import
- When prompting for org url, allow to input just the domain (ex: `hardis-group`) and sfdx-hardis will build the rest of the url

## [6.4.4] 2025-09-16

- When prompting for org instance URL, allow to copy-paste the full URL to gain time
- [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/): Salesforce limits OAuthToken queries to 2500 results. Be sneaky to get all results :)

## [6.4.3] 2025-09-14

- [hardis:org:file:export](https://sfdx-hardis.cloudity.com/hardis/org/files/export/) and [hardis:org:file:import](https://sfdx-hardis.cloudity.com/hardis/org/files/import/):
  - Provide record Ids in the logs
- Update labels of all report files for UI buttons
- Allow to export only files of a minimum size

## [6.4.2] 2025-09-14

- Add additional dependencies in Ubuntu Dockerfile to allow mermaid-cli and chrome to run natively from the image.
- [hardis:org:file:export](https://sfdx-hardis.cloudity.com/hardis/org/files/export/) & [hardis:org:file:import](https://sfdx-hardis.cloudity.com/hardis/org/files/import/):
  - Send progress notifications to WebSocketServer
  - Improve console logs
  - Generate a CSV log file with all files
- [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/): Display manual actions file as an action link

## [6.4.1] 2025-09-10

- Allow to override Bulk API v2 settings with env variables **BULKAPIV2_POLL_INTERVAL**, **BULKAPIV2_POLL_TIMEOUT** and **BULK_QUERY_RETRY**

## [6.4.0] 2025-09-08

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): New beta feature **useDeltaDeploymentWithDependencies** to add dependencies to the delta deployment package.
- Fix npm dependencies (just in case, but the global npm packages hack has not impacted sfdx-hardis as it does not run in a browser)

## [6.3.3] 2025-09-08

- [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/)
  - Add an additional columns on OAuth Usage to:
    - Show when the connected app has been last used
    - Show which profiles are the users using the OAuth Tokens
  - Run the command in the daily monitoring

## [6.3.2] 2025-09-07

- Set initPermissionSets config prop to array of strings
- [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/): Handle case where OAuth Token App menu item is not found

## [6.3.1] 2025-09-07

- Update Grafana Home Dashboard to add Unsecure Connected Apps
- Fix Auth configuration command for Dev Hub
- Allow to use org shapes for scratch org creation with env variable **SCRATCH_ORG_SHAPE**
- Replace `my.salesforce-setup.com` by `my.salesforce.com` when prompting instance URL

## [6.3.0] 2025-09-06

- New command [hardis:org:diagnose:unsecure-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unsecure-connected-apps/) to detect Unsecured Connected Apps
- Add documentation about Packages installation
- Update Azure Pipelines integration documentation

## [6.2.1] 2025-09-04

- [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/): Always display a button to create Merge Request
- Update GitProvider to make it compliant with GitHub Enterprise hosted on ghe.com

## [6.2.0] 2025-09-01

- [hardis:org:refresh:before-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/before-refresh/)
  - Allow to download data to save before refreshing the sandbox, using SFDMU projects
  - Save Custom Settings selection in configuration
- [hardis:org:refresh:after-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/after-refresh/)
  - Restore data after refresh using saved SFDMU project data
- [hardis:org:data:export](https://sfdx-hardis.cloudity.com/hardis/org/data/export/) & [hardis:org:data:import](https://sfdx-hardis.cloudity.com/hardis/org/data/export/):
  - Add --project-name and --no-prompts arguments
  - Add more examples of commands calls
- [hardis:org:select](https://sfdx-hardis.cloudity.com/hardis/org/data/export/): Improve options to be called from VsCode-sfdx-hardis Orgs Manager LWC

## [6.1.4] 2025-08-25

- Update Integrations & DevOps Documentation
- Send message to refresh pipeline after updating package configuration

## [6.1.3] 2025-08-24

- [hardis:org:configure:auth](https://sfdx-hardis.cloudity.com/hardis/org/configure/auth/)
  - Fix issues related to VsCode background mode
  - When updating existing branch authentication, pre-select merge targets.
  - Send more information to the user about files that are created/updated

## [6.1.2] 2025-08-24

- Simplify package retrieve command
- Handle when an org is disconnected in CodeBuilder context

## [6.1.1] 2025-08-24

- Auto-detect which login type to use depending if we are in local or web context (Code Builder, CodeSpaces)
- Add documentation for Ubuntu images
- Wait for WebSocket Server to be initialized before continuing command.

## [6.1.0] 2025-08-23

- [hardis:org:refresh:before-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/before-refresh/)
  - Retrieve Certificates and other metadatas that could need to be restored
  - Retrieve Custom Settings values
- [hardis:org:refresh:after-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/after-refresh/)
  - Restore Certificates and other metadatas that could need to be restored
  - Restore Custom Settings values
  - Smart restore of SAML SSO Config by prompting the user to select a valid certificate
- Send path to command log file to WebSocketServer
- Improve startup performances by checking for sfdx-hardis upgrades every 6h and not every 15 mn!
- [hardis:org:diagnose:unused-connected-app](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unused-connected-apps/): Fix bug when not escaping App name in SOQL query
- Update banner
- New config property **manualActionsFileUrl** to indicate users where the deployment manual actions is located.

## [6.0.6 (beta)] 2025-08-17

- New command [hardis:org:refresh:before-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/before-refresh/) : Save Connected Apps before refreshing a sandbox.
- New command [hardis:org:refresh:after-refresh](https://sfdx-hardis.cloudity.com/hardis/org/refresh/after-refresh/) : Restore Connected Apps after refreshing a sandbox.
- Update JSON Schema documentation
- When authenticating to an expired org token, delete the SF Cli file that can mess with us when we refreshed a sandbox.
- Improve logs display

## [6.0.5 (beta)] 2025-08-14

- Add ENV SF_DATA_DIR to the ubuntu Dockerfile to install plugins "globally" and make the image work as non-root user

## [6.0.4 (beta)] 2025-08-14

- Immediately stop when a user cancelled a multi-questions prompts
- Add log used for background process in LWC UI
- Refactor logging methods
- Display labels of prompt answers, not technical values
- Improve naming of report files

## [6.0.3 (beta)] 2025-08-12

- [hardis:org:generate:packagexmlfull](https://sfdx-hardis.cloudity.com/hardis/org/generate/packagexmlfull/): Add --no-prompt option to directly use default org.
- [hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/):
  - Add links to create Merge Request + Display MR documentation
  - Conditionally execute CleanXML command
- Improve UX when opening sandboxes

## [6.0.2 (beta)] 2025-08-11

- Renaming "task" to "User Story" across the codebase and documentation for clarity.
- Enhancing SFDMU integration by improving UX and linking external docs.
- Improving CLI command outputs and workflows.

## [6.0.1 (beta)] 2025-08-11

- Send messages to VsCode to enhance buttons and links
- Send messages to VsCode to display tables
- Unify the way to handle table display in all commands formerly using console.table or columnify

## [6.0.0 (beta)] 2025-08-09

- Implement advanced websocket messaging for vscode sfdx-hardis LWC UI
- Refactor logging within commands for better display on vscode sfdx-hardis LWC UI
- Generate commands documentation with AI
- Refactor [hardis:org:configure:auth](https://sfdx-hardis.cloudity.com/hardis/org/configure/auth/) for better UX
- Enhance org selection prompt

## [5.45.0] 2025-07-22

- Generate ubuntu-based Docker images
  - docker.io/hardisgroupcom/sfdx-hardis-ubuntu
  - ghcr.io/hardisgroupcom/sfdx-hardis-ubuntu
- Display commands in blue for better readability on BitBucket
- Fix bug that did not replace existing comments on BitBucket
- Decrease docker images size

## [5.44.1] 2025-07-16

- [hardis:org:diagnose:audittrail](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/audittrail/):Add new ignored items in audit trail

## [5.44.0] 2025-06-29

- [hardis:project:generate:bypass](https://sfdx-hardis.cloudity.com/hardis/project/generate/bypass/): Code rework + removed global flag + Added ability to apply the bypass to VRs and Triggers
- Refactored logic to ensure preprod branches are only added if they exist, preventing null pointer exceptions.
- Upgrade npm dependencies

## [5.43.5] 2025-06-27

- Filter WorkflowFlowAutomation from org-generated package.xml (workaround attempt for <https://github.com/forcedotcom/cli/issues/3324>)

## [5.43.4] 2025-06-26

- Fix use of org API version

## [5.43.3] 2025-06-26

- [hardis:project:audit:apiversion](https://sfdx-hardis.cloudity.com/hardis/project/audit/apiversion/): Add the newApiVersion parameter to specify the target version for the upgrade.

## [5.43.2] 2025-06-25

- Update default API version to 63.0, but if --skipauth is not used, get the apiVersion of default org
- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): Automate update of sfdx-project.json and package.xml at the beginning of the command

## [5.43.1] 2025-06-24

- Refactor part of the documentation + add pages about events and videos
- Upgrade dependency @cparra/apexdocs

## [5.43.0] 2025-06-22

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) enhancements

  - Generate Apex Class relationship diagram on each apex doc page
  - Improve display of Object and Class diagrams when there are too many items

- Upgrade npm dependencies

## [5.42.0] 2025-06-18

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): CI/CD enhancements
  - Allow to activate special behaviors when words are written in Pull Request description
    - **NO_DELTA**: Even if delta deployments are activated, a deployment in mode **full** will be performed for this Pull Request
    - **PURGE_FLOW_VERSIONS**: After deployment, inactive and obsolete Flow Versions will be deleted (equivalent to command sf hardis:org:purge:flow)<br/>**Caution: This will also purge active Flow Interviews !**
    - **DESTRUCTIVE_CHANGES_AFTER_DEPLOYMENT**: If a file manifest/destructiveChanges.xml is found, it will be executed in a separate step, after the deployment of the main package
  - Use CommonPullRequestInfo strong type for better use of cross-platform PR functions
  - Manage cache to get Pull Request info to improve performances

## [5.41.0] 2025-06-15

- Factorize common prompt text into prompt variables, that can be overridable by user.
- Implement cache for prompt templates and variables to improve performances
- New command [hardis:doc:override-prompts](https://sfdx-hardis.cloudity.com/hardis/doc/override-prompts/): Create local override files for AI prompt templates that can be customized to match your organization's specific needs and terminology
- Add Github Copilot instructions

## [5.40.0] 2025-06-15

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Add Roles documentation
- Upgrade npm dependencies

## [5.39.1] 2025-06-05

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Define DO_NOT_OVERWRITE_INDEX_MD=true to avoid overwriting the index.md file in docs folder, useful if you want to keep your own index.md file.

## [5.39.0] 2025-06-05

- When in CI, by default a maximum time of 30 minutes can be used to call AI. This value can be overridden using `AI_MAX_TIMEOUT_MINUTES`.
- New documentation page with all environment variables used by sfdx-hardis

## [5.38.2] 2025-06-05

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): Do not filter standard objects if they have at least one custom field defined.
- Upgrade tar-fs to fix CVE

## [5.38.1] 2025-06-02

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Fix crash when generating Assignment Rules doc

## [5.38.0] 2025-05-27

- New command [hardis:misc:servicenow-report](https://sfdx-hardis.cloudity.com/hardis/misc/servicenow-report/) to generate reports crossing data from a Salesforce object and related entries in ServiceNow
- Automatically open Excel report files when possible (disable with env var `NO_OPEN=true`)
- Defer the `sortCrossPlatform` operation for member lists until after all elements for a specific metadata type have been collected. Sorting is now performed only once per type improving the overall performance
- Upgrade npm dependencies

## [5.37.1] 2025-05-23

- Update PROMPT_DESCRIBE_PACKAGE
- Update common instructions about prompt reply language
- Make sure that projectName is compliant with the format of an environment variable

## [5.37.0] 2025-05-22

- Generate and publish multilingual documentation from sfdx-hardis monitoring
- Update command to install mkdocs-material & dependencies to match more python installation types
- Upgrade way to call wrangler to publish to Cloudflare

## [5.36.3] 2025-05-21

- Azure CI/CD workflows: use ubuntu-latest as default image
- Fix doc overwrite in case apex docs failed
- Sort by alphabetical order, ignoring uppercase / lowercase
- Update default prompts
- Fix & delete generated files that are not compliant with Windows file system

## [5.36.2] 2025-05-19

- Do not create package files with git forbidden characters

## [5.36.1] 2025-05-18

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Display installed package metadatas as tree view

## [5.36.0] 2025-05-18

- Allow to use another org to call Agentforce, by previously connecting to an org alias TECHNICAL_ORG (to do that, just define SFDX_AUTH_URL_TECHNICAL_ORG and [hardis:auth:login](https://sfdx-hardis.cloudity.com/hardis/auth/login/) will handle the rest)

## [5.35.0] 2025-05-18

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) new features and fixes:
  - Add doc for installed packages, enhanced with LLM
  - Fix markdown returned by LLMs so it is compliant with mkdocs
  - Allow to define a property **truncateAfter** on prompts variables to avoid crashes in case value is too long
  - Authorizations doc:
    - Filter non accessible items from tree
    - Display special icons for ModifyAllData and ViewAllData items
    - Fix display of Dataspace scope
  - Allow to override text generated by LLM
  - Allow to override a full documentation page using `<!-- DO_NOT_OVERWRITE_DOC=FALSE -->`
- Upgrade dependencies

## [5.34.1] 2025-05-15

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Fix crash when there is no HTML or JS on a LWC

## [5.34.0] 2025-05-13

- [hardis:org:diagnose:audittrail](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/audittrail/): Add audit Custom Setting values updates
- Improve SOQL query functions by adding warning logs for record limits and removing redundant warning handling
- New command [hardis:misc:custom-label-translations](https://sfdx-hardis.cloudity.com/hardis/misc/custom-label-translations/): Extract selected custom labels, or of a given Lightning Web Component (LWC), from all language translation files. This command generates translation files ('\*.translation - meta.xml') for each language already retrieved in the current project, containing only the specified custom labels.

## [5.33.0] 2025-05-10

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Allow to use ollama, Anthropic and Gemini LLMs, through langchainJs
- sfdx-hardis prompt templates enhancements:
  - Add [prompt templates](https://sfdx-hardis.cloudity.com/salesforce-ai-prompts/#available-prompt-templates) in online documentation
  - Allow to locally [override prompt templates](https://sfdx-hardis.cloudity.com/salesforce-ai-prompts/#overriding-prompts) text in `config/prompt-templates/${templateName}.txt`
  - Rewrite old prompt templates
- Improve VsCode workspace configuration to avoid performance issues
- Upgrade npm dependencies

## [5.32.1] 2025-05-09

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Fix crash when assignment rule doesn't have a value

## [5.32.0] 2025-05-06

- [hardis:org:diagnose:audittrail](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/audittrail/): Flag more audit trail actions as not relevant
- CI/CD: Add FlowDefinition in default [package-no-overwrite.xml](https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/#package-no-overwritexml), as it is a deprecated metadata
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Escalation Rules AI-enhanced documentation

## [5.31.0] 2025-05-05

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): New features
  - AutoResponse rules, by @mpyvo in <https://github.com/hardisgroupcom/sfdx-hardis/pull/1199>
  - Lightning Web Components, by @tahabasri in <https://github.com/hardisgroupcom/sfdx-hardis/pull/1197>

## [5.30.0] 2025-05-04

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Generate Assignment Rules documentation
- Doc: Mention security artifacts in documentation

## [5.29.1] 2025-05-02

- [hardis:org:diagnose:audittrail](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/audittrail/): Flag more audit trail actions as not relevant
- Generate SBOM (Software Bill Of Material) from CI/CD jobs
- Expose security scan results and SBOM as artifacts on release jobs

## [5.29.0] 2025-05-02

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Generate Approval Process documentation
- Bitbucket Integration: Update default pipeline to add `clone: depth: full`
- Security: Remove markdown-toc dependency as it is not maintained anymore and contains a CVE on old lodash version
- Add documentation page about how security is handled with sfdx-hardis
- Add trivy reports in Github Actions Workflows

## [5.28.1] 2025-04-25

- [hardis:org:diagnose:audittrail](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/audittrail/) enhancements
  - Flag more audit trail actions as not relevant
  - Display related actions next to username in summary
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Reorganize documentation menus

## [5.28.0] 2025-04-23

- [hardis:lint:metadatastatus](https://sfdx-hardis.cloudity.com/hardis/lint/metadatastatus/): Detect more inactive elements that are technical debt to be cleaned
  - Approval Processes
  - Assignment Rules
  - Auto Response Rules
  - Escalation Rules
  - Forecasting Types
  - Record Types
  - Workflow Rules

## [5.27.0] 2025-04-18

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) new features
  - Generate Permission sets and Permission Set Groups documentation
  - Display Profiles & Permission Sets attributes in a tree

## [5.26.1] 2025-04-15

- Also Display JIRA and Azure Boards issue status labels in notifications
- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/) enhancements
  - Add **--start-chunk** to help solving rotten Metadata retrieve issues
  - When using **--full-apply-filters**, do not kee Custom Objects who do not have Custom Fields locally defined
  - Update package-skip-items template to add MilestoneType
  - Add troubleshooting documentation

## [5.26.0] 2025-04-11

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): Allow wildcards in package-skip-items.xml (examples: `pi__*` , `*__dlm` , or `prefix*suffix` )

## [5.25.2] 2025-04-10

- Display JIRA and Azure Boards issue status labels in Pull Request comments

## [5.25.1] 2025-04-08

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Fix typo for Object description prompt

## [5.25.0] 2025-04-06

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Add profile documentation generated by AI
- Refactor document generation code
- GitHub Integration: Use ENV variables as fallback [in case the job runner is not GitHub Actions](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-github/#using-github-integration-without-github-actions), like Codefresh

## [5.24.3] 2025-04-04

- Fix visualization of [Azure DevOps](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-azure/#azure-pull-request-notes) images by linking attachments to a generic work item.

## [5.24.2] 2025-04-02

- Upgrade npm dependencies

## [5.24.1] 2025-03-24

- Upgrade @xmlnode/xmlnode and update related code so it works with newer version
- Upgrade NPM dependencies
- Update [Contributor Guide documentation about package management](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-install-packages/)

## [5.24.0] 2025-03-21

- Flow documentation: Take in account new **Transform Element**

## [5.23.0] 2025-03-19

- Lazy loading in hooks to improve performances when other CLI plugins commands are called
- [hardis:org:file:export](https://sfdx-hardis.cloudity.com/hardis/org/files/export/): Fix 100000 characters SOQL error limit
- Upgrade npm dependencies

## [5.22.0] 2025-03-13

- [hardis:org:file:export](https://sfdx-hardis.cloudity.com/hardis/org/files/export/): Now handles to export of Attachments in addition to ContentVersions :)
- [hardis:doc:flow2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/flow2markdown/): Call AI when generating the doc of a single flow
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) Fix: delta after merge is not working as expected

## [5.21.4] 2025-03-11

- Support edge-case when package.xml is empty but destructive changes are present. (see [Github issue](https://github.com/hardisgroupcom/sfdx-hardis/issues/1093))
- Upgrade dependencies

## [5.21.3] 2025-03-01

- [hardis:org:data:export](https://sfdx-hardis.cloudity.com/hardis/org/data/export/): Fix crash when a record has more than 1000 attached documents

## [5.21.2] 2025-03-01

- [hardis:org:diagnose:unused-connected-app](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unused-connected-apps/): Fix crash when a Connected App doesn't have a CreatedBy
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Avoid crash when a lookup field does not contain referenceTo

## [5.21.1] 2025-02-27

- [hardis:org:test:apex](https://sfdx-hardis.cloudity.com/hardis/org/test/apex/) Take in account `--target-org` option
- [hardis:org:diagnose:audittrail](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/audittrail/) Fix **monitoringAllowedSectionsActions**

## [5.21.0] 2025-02-27

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Generate PDF files from markdown documentation, by @matheus-delazeri

## [5.20.0] 2025-02-22

- [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/)
  - Document properties **availableProjects** and **availableTargetBranches**
  - Allow to define **newTaskNameRegex** to enforce the naming of a new task
  - Allow to remove question about upgrading the dev sandbox is `sharedDevSandboxes: true` is set
- Fix issue with **monitoringAllowedSectionsActions** not taking in account when a section is defined as `[]` to ignore all of its member types.
- Upgrade npm dependencies

## [5.19.4] 2025-02-17

- Do not check for missing descriptions on Data Cloud & Managed package metadatas
- Doc: display where subflows are used in a new Dependencies paragraph
- mkdocs-to-cf: No need to authenticate to SF org

## [5.19.3] 2025-02-15

- Doc: Add Cloudflare setup instructions
- Doc: Reorganize Project documentation menus
- Update default workflows to handle Cloudflare variables

## [5.19.2] 2025-02-14

- [hardis:project:generate:bypass](https://sfdx-hardis.cloudity.com/hardis/project/generate/bypass/): Added necessary flags to be run from vscode sfdx-hardis extension + added skip-credits
  - Bypass generator: Create metadatas folders if not existing yet
- Change default CF policy
- Update doc to request activation of **ExperienceBundle Metadata API**

## [5.19.1] 2025-02-09

- Quickfix cf upload

## [5.19.0] 2025-02-09

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Add object model diagram in documentation
- New command [hardis:project:generate:bypass](https://sfdx-hardis.cloudity.com/hardis/project/generate/bypass/) : Generates bypass custom permissions and permission sets for specified sObjects and automations, by @Mehdi-Cloudity in <https://github.com/hardisgroupcom/sfdx-hardis/pull/1060>
- Adjusting the Grafana Configuration Variables in the Megalinter part of org-monitoring.yml, by @AhmedElAmory in <https://github.com/hardisgroupcom/sfdx-hardis/pull/1057>

## [5.18.1] 2025-02-04

- Fix typo in docUtils
- Stealth enhancements

## [5.18.0] 2025-02-03

- New command [hardis:doc:fieldusage](https://sfdx-hardis.cloudity.com/hardis/doc/fieldusage/) : generate a report with custom field's usage from metadata dependencies.

## [5.17.4] 2025-01-31

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Fixes pages menu
- Stealth feature

## [5.17.3] 2025-01-29

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Improve Apex docs markdown
- Upgrade apexdocs version
- Fix auth message when selecting default org

## [5.17.2] 2025-01-29

- [hardis:org:configure:files](https://sfdx-hardis.cloudity.com/hardis/org/configure/files/): Add examples when configuring file export format
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Avoid the command to crash if apexdocs generation fails

## [5.17.1] 2025-01-27

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Add type of Lightning Pages in tables
- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): Fix issue when there is an empty metadata type

## [5.17.0] 2025-01-26

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) enhancements:
  - Generate Apex classes documentation using `@cparra/apexdocs`, and describe them using AI if available
  - Generate Lightning Pages documentation and describe them using AI if available
  - Display error message in case of XML parsing error
  - Do not raise issues when managed items fields don't have descriptions
  - Do not raise inactive validation rule issue when the VR is from a managed package
  - Fix New JSON coverage formatter is selecting wrong JSON from sf project deploy command

## [5.16.4] 2025-01-22

- Doc: Exclude not relevant md from search
- Upgrade npm dependencies
- Add more logs to login command

## [5.16.3] 2025-01-22

- Do not post comments with Flows if there is no real differences
- Truncate the number of flows git diff displayed in Pull Request comments to 30 (override the number using MAX_FLOW_DIFF_TO_SHOW )
- Keep history link in main flow doc if available and history not recalculated
- Remove Flows History mkdocs menu if present from an old sfdx-hardis doc generation
- QuickFix AI Generated Summary text in PRs

## [5.16.2] 2025-01-21

- Strip XML to save prompts tokens
- Fix issue when parsing CustomObject metadata
- Install latest version of plugin @salesforce/plugin-deploy-retrieve in Dockerfile to avoid the bug of its current version
- Fix: Do not recalculate Flow History doc if flow has not been updated
- Skip Data Cloud objects from documentation (enforce using variable INCLUDE_DATA_CLOUD_DOC=true)

## [5.16.1] 2025-01-19

- AI Cache results enhancements
  - Normalize strings before creating fingerprint to handle multiple platforms
  - Delete unused cache files
- Fix variables mismatch when calling `generateFlowMarkdownFile`

## [5.16.0] 2025-01-19

- New AI Provider: Agentforce
- Create Objects AI-powered documentation
  - Summary
  - Relationships with other objects
  - Fields
  - Validation rules
  - Related flows
- Handle prompts multilingualism (ex: `PROMPTS_LANGUAGE=fr`)
- Handle prompts cache to save tokens
- Add `SFDX_DISABLE_FLOW_DIFF: false` in default CI/CD pipelines (must be set to true during CI/CD setup)
- Enhance branches & orgs CI/CD strategy mermaid diagram
- Improve performances by using `GLOB_IGNORE_PATTERNS` for all calls to glob

## [5.15.5] 2025-01-16

- Flow Visual Diff enhancements
  - Display full node fields table when it contains updated elements
  - Fix removed long links
  - Handle cases where Flow has been added or deleted
- Update [hardis:project:deploy:notify](https://sfdx-hardis.cloudity.com/hardis/project/deploy/notify/) documentation

## [5.15.4] 2025-01-15

- Allow to disable calls to AI prompts API using DISABLE_AI=true
- Implement AI cache to save calls to AI prompts API (can be disabled using IGNORE_AI_CACHE)

## [5.15.3] 2025-01-14

- [hardis:project:generate:flow-git-diff](https://sfdx-hardis.cloudity.com/hardis/project/generate/flow-git-diff/) New parameters --commit-before and --commit-after
- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Filter flows from managed packages
- Display number of AI prompts API calls at the end of a command

## [5.15.2] 2025-01-13

- Add AI security considerations in documentation
- Do not prompt for AI API TOKEN
- Do not crash in case of AI call failure

## [5.15.1] 2025-01-12

- Improve prompt templates

## [5.15.0] 2025-01-12

- Allow to call AI to describe flows in documentation
- Allow to call AI to describe differences between 2 flow versions in a pull request comment
- [Ai Provider](https://sfdx-hardis.cloudity.com/salesforce-ai-setup/) enhancements
  - Change default model from gpt-4o to gpt-4o-mini
  - Prompt templates factory, with capability to override default prompt with ENV variable
  - Translate prompts in french
- Add dotenv to allow to define secrets variables in a local `.env` file (never commit it !)
- Add more ways to call python depending on the installation

## [5.14.3] 2025-01-10

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) Fix crash when deployment is ok

## [5.14.2] 2025-01-10

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) Fix parsing error in case it is UNKNOWN_ERROR
- Fix error `str.replace is not a function`

## [5.14.1] 2025-01-09

- Generate a file **hardis-report/apex-coverage-results.json** with Apex code coverage details for the following commands:
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/) (only if `COVERAGE_FORMATTER_JSON=true` environment variable is defined)
  - [hardis:org:test:apex](https://sfdx-hardis.cloudity.com/hardis/org/test/apex/) (always)
  - [SF Cli deployment wrapper commands](https://sfdx-hardis.cloudity.com/salesforce-deployment-assistant-setup/#using-custom-cicd-pipeline)
- Do not display command output if execCommand has been called with `output: false`

## [5.14.0] 2025-01-09

- Add ability to replace ApiVersion on specific Metadata Types file using `sf hardis:project:audit:apiversion`
- Add parameters `fix` and `metadatatype` on `sf hardis:project:audit:apiversion`
- Fix build of formula markdown when generating a Flow Visual Documentation

## [5.13.3] 2025-01-08

- Update default JIRA Regex to catch tickets when there is an number in the project name

## [5.13.2] 2025-01-07

- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Fix parsing when deployment failure is related to Apex code coverage
- Flow doc fix: add description for constants, variables, text template & formulas
- Flow parsing: Fix error when there is only one formula

## [5.13.1] 2025-01-07

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) Display a screen emoji in documentation flows table when they are not tied to an Object
- [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/doc/project/deploy/smart/): Shorten log lines when there is a too big JSON, by removing info not relevant for display, like unchanged files or test classes results.

## [5.13.0] 2025-01-05

- [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) Add branch & orgs strategy MermaidJS diagram in documentation

## [5.12.0] 2025-01-04

- New command [hardis:doc:mkdocs-to-salesforce](https://sfdx-hardis.cloudity.com/hardis/doc/mkdocs-to-salesforce/) to generate static HTML doc and host it in a Static Resource and a VisualForce page
- Remove hyperlinks from MermaidJs on Pull Request comments, to improve display on GitHub & Gitlab
- Upgrade base image to python:3.12.8-alpine3.20, so mkdocs can be installed and run if necessary
- Add links in package.xml Markdown documentation

## [5.11.0] 2025-01-03

- Visual flow management, using MermaidJs

  - [hardis:doc:project2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/): Add a markdown file for each Flow
    - If unable to run mermaid-cli, store markdown with mermaidJs diagram content anyway (can happen from Monitoring Backup Command)
    - When called from Monitoring ([hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/)), generate Flow documentation only if it has been updated
  - [hardis:doc:flow2markdown](https://sfdx-hardis.cloudity.com/hardis/doc/flow2markdown/): Generate the markdown documentation of a single flow (available from VsCode extension)
  - [hardis:project:generate:flow-git-diff](https://sfdx-hardis.cloudity.com/hardis/project/generate/flow-git-diff/): Generate the visual git diff for a single flow (available from VsCode extension)
  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Add visual git diff for flows updated by a Pull Request
  - Flow Visual Git diff also added to [standard SF Cli commands wrappers](https://sfdx-hardis.cloudity.com/salesforce-deployment-assistant-setup/#using-custom-cicd-pipeline)

- New command [hardis:project:deploy:notify](https://sfdx-hardis.cloudity.com/hardis/project/deploy/notify/) to send Pull Request comments (with Flow Visual Git Diff) and Slack / Teams notifications even if you are not using a sfdx-hardis command to check or process a deployment.

- Command updates

  - [hardis:project:deploy:smart](https://sfdx-hardis.cloudity.com/hardis/project/deploy/smart/): Refactor deployment errors parsing: use JSON output instead of text output
  - [hardis:org:test:apex](https://sfdx-hardis.cloudity.com/hardis/org/test/apex/): Display the number of failed tests in messages and notifications
  - [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/):
    - New option **--exclude-namespaces** that can be used with **--full** option
    - New option **--full-apply-filters** that can be used with **--full** option to apply filters anyway

- Core enhancements & fixes

  - Obfuscate some data from text log files
  - Kill some exit handlers in case they are making the app crash after a throw SfError
  - Trigger notifications during the command execution, not after
  - Do not display warning in case no notification has been configured in case we are running locally
  - Fix Individual deployment tips markdown docs by adding quotes to YML properties
  - Fix init sfdx-hardis project commands and docs
  - Display warning message in case package.xml has wrong format
  - Allow to override package-no-overwrite from a branch .sfdx-hardis.yml config file
  - Using target_branch for Jira labels when isDeployBeforeMerge flag is true

- Doc
  - Update Microsoft Teams notifications integration User Guide
  - Add troubleshooting section in Email integration User Guide

## [5.10.1] 2024-12-12

- Fix sfdx-hardis docker image build by adding coreutils in dependencies

## [5.10.0] 2024-12-12

- Update Docker base image to alpine to 3.21

## [5.9.3] 2024-12-12

- [hardis:org:data:import](https://sfdx-hardis.cloudity.com/hardis/org/data/import/): Allow to run the command in production using, by either:
  - Define **sfdmuCanModify** in your .sfdx-hardis.yml config file. (Example: `sfdmuCanModify: prod-instance.my.salesforce.com`)
  - Define an environment variable SFDMU_CAN_MODIFY. (Example: `SFDMU_CAN_MODIFY=prod-instance.my.salesforce.com`)

## [5.9.2] 2024-12-10

- Fallback message in case sfdx-hardis is not able to parse newest SF CLI errors format.

## [5.9.1] 2024-12-09

- Fix issue that generates valid Pull Request comment whereas there is 1 error
- Add TS test case
- Upgrade NPM dependencies

## [5.9.0] 2024-12-02

- [hardis:org:monitor:backup](https://sfdx-hardis.cloudity.com/hardis/org/monitor/backup/): New mode **--full**, much slower than default filtered one, but that can retrieve ALL metadatas of an org

## [5.8.1] 2024-11-26

- Fix [hardis:org:diagnose:unused-apex-classes](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unused-apex-classes/): Use .cls file, not cls-meta.xml file to get creation date from git

## [5.8.0] 2024-11-25

- New monitoring command [hardis:org:diagnose:unused-connected-apps](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/unused-connected-apps/) to detect Connected Apps that are not used anymore and might be disabled or deleted.

## [5.7.2] 2024-11-25

- Fix issue with auth just before running a command (ask to run again the same command meanwhile we find a way to avoid that using SF CLI architecture)

## [5.7.1] 2024-11-22

- In case a prompt is requested during CI and makes a command fail, display the content of the prompt

## [5.7.0] 2024-11-22

- New command **hardis:git:pull-requests:extract**: Extract Pull Requests from Git Server into CSV/XLS (Azure only for now)
- Fix bug when scratch org username is > 80 chars
- Make markdown-links-check not blocking by default in MegaLinter base config
- Make yamllint not blocking by default in MegaLinter base config

## [5.6.3] 2024-11-17

- MegaLinter config: disable APPLY_FIXES by default
- Upgrade npm dependencies

## [5.6.2] 2024-11-12

- hardis:org:diagnose:unused-apex-classes
  - Display class created by and created name MIN(date from org,date from git)
  - Replace errors by warnings, and add a message so users double-check before removing a class
  - Reorder console log
- Remove unused code from MetadataUtils class

## [5.6.1] 2024-11-11

- Fix hardis:org:user:activateinvalid interactive mode
- Update Dockerfile email address
- Upgrade default Grafana Dashboards to add Unused Apex Classes indicator
- Update hardis:org:diagnose:unused-apex-classes and hardis:doc:packagexml2markdown documentation

## [5.6.0] 2024-11-09

- New command hardis:org:diagnose:unused-apex-classes, to detect Apex classes (Batch,Queueable,Schedulable) that has not been called for more than 365 days, that might be deleted to improve apex tests performances
- hardis:doc:project2markdown: Update documentation
- Polish CI/CD home doc
- Refactor the build of [hardis:org:monitor:all](https://sfdx-hardis.cloudity.com/hardis/org/monitor/all/) documentation
- Fix issue with ToolingApi calls: handle paginated results instead of only the first 200 records.

## [5.5.0] 2024-11-03

- hardis:doc:packagexml2markdown: Generate markdown documentation from a package.xml file
- hardis:doc:project2markdown: Generate markdown documentation from any SFDX project (CI/CD, monitoring, projects not using sfdx-hardis...) in `docs` folder and add a link in README.md if existing.
- hardis:org:monitor:backup: Call hardis:doc:project2markdown after backup
- hardis:org:retrieve:packageconfig: Ignore standard Salesforce packages
- Update CI/CD home documentation

## [5.4.1] 2024-11-02

- hardis:org:multi-org-query enhancements
  - Improve documentation
  - Allow to use --query-template as option to use one of the predefined templates via command line
  - Handle errors if issues when the command is called via a CI/CD job
- Upgrade dependencies

## [5.4.0] 2024-11-02

- New command hardis:org:multi-org-query allowing to execute a SOQL Bulk Query in multiple orgs and aggregate the results in a single CSV / XLS report
- New command hardis:org:community:update to Activate / Deactivate communities from command line

## [5.3.0] 2024-10-24

- Update default Monitoring workflow for GitHub
- Refactor file download code
  - Display progress
  - Better error handling
- hardis:org:diagnose:legacyapi: Fix issue with big log files: Use stream to parse CSV and perform checks
- Update default API version toto 62.0 (Winter 25 release)

## [5.2.4] 2024-10-21

- Fix hardis:org:fix:listviewmine: Use chrome-launcher to find chrome executable to use with puppeteer-core
- Remove keyv dependency

## [5.2.3] 2024-10-19

- Change default `.mega-linter.yml` config
- Display number of package.xml items before or after retrieving them
- Doc: Update youtube preview images

## [5.2.2] 2024-10-14

- Fix doubling -d option in hardis:scratch:create

## [5.2.1] 2024-10-14

- 2 hardis commands: rename `-d` into something else when the short option was available twice on the same command

## [5.2.0] 2024-10-14

- Improve [BUILD & RUN documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-hotfixes/)
- 21 hardis commands: rename `-o` short into `-f` when possible, or other short letter, to avoid collision with `-o` (`--target-org`) option
- Fix GitHub Org Monitoring workflow (remove push event + fix command typo)

## [5.1.0] 2024-10-11

- hardis:project:deploy:smart: Fix to adapt stdout checks to output of `sf project deploy start` in case code coverage is ignored
- hardis:org:monitor:backup: Allow spaces in folders
- Remove pubsub from default .forceignore
- Change default deployment waiting time from 60mn to 120mn
- Display explicit warning message before ConnectedApp deployment so users don't forget to manually create the connected app with the certificate

## [5.0.10] 2024-10-03

- hardis:project:deploy:smart : Fix parsing of error strings
- hardis:project:deploy:smart : Fix markdown display on PR summary

## [5.0.9] 2024-10-03

- Fix link to tip doc from Pull Request / Merge Request comments
- Fixing small issues with creating scratch org and scratch org pool

## [5.0.8] 2024-10-01

- Monitoring config: Fix way to define how to upload connected app
- New deployment tip: Couldn't retrieve or load information on the field
- Fix parsing of errors when they are unknown
- Fix SEO info in deployment tips documentation

## [5.0.7] 2024-09-25

- hardis:org:monitoring:backup : fix issue when metadata type is unknown

## [5.0.6] 2024-09-25

- Allow to purge flows & flow interviews using `--no-prompt` option
- Fix duplicate `-f` short option by replacing `delete-flow-interviews` short by `-w`

## [5.0.5] 2024-09-24

- When git add / stash failure, display a message explaining to run `git config --system core.longpaths true` to solve the issue.
- Improve test classes errors collection during deployment check
- Display the number of elements deployed within a package.xml

## [5.0.4] 2024-09-24

- Fix errors collection during deployment check
- Display in deployment check summary when **useSmartDeploymentTests** has been activated
- Do not send coverage formatters options when test level is NoTestRun

## [5.0.3] 2024-09-23

- Add --ignore-conflicts to smartDeploy

## [5.0.2] 2024-09-23

- Always use `project deploy start --dry-run` for deployment validation, until command `project deploy validate` works with --ignore-warnings & NoTestRun

## [5.0.0] 2024-09-23

### Refactoring explanations

The future [deprecation of sfdx force:source:\*\* commands on 6 november](https://github.com/forcedotcom/cli/issues/2974) finally convinced us to switch everything from SFDX core to SF CLI core. (otherwise existing CI/CD pipelines would not work anymore from this date !)

Therefore, sfdx-hardis required a complete refactoring as described below, but this won't impact existing CI/CD and Monitoring pipelines.

We made many tests but risk zero do not exist, so if you see any bug, please report them ASAP and we'll solve them quickly :)

### Major changes

- Migrate plugin from SFDX plugin core to SF Cli Plugin core

  - [Convert commands code from SfdxCommand base to SfCommand base](https://github.com/salesforcecli/cli/wiki/Migrate-Plugins-Built-for-sfdx)
  - Migrate internal Bulk Api calls from Bulk API v1 to Bulk API v2
  - Upgrade all npm dependencies to their latest version (more secured)

- Change background calls to legacy sfdx commands to call their SF Cli replacements

  - `sfdx force:mdapi:convert` -> `sf project convert mdapi`
  - `sfdx force:mdapi:deploy` -> `sf project deploy start --metadata-dir`
  - `sfdx force:source:retrieve` -> `sf project retrieve start`
  - `sfdx force:source:deploy` -> `sf project deploy start`
  - `sfdx force:source:pull` -> `sf project retrieve start`
  - `sfdx force:source:push` -> `sf project deploy start`
  - `sfdx force:source:tracking:clear` -> `sf project delete tracking`
  - `sfdx force:source:manifest:create` -> `sf project generate manifest`
  - `sfdx sgd:source:delta` -> `sf sgd:source:delta`
  - `sfdx force:org:create` -> `sf org create sandbox` | `sf org create scratch`
  - `sfdx force:org:list` -> `sf org list`
  - `sfdx force:org:delete` -> `sf org delete scratch`
  - `sfdx config:get` -> `sf config get`
  - `sfdx config:set` -> `sf config set`
  - `sfdx auth:web:login` -> `sf org login web`
  - `sfdx auth:jwt:grant` -> `sf org login jwt`
  - `sfdx auth:sfdxurl:store` -> `sf org login sfdx-url`
  - `sfdx org:login:device` -> `sf org login device`
  - `sfdx force:data:record:get` -> `sf data get record`
  - `sfdx force:data:record:update` -> `sf data update record`
  - `sfdx force:data:soql:query` -> `sf data query`
  - `sfdx force:data:bulk:delete` -> `sf data delete bulk`
  - `sfdx alias:list` -> `sf alias list`
  - `sfdx alias:set` -> `sf alias set`
  - `sfdx force:apex:test:run` -> `sf apex run test`
  - `sfdx force:apex:execute` -> `sf apex run`
  - `sfdx force:package:create` -> `sf package create`
  - `sfdx force:package:version:create` -> `sf package version create`
  - `sfdx force:package:version:delete` -> `sf package version delete`
  - `sfdx force:package:version:list` -> `sf package version list`
  - `sfdx force:package:version:promote` -> `sf package version promote`
  - `sfdx force:package:installed:list` -> `sf package installed`
  - `sfdx force:package:install` -> `sf package install`
  - `sfdx force:user:password:generate` -> `sf org generate password`
  - `sfdx force:user:permset:assign` -> `sf org assign permset`
  - `sfdx hardis:_` -> `sf hardis:_`

- New wrappers commands for SF Cli deployment commands
  - `sf hardis project deploy validate` -> Wraps `sf project deploy validate`
  - `sf hardis project deploy quick` -> Wraps `sf project deploy quick`
  - `sf hardis project deploy start` -> Wraps `sf project deploy start`

### New Features / Enhancements

- **hardis:project:deploy:smart**
  - New feature **useSmartDeploymentTests**: Improve performances by not running test classes when delta deployment contain only non impacting metadatas, and target org is not production
  - Rename command **hardis:project:deploy:source:dx** into **hardis:project:deploy:smart** (previous command alias remains, no need to update your pipelines !)
- **commandsPreDeploy** and **commandsPostDeploy**
  - New option **context** for a command, defining when it is run and when it is not: **all** (default), **check-deployment-only** or **process-deployment-only**
  - New option **runOnlyOnceByOrg**: If set to `true`, the command will be run only one time per org. A record of SfdxHardisTrace\_\_c is stored to make that possible (it needs to be existing in target org)
- New commands
  - **hardis:project:deploy:simulate** to validate the deployment of a single metadata (used by VsCode extension)
  - **hardis:org:diagnose:releaseupdates** to check for org Release Updates from Monitoring or locally
  - **hardis:misc:purge-references** to partially automate the cleaning of related dependencies when you need to delete a field, or change its type (for example from master detail to lookup)
  - **hardis:project:clean:sensitive-metadatas** to mask sensitive metadatas from git repo (ex: Certificate content)
- **hardis:work:save** and **hardis:project:deploy:sources:dx**: Improve runtime performances thanks to internalization of sfdx-essentials commands
- **hardis:work:new**
  - Allow to add labels in property `availableTargetBranches`, using a comma. For examples, `- integration,Choose this branch if you are on the BUILD side of the project !`
  - Add current default org in the choices when prompting which org to use
- **hardis:project:new**
  - Initialize autoCleanTypes with **destructivechanges**, **flowPositions** and **minimizeProfiles**
  - Initialize package-no-overwrite.xml with Certificate metadata. (certificates must be uploaded manually)
- **hardis:org:files:export**: Improve display with spinner
- **hardis:org:purge:flow**: If FlowInterview records are preventing Flow Versions to be deleted, prompt user to delete Flow Interviews before trying again to delete Flow Versions
- **hardis:project:generate:gitdelta**: Add option to generate package.xml related to a single commit
- **hardis:org:data:delete**: Check for property "runnableInProduction" in export.json before running deletion in production org.
- **hardis:org:diagnose:audittrail**: Add new filtered actions
  - Customer Portal: createdcustomersuccessuser
- Authentication: do not use alias MY_ORG anymore + do not update local user config if no values to replace.
- When selecting an org, make sure it is still connected. If not, open browser so the user can authenticate again.
- Update sfdx-hardis Grafana Dashboards to import in your Grafana Cloud
  - SF Instance name
  - Next platform upgrade
  - Release Updates to check
  - Installed packages
  - Org licenses
- AI Deployment assistant
  - Add error `Change Matching Rule`
- Git Providers
  - On Pull Requests / Merge Requests comments, add hyperlinks to errors documentation URL

### Fixes

- Avoid error when removing obsolete flows (workaround using SF CLI if tooling api connection fails). Fixes [#662](https://github.com/hardisgroupcom/sfdx-hardis/issues/662)
- Improve Slack/Teams notifications display
- Display explicit error message in case a password is required to install a managed package.

### Documentation

- Reorganize README content
  - Add link to Dreamforce 24 session
- Deployment assistant: Improve documentation by adding examples of errors, and a standalone page for each tip
- Factorize the definition of DOC_ROOT_URL <https://sfdx-hardis.cloudity.com>

### Deprecations

- Deprecate wrapper commands matching sfdx commands that will be removed. All replaced by sf hardis deploy start

  - `sfdx hardis:source:push`
  - `sfdx hardis:source:deploy`
  - `sfdx hardis:mdapi:retrieve`
  - `sfdx hardis:mdapi:deploy`

- Deprecate `hardis:deploy:sources:metadata` as nobody uses metadata format anymore

### Removals

- Replace puppeteer by puppeteer-core: it means that if you use a command requiring puppeteer, please make sure to have a Chrome available in your environment (already integrated within the Docker image)

- Get rid of [sfdx-essentials](https://github.com/nvuillam/sfdx-essentials) plugin dependency by internalizing its used commands

  - `sf hardis:packagexml:append`
  - `sf hardis:packagexml:remove`
  - `sf hardis:project:clean:filter-xml-content`

- Remove npm dependencies (some of them not maintained anymore)

  - @adobe/node-fetch-retry
  - @amplitude/node
  - @keyv/redis
  - @oclif/command
  - @oclif/config
  - @oclif/errors
  - @salesforce/command
  - @salesforce/ts-types
  - find-package-json
  - node-fetch

- Remove not used keyValueStores to keep only Salesforce one

## [4.53.0] 2024-08-20

- Upgrade workflows to Node 20 (fixes <https://github.com/hardisgroupcom/sfdx-hardis/issues/668>)
- Simplify login prompts messages (fixes <https://github.com/hardisgroupcom/sfdx-hardis/issues/667>)
- Upgrade to MegaLinter v8 (own workflows + template workflows)
- Update monitoring commands documentation
- Upgrade npm dependencies
  - axios
  - inquirer
  - moment
  - open
  - ora
  - @supercharge/promise-pool
  - remove strip-ansi dependency to build local function

## [4.52.0] 2024-08-02

- **Minimum Node version is now 20**
- hardis:work:save : Improve performances when cleaning project files
- Update Pipelines to add NOTIF_EMAIL_ADDRESS where it was missing
- Remove MS_TEAMS_WEBHOOK_URL from all pipelines as MsTeamsProvider is deprecated (use EmailProvider instead)
- Remove some useless code in EmailProvider
- Replace glob-promise by glob package

## [4.51.0] 2024-08-01

- Deprecate Microsoft Teams Web Hooks notifications
  - Must be replaced by [Email Notifications](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-email/) using the Ms Teams Channel email.
- Handle bug when a branch .sfdx-hardis.yml config file is empty
- Upgrade default API version to 61
- Additional log when generating manifest package.xml from org
- Add error tip: Network issue (ECONNABORTED, ECONNRESET)

## [4.50.1] 2024-07-29

- Fix report file name of [hardis:org:monitor:limits](https://sfdx-hardis.cloudity.com/hardis/org/monitor/limits/)
- Fix crash when GitProvider has been wrongly configured, and display information message

## [4.50.0] 2024-07-29

- Add message in case of deployment check passing thanks to `testCoverageNotBlocking: true`
- [hardis:org:diagnose:legacyapi](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/legacyapi/) : Fix display error declared in bug [#652](https://github.com/hardisgroupcom/sfdx-hardis/issues/652)
- Run legacy api detection daily with monitoring, as logs remain only 24h

## [4.49.1] 2024-07-27

- Fix 4.49.0 (deployment error handler bug)

## [4.49.0] 2024-07-27

- New command **hardis:org:diagnose:instanceupgrade** to get information about Org, its Salesforce instance and its next Platform Upgrade date. Sends notifications to Grafana if activated.
- Refactor Monitoring checks documentation
- [hardis:project:deploy:sources:dx](https://sfdx-hardis.cloudity.com/hardis/project/deploy/sources/dx/): After a failed Quick Deploy, use run with NoTestRun to improve perfs as we had previously succeeded to simulate the deployment

## [4.48.1] 2024-07-26

- [hardis:project:deploy:sources:dx](https://sfdx-hardis.cloudity.com/hardis/project/deploy/sources/dx/): Fix issue with **testCoverageNotBlocking**

## [4.48.0] 2024-07-26

- [hardis:project:deploy:sources:dx](https://sfdx-hardis.cloudity.com/hardis/project/deploy/sources/dx/): Allow new mode for running test during deployments: **RunRepositoryTestsExceptSeeAllData** (⚠️ Use with caution !)

## [4.47.0] 2024-07-22

- Update emojis in prompts to make them more visible
- Replace `sfdx force:org:open` by `sf org open`

## [4.46.0] 2024-07-18

- Allow **hardis:project:deploy:source:dx** notifications to work if the deployment is performed before the Pull Request is merged (see [Exotic Use Case](https://github.com/hardisgroupcom/sfdx-hardis/issues/637#issuecomment-2230798904))
  - Activate such mode with variable **SFDX_HARDIS_DEPLOY_BEFORE_MERGE**
- Add link to [Conga Article](https://medium.com/@nicolasvuillamy/how-to-deploy-conga-composer-configuration-using-salesforce-cli-plugins-c2899641f36b)
- Add Conga article in README list of articles

## [4.45.0] 2024-07-14

- New command **hardis:org:files:import** to import files exported using **hardis:org:files:export**
- Template management for SFDMU & files import/export
- Update JSON schema to add `v60` in autoCleanTypes

## [4.44.3] 2024-07-12

- Set **GITLAB_API_REJECT_UNAUTHORIZED=false** to avoid SSH rejections from Gitlab API

## [4.44.2] 2024-07-09

- New config **skipCodeCoverage**, to use only in branch scoped config to not check for code coverage (Use with caution because won't work when deploying to production !)

## [4.44.1] 2024-07-08

- QuickFix testlevel default value

## [4.44.0] 2024-07-08

- New JSON schema properties, to use ONLY on branch scoped config and with caution !
  - `testLevel`, to override the test level, with `RunRepositoryTests` for example
  - `runtests`, to override the list of tests to run, with `^(?!FLI|MyPrefix).*` for example
  - `testCoverageNotBlocking` , to make code coverage not blocking on a branch
- Take in account `testCoverageNotBlocking` in deployment checks and PR summaries

## [4.43.0] 2024-07-06

- hardis:work:save : Update prompt messages
- Remove direct URL to target org in case of deployment failure
- AI Deployment Assistant: Fix identification of error messages
- Add deployment tip "Condition missing reference"

## [4.42.0] 2024-07-02

- hardis:project:deploy:sources:dx : If **testlevel=RunRepositoryTests**, option **runtests** can contain a regular expression to keep only class names matching it. If not set, it will run all test classes found in the repo
- Reduce size of README
- Update documentation about Authentication & Security
- Add missing variables in workflows

## [4.41.0] 2024-06-29

- [**AI Deployment Assistant**](https://sfdx-hardis.cloudity.com/salesforce-deployment-assistant-home/): Integrate with OpenAI ChatGPT to find solutions to deployment issues
- Monitoring: Default 120mn timeout in Azure Workflow
- Backup: Replace colon in package file name
- New command [**hardis:project:fix:profiletabs**](https://sfdx-hardis.cloudity.com/hardis/project/fix/profiletabs/) to add / hide tabs directly in XML when such info is not retrieved by Salesforce CLI

## [4.40.2] 2024-06-18

- hardis:org:diagnose:audittrail: Define new not suspect actions
  - Currency
    - updateddatedexchrate
  - Custom App Licenses
    - addeduserpackagelicense
    - granteduserpackagelicense
  - Manage Users
    - unfrozeuser
  - Mobile Administration
    - assigneduserstomobileconfig
- hardis:org:monitor:all: Define relevant items as weekly, not daily

## [4.40.1] 2024-06-17

- hardis:project:clean:minimizeprofiles: Allow to skip profiles refactoring using .sfdx-hardis.yml property **skipMinimizeProfiles** (can be useful for Experience Cloud profiles)

## [4.40.0] 2024-06-13

- Deployment tips: add missingDataCategoryGroup (no DataCategoryGroup named...)
- handle **commandsPreDeploy** and **commandPostDeploy** to run custom command before and after deployments
  - If the commands are not the same depending on the target org, you can define them into config/branches/.sfdx-hardis-BRANCHNAME.yml instead of root config/.sfdx-hardis.yml

Example:

```yaml
commandsPreDeploy:
  - id: knowledgeUnassign
    label: Remove KnowledgeUser right to the user who has it
    command: sf data update record --sobject User --where "UserPermissionsKnowledgeUser='true'" --values "UserPermissionsKnowledgeUser='false'" --json
  - id: knowledgeAssign
    label: Assign Knowledge user to the deployment user
    command: sf data update record --sobject User --where "Username='deploy.github@myclient.com'" --values "UserPermissionsKnowledgeUser='true'" --json
commandsPostDeploy:
  - id: knowledgeUnassign
    label: Remove KnowledgeUser right to the user who has it
    command: sf data update record --sobject User --where "UserPermissionsKnowledgeUser='true'" --values "UserPermissionsKnowledgeUser='false'" --json
  - id: knowledgeAssign
    label: Assign Knowledge user to the deployment user
    command: sf data update record --sobject User --where "Username='admin.user@myclient.com'" --values "UserPermissionsKnowledgeUser='true'" --json
```

## [4.39.0] 2024-06-13

- hardis:clean:references: new option **v60**
  - Remove v61 userPermissions that do not exist in v60

## [4.38.2] 2024-06-06

- Fix npm packages installation for GitHub monitoring to avoid random failures
- Add \_notifKey in Grafana notifications to be able to build unique alerts

## [4.38.1] 2024-06-04

- Add installed packages in monitoring backup logs

## [4.38.0] 2024-06-03

- New command **hardis:org:diagnose:licenses** to send used licenses to monitoring logs like Grafana
- **hardis:org:diagnose:audittrail**: Exclude some Add / Remove users from a Territory events from Suspect Audit Trail actions
- **hardis:org:diagnose:unusedusers**: Fix metric name for ActiveUsers

## [4.37.5] 2024-05-31

- **hardis:org:purge:flow**: Bulkify Flow deletion to improve performances

## [4.37.4] 2024-05-28

- Fix pipeline and instructions for Monitoring using GitHub Actions

## [4.37.3] 2024-05-28

- Revert to previous dashboards version to avoid issues with use of panel
- Add debug capabilities for advanced cases (call with DEBUG=sfdxhardis)

## [4.37.2] 2024-05-27

- Half-automate the retrieve of default Grafana Dashboards
- Fix ticketing collection on PR with GitHub integration
- Fix monitoring bitbucket pipeline so the git pull works

## [4.37.1] 2024-05-26

- Truncate logs sent to Grafana Loki in case they are too big, to avoid they are not taken in account
  - Default truncate size: 500
- Add **flowPositions** in .sfdx-hardis.yml JSON Schema
- Add Grafana Cloud setup tutorial

## [4.37.0] 2024-05-21

- New command **hardis:project:clean:flowpositions** to replace positions by 0 on AutoLayout Flows, in order to diminish conflicts
  - Can be automated at each **hardis:work:save** if `flowPositions` added in .sfdx-hardis.yml **autoCleanTypes** property

## [4.36.0] 2024-05-19

- Update **hardis:org:diagnose:unusedusers** so it can also extract active users on a time period, thanks to option --returnactiveusers
- Add ACTIVE_USERS in weekly monitoring jobs
- Add JIRA variables to GitHub Workflows

## [4.35.2] 2024-05-15

- Update monitoring default Gitlab, Azure & GitHub Workflows

## [4.35.1] 2024-05-14

- Fix unused users notification identifier

## [4.35.0] 2024-05-14

- New command **sfdx hardis:org:diagnose:unusedusers** to find users that don't use their license !

## [4.34.1] 2024-05-13

- Notifications org identifier: replace dot by \_\_ to avoid mess with Grafana label filters

## [4.34.0] 2024-05-12

- NotifProvider
  - Updates to also send metrics to Prometheus
  - NOTIFICATIONS_DISABLE is now not applicable to ApiProvider who always sends notifs

## [4.33.2] 2024-05-06

- hardis:org:test:apex : Always send coverageValue, coverageTarget and the list of failing classes to API logs

## [4.33.1] 2024-05-05

- Api logs enhancements:
  - Add severity and severityIcon in all log elements details
  - Add dateTime property (ISO format) in all API logs
- Remove deprecated way to call MsTeams notifications
- hardis:org:monitor:limits : Fix bug when some values are not returned

## [4.33.0] 2024-05-04

- New notifications provider: **ApiProvider (beta)**, that allows to send notifications via HTTP/JSON to remote endpoints, like Grafana Loki, but also any custom one
- New notification severity level: **log**, to send notifications via ApiProvider even when there is no detected issue
- Update all existing notifications to add detailed log lines and additional log data
- hardis:org:diagnose:audittrail: Fix lastndays not taken in account in some contexts
- Complete refactoring of hardis:org:test:apex (same behavior but much organized code)
- Notifications: Display success logs in blue
- New monitoring command: **sfdx hardis:org:monitor:limits** to alert in case org limits are over 50% or 75% usage
- Fix gitlab-ci-config.yml: More restrictive regex for deployment branches

## [4.32.2] 2024-05-01

- Fix GitHub Actions check deploy workflow

## [4.32.1] 2024-04-30

- hardis:work:new : Replace all non alphanumeric characters in new git branch name

## [4.32.0] 2024-04-24

- Enhance [BitBucket Integration](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-bitbucket/), by @Alainbates in <https://github.com/hardisgroupcom/sfdx-hardis/pull/584>

  - Deployment status in Pull Request comments
  - Quick Deploy to enhance performance

- Remove useless close WebSocket issue display

## [4.31.2] 2024-04-10

- QuickFix Monitoring setup

## [4.31.1] 2024-04-10

- Fix json output (remove other console logs that are not supposed to be here)

## [4.31.0] 2024-04-10

- Add native Jenkins integration with Jenkinsfile for CI/CD Pipeline
- Update default pipelines to add JIRA variables
- Better handle of Jira API issues

## [4.30.0] 2024-04-02

- Fix default **package-no-overwrite.xml** (typos on NamesCredential & RemoteSiteSetting)
- Add links to FAQ in documentation
- Add two new PMD rules for quality **pmd-ruleset-high.xml** and **pmd-ruleset-medium.xml**

## [4.29.0] 2024-03-25

- Handle **manifest/preDestructiveChanges.xml** to delete items before deployments if necessary
- Update documentation about integrations
- Upgrade dependencies

## [4.28.4] 2024-03-11

- Allow to override default scratch org duration using .sfdx-hardis.yml property **scratchOrgDuration**

## [4.28.3] 2024-03-05

- Audit trail check: Ignore change phone number events

## [4.28.2] 2024-02-27

- Fix wrong upgrade version notification
- Update PMD bypassing rules doc

## [4.28.1] 2024-02-26

- Fix issue when using email notifications with multiple recipients

## [4.28.0] 2024-02-21

- Minimum Node.js version is now v18
- New notifications channel: **EmailProvider** (use variable **NOTIF_EMAIL_ADDRESS** that can contain a comma-separated list of e-mail addresses)
- Update existing call to notifications to add attached files when Email notif channel is active
- Audit trail suspect actions: add the number of occurences for each suspect action found
- Add more not suspect actions: dkimRotationPreparationSuccessful,createdReportJob,deletedReportJob,DeleteSandbox
- Get tickets info: also check in ticket ids in branch name
- Remove force config restDeploy=true
- Rename _Provided by sfdx-hardis_ into _Powered by sfdx-hardis_

## [4.27.1] 2024-02-10

- Skip post-deployment notifications if nothing was deployed in delta mode
- Simplify JIRA post deployment error output

## [4.27.0] 2024-02-09

- Skip legacy notifications if NotifProvider has been used
- Allow to send warning, error and critical notifications to secondary Slack or Teams channel, using variables SLACK_CHANNEL_ID_ERRORS_WARNINGS or MS_TEAMS_WEBHOOK_URL_ERRORS_WARNINGS

## [4.26.3] 2024-02-02

- Add bash to sfdx-hardis docker image

## [4.26.2] 2024-02-01

- Display warning message when failed to upload connected app
- Update documentation about how to work on a dev sandbox / scratch org

## [4.26.1] 2024-01-31

- Update [Contributor User Guide](https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story/)
- Empty predefined list of packages to install

## [4.26.0] 2024-01-27

- Detect JIRA tickets even if there is only their identifiers in commits / PR text (see [Documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-jira/))
- Fix PR comment ticket URL when detail has not been found on server
- Monitoring: run non-critical commands only weekly by default (on saturdays)

## [4.25.1] 2024-01-18

- Fix Microsoft Teams notifications formatting

## [4.25.0] 2024-01-15

- Integration with Azure Boards (Work Items) ticketing system
  - Enrich MR/PR comments by adding work items references and links
  - Enrich notifications comments by adding work items references and links
  - Post a comment and a tag on Azure Work Items when they are deployed in a major org
- Enhance JIRA integration by posting labels once an issue is deployed in a major org

## [4.24.1] 2024-01-11

- Improve display of Microsoft Teams notifications

## [4.24.0] 2024-01-09

- Add generic ticketing provider, that can identify any ticket references using:
  - GENERIC_TICKETING_PROVIDER_REGEX (Example for EasyVista: `([R|I][0-9]+-[0-9]+)`)
  - GENERIC_TICKETING_PROVIDER_URL_BUILDER (Example for EasyVista: `https://instance.easyvista.com/index.php?ticket={REF}`)

## [4.23.3] 2023-12-28

- hardis:org:purge:flow: Ignore managed flows - Fixes [#532](https://github.com/hardisgroupcom/sfdx-hardis/issues/532)
- hardis:work:new prevent parenthesis in branch name - Fixes [#481](https://github.com/hardisgroupcom/sfdx-hardis/issues/481)

## [4.23.2] 2023-12-25

- Catch errors when a JIRA comment has not been posted
- Simplify package-no-overwrite.xml management logs

## [4.23.1] 2023-12-25

- Handle case when tickets have no content

## [4.23.0] 2023-12-25

- Use jira-client package instead of jira.js to be compliant not only with JIRA Cloud, but also with Jira on-premise
- Improve delta logs

## [4.22.0] 2023-12-24

- Add more info in pull requests comments
  - Commits summary
  - Jira tickets
  - Manual Actions
- Integration with JIRA
  - Collect tickets info JIRA server
  - Post comment on tickets once they are deployed

## [4.21.6] 2023-12-22

- New task: Ask confirmation before updating selected sandbox
- Deployment tips
  - Visibility is not allowed for type
- Audit trail, ignore more events
  - Holidays: holiday_insert
  - loginasgrantedtopartnerbt

## [4.21.5] 2023-12-14

- hardis:org:diagnose:audittrail
  - Display user name in logs & notifications
  - Add new excluded actions: changedemail, changedsenderemail, queueMembership, enableSIQUserNonEAC

## [4.21.4] 2023-12-12

- Fix the output column in the metadata status report to distinguish between inactive flows and validation rules identified in the source

## [4.21.3] 2023-12-08

- Add more variables in default azure-pipelines.yml monitoring
- Fix output file name of inactive metadatas audit

## [4.21.2] 2023-12-08

- Downgrade base docker image to alpine:3.18

## [4.21.1] 2023-12-08

- Update Azure Pipelines workflows to add more variables (+ error message giving this list of variables)
- Fix notifs from Azure when spaces in url
- Fix monitoring job on Azure
- Add link to troubleshooting page if backup fails
- Handle notification message when there is no apex in the project
- Do not write report log when there are no differences during monitoring backup step
- Do not try to post PR comments if not in check deploy job
- Check unused licenses: fix crash when no permission set group assignments
- Fix URL to Azure Pull Requests
- Fix display name of PR author on Azure

## [4.21.0] 2023-12-06

- **hardis:lint:access**: Add feature in access command to verify if an object permission exist twice or more in the same permission set
- **hardis:org:monitor:backup**: Allow to exclude more metadata types using env variable MONITORING_BACKUP_SKIP_METADATA_TYPES (example: \`MONITORING_BACKUP_SKIP_METADATA_TYPES=CustomLabel,StaticResource,Translation\`)
- When prompt for login, Suggest custom login URL as first choice by default
- CICD: Update default gitlab-ci-config.yml
- Configure Org CI Auth: Do not prevent to use main or master as production branch

## [4.20.1] 2023-12-04

- Handle errors while calling monitoring commands
- Increase jsforce Bulk API Timeout (60 seconds)
- Set default Bulk Query retries to 3 attempts

## [4.20.0] 2023-12-04

- Add feature in metadatastatus command to verify if a validation rule is inactive in the source
- **hardis:lint:metadatastatus**
  - Check inactive validation rules
  - Add js documentation
- Monitoring: Fix crash when a package name contains a slash

## [4.19.1] 2023-12-03

- Output CSV mirror XLS files reports in a xls folder for easier browsing
- **hardis:org:diagnose:unusedlicenses**
  - Add more Profile & Permission Set Licenses relationships
  - Handle special cases where license is not stored on the permission set, like Sales User !

## [4.19.0] 2023-12-02

- New command **sfdx hardis:org:diagnose:unusedlicenses** to detect unused Permission Set Licenses (that you pay for anyway !)

## [4.18.3] 2023-11-29

- Improve test cases notification
- Enhance monitoring documentation with more descriptions and screenshots

## [4.18.2] 2023-11-29

- **hardis:work:save** enhancements
  - Display more output during cleaning jobs
  - Keep **userPermissions** in Profiles when they are defined to `false`

## [4.18.1] 2023-11-29

- Improve backup notifications display

## [4.18.0] 2023-11-29

- **Delta deployments** is no more beta but **Generally available**
- **Org Monitoring** is no more beta but **Generally available**
- Generate CSV reports also in XLSX format for easier opening

## [4.17.1] 2023-11-28

- Generate CSV output for hardis:org:monitor:backup
- Refactor git detection of created/updated/deleted files

## [4.17.0] 2023-11-28

- hardis:org:backup: Monitor installed packages
- hardis:org:diagnose:audittrail: Add more ignored events
  - Email Administration: dkimRotationSuccessful
  - Manage Users: PermSetGroupAssign
  - Manage Users: PermSetGroupUnassign
- Complete factorization of notification related methods
- Do not remove applicationVisibilities and recordTypeVisibilities from Profiles if they are defined to false (allow to hide applications)

## [4.16.1] 2023-11-27

- Core: Factorize CSV generation

## [4.16.0] 2023-11-27

- Allow to run commands but disable notifications, using **NOTIFICATIONS_DISABLE** env var or **notificationsDisable** .sfdx-hardis.yml property.
- Update JSON schema to add `notificationsDisable` and `monitoringDisable` properties

## [4.15.1] 2023-11-26

- Improve notifs display with hardis:lint:access

## [4.15.0] 2023-11-24

- Allow to disable not monitoring checks using **monitoringDisable** config file property, or **MONITORING_DISABLE** env var
- Add new feature to identify custom fields without description
  - **hardis:lint:missingattributes** : New command to identify custom field without description
- Add new feature to identify custom metadata (flows) inactive in project
  - **hardis:lint:metadatastatus** : New command to identify custom metadata (Labels and custom permissions) not used in source code
- **Rework generate csv file** : generateReportPath and generateCsvFile
- Update monitoring and slack documentation
- Fix slack, teams & Azure notifications

## [4.14.0] 2023-11-23

- Add new feature to identify custom metadata (Labels and custom permissions) not used in source code
- **hardis:lint:unusedmetadata** : New command to identify custom metadata (Labels and custom permissions) not used in source code
- **Add two function getNotificationButtons and getBranchMarkdown in notifUtils.ts class to factorize code**
- Video explaining how to setup sfdx-hardis monitoring
- Improve notifications display of lists

## [4.13.4] 2023-11-22

- Upgrade ms-teams-webhook library so it works again !
- **hardis:org:diagnose:audittrail**: Add changedmanager to not suspect setup actions

## [4.13.2] 2023-11-21

- **hardis:lint:access**: Do not display empty metadata types in notification.
- **hardis:work:new**: Improve prompt messages when asked if you want to refresh your sandbox

## [4.13.1] 2023-11-21

- **hardis:lint:access**
  - Exclude custom settings, custom metadata and data cloud from fields access check
- **hardis:org:diagnose:audittrail**
  - Add changedUserEmailVerifiedStatusUnverified and useremailchangesent to not suspect setup actions
- Output info in case Ms Teams notification failed to be sent

## [4.13.0] 2023-11-19

- Monitoring
  - Display package.xml content in logs when backup failed
  - Update default **package-skip-items.xml**
  - Call **hardis:lint:access** by default
  - Handle empty sections
- **hardis:org:diagnose:audittrail** enhancements:
  - Add PerSetUnassign in not suspect monitored actions in Setup Audit Trail
  - Allow to append more allowed Setup Audit Trail sections & actions using `.sfdx-hardis.yml` property **monitoringAllowedSectionsActions**
- **hardis:lint:access** enhancements:
  - Exclude required fields and MasterDetails, that can not be defined on Permission Sets
  - Output report file
  - Send slack notification
  - Add it by default in the monitoring commands
- Doc
  - Update contributing infos (use `sf plugins link`)
- **hardis:files:export** : Make the command compliant with Email attachments

## [4.12.2] 2023-11-15

- Add user prompts for setup audit trail monitoring in interactive mode

## [4.12.1] 2023-11-15

- Allow to exclude more usernames from monitoring using .sfdx-hardis.yml property **monitoringExcludeUsernames**

## [4.12.0] 2023-11-14

- New command **sfdx hardis:org:diagnose:audittrail** to detect suspect actions in major orgs
  - Run by default in org monitoring
- Fix notifications bulletpoints
- Fix Gitlab provider token collections when in monitoring mode

## [4.11.0] 2023-11-14

- If QuickDeploy failed, by default do not use delta for a deployment after a merge between a minor and a major branch
- Allow to tweak delta deployments configuration (but it's really better to use default opinionated default config !)

## [4.10.3] 2023-11-12

- Allow to configure monitoring on deployment repositories (Fix [#477](https://github.com/hardisgroupcom/sfdx-hardis/issues/477))
- Forbid to configure CI authentication on main or master branch
- Do not send legacy API notifications when there are no issues (Fix [#478](https://github.com/hardisgroupcom/sfdx-hardis/issues/478))
- Upgrade dependencies

## [4.10.2] 2023-11-07

- If you want to force the use full deployment on a delta project Pull Request/ Merge Request, add **nodelta** in your latest commit title or text.
- Display FULL / DELTA / Quick Deploy info at the bottom of the logs.
- sfdx hardis:org:retrieve:packageconfig: Do not replace Ids when updating the .sfdx-hardis.yml list of packages using packages listed from an org

## [4.10.1] 2023-11-06

- Improve delta display in logs
- Display Quick Deploy icon in slack notifications
- Update Azure Pipelines default pipelines for delta deployments compliance
- Update [slack integration documentation](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-slack/)
- Add [tutorials](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-auth/#major-orgs) for authentication configuration on CI/CD servers

## [4.10.O] 2023-11-04

- Allow to [deploy in delta during PR checks between minor and major branches](https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
  - To activate it, define `useDeltaDeployment: true` in `.sfdx-hardis.yml`, or set env variable **USE_DELTA_DEPLOYMENT** with value `true`
  - Make sure your GitHub, Gitlab, Azure or Bitbucket yaml workflows are up to date
- Overwrite management: [Rename packageDeployOnce.xml into package-no-overwrite.xml](https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/) (compatibility with packageDeployOnce.xml file name is kept)

## [4.9.2] 2023-10-31

- Improve GitHub monitoring Workflow
- Enhance monitoring documentation

## [4.9.1] 2023-10-31

- New deployment error tips:
  - Invalid custom summary formula definition
- Add artifacts config on bitbucket-pipelines.yml
- Add more comments in Monitoring workflows

## [4.9.0] 2023-10-30

- Refactor Monitoring configuration and execution (beta)
  - **If you already have a monitoring v1 repository, deprecate it and create a new one with the new monitoring setup and pipelines**
  - Send slack notifications
    - Latest updates detected in org
    - Failing apex tests, or insufficient code coverage
    - Deprecated API calls detected
  - Full setup documentation
    - GitHub Actions
    - Gitlab CI
    - Azure Pipelines
    - Bitbucket Pipelines
  - Totally rewritten command **sfdx hardis:org:configure:monitoring**
  - New command **sfdx hardis:org:monitor:backup**
  - New command **sfdx hardis:org:monitor:all**
- Simplify `sfdx hardis:project:configure:auth` (Configure Org CI Authentication)
- Disable auto-update for .gitignore & .forceignore
- Improve [documentation related to pull and commit](https://sfdx-hardis.cloudity.com/salesforce-devops-publish-user-story/#commit-your-updates)

## [4.8.1] 2023-10-28

- Catch "Cannot start the OAuth redirect server on port 1717" and give instructions to user to kill the process

## [4.8.0] 2023-10-25

- Allow to use Device login for Code Builder compatibility
- New option to clear cache if an authenticated org does not appear in the choices

## [4.7.0] 2023-10-24

- **hardis:org:files:export**: New configuration available to export files: **outputFileNameFormat**, with available values:
  - title (default)
  - title_id
  - id_title
  - id

## [4.6.6] 2023-10-20

- Fix crash when converting orgCoverage to string

## [4.6.5] 2023-10-17

- Do not use direct call to jsforce dependency to avoid crash ! ( related to <https://github.com/forcedotcom/cli/issues/2508#issuecomment-1760274510> )
- Update documentation
- Update comparative table in doc

## [4.6.4] 2023-09-28

- hardis:work:save : Fix issue when there is an empty commit because of pre-commit hooks

## [4.6.3] 2023-09-27

- Add installation video tutorial: <https://www.youtube.com/watch?v=LA8m-t7CjHA>

## [4.6.2] 2023-09-26

- Fix return code for wrapper commands force:source:deploy, force:source:push and force:mdapi:deploy
- Fix --skipauth not taken in account with @salesforce/cli
- Fixed PR coverage to use float over string

## [4.6.1] 2023-09-26

- Fix auth issue with force:source & force:mdapi wrapper sfdx-hardis commands

## [4.6.0] 2023-09-20

- [sfdx-hardis & Slack Integration](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-slack/)

  - Easy configuration
  - Deployment notifications to a common channel, and also to git branch dedicated channel

- Native [BitBucket](https://bitbucket.com/) CI/CD Pipeline for PR deployment checks and deployments to major orgs after merge

  - _PR comments are not implemented yet but BitBucket can already be used for production_

- **hardis:project:deploy:dx** enhancements:

  - Added new option --testlevel RunRepositoryTests which will dynamically detect all GIT repository test classes and runs the deployment with found tests. This will speed up the validation/deployment on cases where GIT repository module contains subset of all tests found in the org
  - Added --runtests support in order to pass certain APEX test classes when --testlevel RunSpecifiedTests is used

- Embed [Dreamforce 23 slides](https://reg.salesforce.com/flow/plus/df23/sessioncatalog/page/catalog/session/1684196389783001OqEl) in documentation

## [4.5.1] 2023-09-11

- GitHub Integration: Fix Quick Deploy on Pull Requests

## [4.5.0] 2023-09-11

- GitHub Integration: Implement automated comments & Quick Deploy on Pull Requests

## [4.4.0] 2023-09-10

- Make sfdx-hardis CI/CD Pipelines **natively compliant with GitHub Actions** , by @legetz
- Create sfdx project: Change defaut first major branch name to `integration` (it was previously `develop`)
- Update default API version to 58.0
- Fix bug when user email is input the first time

## [4.3.2] 2023-09-08

- Updates new task, commit & save task documentation & screenshots

## [4.3.1] 2023-09-07

- Improve message when deploying metadata to org from local sfdx-hardis
- Improve documentation to handle merge requests and display links at the end of hardis:work:save

## [4.3.0] 2023-09-05

- Back to normal since <https://github.com/forcedotcom/cli/issues/2445> is fixed

## [4.2.5] 2023-09-05

- Downgrade to sfdx-cli until <https://github.com/forcedotcom/cli/issues/2445> is solved.

## [4.2.4] 2023-09-05

- Downgrade @salesforce/plugin-deploy-retrieve to v1.17.6 as workaround for SF cli bug <https://github.com/forcedotcom/cli/issues/2445>

## [4.2.3] 2023-09-04

- Fix issues with Org monitoring when there are issues with Legacy API

## [4.2.2] 2023-09-01

- Fix upgrade warning message that should not appear when there is no upgrade to perform (detected by @mamasse19)

## [4.2.1] 2023-08-30

- Fix issue in sfdx commands wrapping following the use of @salesforce/cli
- Config auth: phrases in bold when needing to relaunch the same command after org selection

## [4.2.0] 2023-08-30

- Simplify UX of hardis:project:configure:auth
- Factorize prompting of email
- Expire sfdx-hardis connected app token after 3h
- Update documentation to add workaround in case there is a crash when retrieving all sources when initializing a DX project from an existing org
- Add output to explain how to not use QuickDeploy if not wanted
- Update Quick Deploy documentation

## [4.1.2] 2023-08-24

- When there is a crash in force:package:installed:list , do not crash but return empty array and display an error message

## [4.1.1] 2023-08-23

- Improve error message when Git Provider not available
- Update default azure-pipelines-deployment.yml to add mandatory variables for QuickDeploy

```yaml
SYSTEM_ACCESSTOKEN: $(System.AccessToken)
CI_SFDX_HARDIS_AZURE_TOKEN: $(System.AccessToken)
SYSTEM_COLLECTIONURI: $(System.CollectionUri)
BUILD_REPOSITORY_ID: $(Build.Repository.ID)
```

## [4.1.0] 2023-08-22

- Manage QuickDeploy when available (disable by defining env var `SFDX_HARDIS_QUICK_DEPLOY=false`)

## [4.0.1] 2023-08-18

**BREAKING CHANGE**: If you are not using sfdx-hardis docker images, you need to **manually update your CI/CD pipelines** scripts using sfdx-hardis (gitlab-ci.yml, azure-pipelines.yml...) to:

- **replace `sfdx-cli` by `@salesforce/cli`**
- **Add `sf plugins install @salesforce/plugin-packaging` just after `npm install @salesforce/cli --global`**

Other upgrades

- Upgrade CI/CD scripts and sfdx-hardis docker images from **sfdx-cli** to **@salesforce/cli** (sfdx commands remain called in background), and add `@salesforce/plugin-packaging` by default
- Now also release sfdx-hardis images on GitHub Packages (ghcr.io)
- Internal CI refactorization
  - Secure releases with GitHub Actions permissions & environments
  - Switch to [official docker build & push action](https://github.com/docker/build-push-action)
  - Upgrade MegaLinter
  - Upgrade npm dependencies

## [3.19.4] 2023-07-18

- Add confirmation before resetting a git branch from VsCode command "Reset selected list of items to merge" (from an original idea of @derroman)

## [3.19.3] 2023-07-10

- Allow to disable red colors for force:source:deploy output using env variable **SFDX_HARDIS_DEPLOY_ERR_COLORS=false**

## [3.19.2] 2023-07-06

- Add packaging in online doc menu

## [3.19.1] 2023-07-05

- Add Hotfix management (BUILD vs RUN) in CI/CD documentation
- Add Packaging & package version instructions in documentation

## [3.19.0] 2023-07-03

- Monitoring: Do not exclude custom fields on managed objects
  -ex: Remove `Ns__Object__c.Ns__Field__c`, but keep `Ns__Object__c.Field__c`

## [3.18.1] 2023-06-13

- QuickFix hardis:work:save when branch has not been created on the computer

## [3.18.0] 2023-06-07

- Clean entitlement items, by @yamioliva in <https://github.com/hardisgroupcom/sfdx-hardis/pull/381>

## [3.17.0] 2022-05-30

- New command **hardis:org:generate:packagexmlfull** to generate the full package.xml of a selected Salesforce org

## [3.16.1] 2022-05-29

- Also remove standard fields when running **hardis:project:clean:standarditems**
- New Deployment tips
  - Wrong api Version of a Metadata
  - Unknown user
- Upgrade to MegaLinter v7

## [3.16.0] 2022-05-24

- New ENV variables to override default wait on retrieve/deploy/test commands
  - SFDX_RETRIEVE_WAIT_MINUTES
  - SFDX_DEPLOY_WAIT_MINUTES
  - SFDX_TEST_WAIT_MINUTES
- Update default .forceignore content

## [3.15.0] 2022-05-11

- Allow to define property **availableProjects** so when user clicks on New task (hardis:work:new), he/she is asked to select a project, that will be used to build the new git branch name
- When creating new task, store the target branch so it is not prompted again when waiting to save/publish the task.

## [3.14.2] 2022-05-03

- More explicit text to ask user if he/she wants to update its selected sandbox while creating a new task
- Do not ask to change default target branch if there are multiple available branches

## [3.14.1] 2022-04-19

- Allow to override the default deployment wait time (60) using variable SFDX_DEPLOY_WAIT_MINUTES
- Update JSON schema to add customOrgColors

## [3.14.0] 2022-04-14

- Fix breaking change of sfdx-git-delta (many thanks @scolladon !)
- Deploy tips
  - Invalid report type
  - Missing report
  - Update missing email template message
- Add more space between error lines in PR/MR comments
- Upgrade xml2js dependency
- Update call to MegaLinter in Azure integrations

## [3.13.1] 2022-04-12

- Fix missing sfdx-git-delta in Docker image

## [3.13.0] 2022-04-06

- Change defaut package install mode to **AdminsOnly**
- When minimizing Profiles, do not remove the **personAccountDefault=true** elements
- Add new deploy tip: Error parsing file

## [3.12.3] 2022-04-04

- Do not add EmailTemplate and Flows as separate items in deploymentPlan, as metadata API now can handle their deployment with the rest of the sources
- Add new deployTip: Missing multi-currency field
- Update label when creating a new task using an existing sandbox

## [3.12.2] 2022-03-30

- New deployment error tips
  - SortOrder must be in sequential order from 1. (Duplicate Rules issue)
  - Invalid field:ACCOUNT.NAME in related list:RelatedContactAccountRelationList
- Add more matchers for duplicate detector

## [3.12.1] 2022-03-29

- Fix false positive error in deployment job when there is no related Pull/Merge request

## [3.12.0] 2022-03-23

- Integration with [Azure Pipelines Pull Request threads](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-integration-azure/)
- **hardis:work:new**: Allow to select no org even of sandbox or scratch is forced on the project using config property **allowedOrgTypes**
- Doc: rename _User Guide_ into [Contributor Guide](https://sfdx-hardis.cloudity.com/salesforce-devops-use-home/)

## [3.11.1] 2022-03-20

- Better fix for root path issues (internal error)

## [3.11.0] 2022-03-20

- Fix root path issues (internal error)

## [3.10.2] 2022-03-16

- Fix sandbox check when calling hardis:source:push

## [3.10.1] 2022-03-15

- Quick fix Gitlab integration when there is no MR associated to a deployment

## [3.10.0] 2022-03-15

- Post a Gitlab Merge Request note when checking a deployment **(beta)**
  - Deployment errors with resolution tips
  - Failing test classes
  - Code coverage
- Do not remove then restore lookup filters when source:push on a source-tracked sandbox
- Catch and display errors when caused by internet connection issue

## [3.9.2] 2022-03-09

- Update deploy tips for error _Unknown user permission: SendExternalEmailAvailable_

## [3.9.1] 2022-03-08

- Improve logs for false positive after package installation failure
- Remove useless and scary log after a successful login :)
- Remove npm cache from Docker image

## [3.9.0] 2022-03-08

- New task with source tracked sandbox:
  - Do not allow to select a major org for dev or config
  - Open SF org if selected from the already connected list
  - Init packages only if defined in config
  - Enhance labels
- Save task: Notify that once the merge request is merged, you must create a new task that will create a new branch
- Improve login error messages
- Use latest version of [MegaLinter](https://megalinter.io)

## [3.8.0] 2022-03-03

- Manage deprecation of force:mdapi:legacy:deploy, replaced by force:mdapi:deploy
- Update default packageDeployOnce.xml when creating a new project (related to [Overwrite management](https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/))
- Update CI/CD documentation
  - Initialize orgs
- Update labels of prompts when creating a new sfdx-hardis project

## [3.7.1] 2022-02-27

- Use tooling API to retrieve ApexLogs for deletion, by @thvd in <https://github.com/hardisgroupcom/sfdx-hardis/pull/321>

## [3.7.0] 2022-02-27

- Add demo video about [configuring authentication between CI and Salesforce orgs](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-auth/)
- Update CI/CD documentation
- Update branding

## [3.6.0] 2022-02-23

- Add sfdx sources to monitoring for better readability
- Change example of email addresses for prompts
- Update CI/CD recommendations in documentation

## [3.5.0] 2022-02-22

- Update default overwrite config (`packageDeployOnce.xml`)
- Setup CI: Define default Azure pipelines YML files
- Fix notification logs for Azure Pipelines

## [3.4.0] 2022-02-21

- Move documentation to <https://sfdx-hardis.cloudity.com>

## [3.3.2] 2022-02-17

- Fix default monitoring for Azure pipelines
- Update CI documentation (Azure)

## [3.3.1] 2022-02-16

- Fix check of newer package installed

## [3.3.0] 2022-02-14

- Compliance of monitoring setup with **Azure Pipelines**
- **hardis:org:retrieve:source:metadata** enhancements
  - new option **--includemanaged**, disabled by default, to avoid having too many items to retrieve during monitoring job
  - allow to force monitoring additional tasks using env var **SFDX_HARDIS_MONITORING** set to "true"

## [3.2.0] 2022-02-10

- Fix issue when logging to a new org during command **hardis:source:retrieve**
- Implement check of code coverage when calling **sfdx hardis:project:deploy:sources:dx --check**
  - 75% minimum by default, overridable in property **apexTestsMinCoverageOrgWide** in .sfdx-hardis.yml, or using env var **APEX_TESTS_MIN_COVERAGE_ORG_WIDE**
- Add **--checkcoverage** option to wrapper command **hardis:source:deploy**
  - Example: `sfdx hardis:source:deploy -x manifest/package.xml --wait 60 --ignorewarnings --testlevel RunLocalTests --postdestructivechanges ./manifest/destructiveChanges.xml --targetusername nicolas.vuillamy@cloudity.com --checkonly --checkcoverage --verbose --coverageformatters json-summary`

## [3.1.0] 2022-02-07

- Reset local sfdx tracking when reusing a sandbox for a new task

## [3.0.0] 2022-02-07

- Breaking change: SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES is now "true" by default. If you want to apply the deploymentPlan in .sfdx-hardis, you need to define variable SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES="false"

## [2.100.0] 2022-02-07

- **hardis:work:new:**: When creating a new task and using a source-tracked sandbox, ask user to push sources, assign permission sets and load data to initialize it.
- Add explicit error message when scratch org creation is caused by a limit reach
- Update default API version to 56.0
- Improve labels when prompting to select an org
- Update CI/CD documentation

## [2.99.1] 2022-01-31

- Fix `hardis:project:clean:hiddenitems` when multiple files in the same folder match the same glob pattern
- Update documentation, fix typos and dead links

## [2.99.0] 2022-01-30

- Replace [prompts](https://www.npmjs.com/package/prompts) library by [inquirer](https://www.npmjs.com/package/inquirer), because prompts is buggy
- Dockerfile: Workaround for <https://github.com/forcedotcom/salesforcedx-apex/issues/213> (force:apex:test:run with code coverage crashing on some Gitlab runners with _Invalid time value_)
- Allow to override the proposed branch names when calling [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/), using property **branchPrefixChoices**
- hardis:project:clean:hiddenitems: Also clean LWC with hidden content
- Add yarn in dockerfile

## [2.98.1] 2022-01-23

- Fix [hardis:org:purge:flow](https://sfdx-hardis.cloudity.com/hardis/org/purge/flow/) when flow prompt selection is `all`

## [2.98.0] 2022-01-23

- Documentation: Add CI/CD user guide and release manager guide, available at <https://sfdx-hardis.cloudity.com/salesforce-devops-home/>
- New .sfdx-hardis.yml config property **allowedOrgTypes**, allowing to define the type(s) or org that can be used for implementation: (sandbox and/or scratch)

## [2.97.3] 2022-11-30

- QuickFix System.debug removal

## [2.97.2] 2022-11-30

- QuickFix

## [2.97.1] 2022-11-30

- QuickFix hardis:lint:access

## [2.97.0] 2022-11-30

- New command hardis:lint:access to analyze of items in sources are not present within profiles and/or permission sets

## [2.96.1] 2022-11-17

- Fix error when assigning already existing PS
- Update default CI config

## [2.96.0] 2022-11-09

- Replace `sfdx force:package:install` with `sfdx force:package:beta:install`
- Do not cause deployment to fail when a deploying an older managed package version
  - Instead, deployment will assume the newer version meets the requirement
- hardis:scratch:create : Avoid error in case of already existing assignment of PermissionSet SfdxHardisDeferSharingRecalc
- Update Node.js minimum version to 16.x

## [2.95.2] 2022-10-19

- Replace use of sfpowerkit by default command `sfdx force:source:manifest:create`
- Manage cache for listing orgs
- Update hardis:package:version:create to allow to
  - install it later on an org
  - immediately delete it
- New command hardis:project:metadata:findduplicates to detect when git messed during an automated merging of conflicts
- Factorize check of sfdx project existence
- Fix default gitlab-ci default pipeline
- Replace supportsDevhubUsername by requiresDevhubUsername in command classes when necessary
- Add parameters `skipauth` and `websocket` on `sfdx hardis:project:metadata:duplicate`
- Add missing parameter `skipauth` on `sfdx hardis:package:install`

## [2.94.3] 2022-09-15

- Automate SSL certificate generation + force:source:deploy replaced by force:source:legacy:deploy

## [2.94.2] 2022-09-09

- [hardis:project:clean:minimizeprofiles](https://sfdx-hardis.cloudity.com/hardis/project/clean/minimizeprofiles/): Do not strip tabVisibilities from Profiles

## [2.94.1] 2022-09-01

- Lock sfpowerkit dependency to 4.2.13 to avoid error caused by deprecation of sfpowerkit:org:build:manifest

## [2.94.0] 2022-08-31

- Update documentation to initialize scratch org
- Update JSON schema to add `scratchOrgInitApexScripts`
- Fix execution of scripts defined in `scratchOrgInitApexScripts`

## [2.93.0] 2022-08-02

- Fix handling of new sfdx error format so we can again identify deployment tips
- New deployment tips:
  - Cannot update a field to a Summary from something else

## [2.92.0] 2022-07-29

- New command hardis:org:retrieve:source:analytics to retrieve all analytics (CRM Analytics/TCRM) sources
- New deployment tips (Wave analytics)
- Fix writePackageXml method when there is not an existing file

## [2.91.0] 2022-07-15

- Fix issue when force:source command wrappers arguments contain spaces [(#269)](https://github.com/hardisgroupcom/sfdx-hardis/issues/269))
- Upgrade [MegaLinter](https://oxsecurity.github.io/megalinter/latest/) to v6
- Upgrade yarn dependencies

## [2.90.0] 2022-06-24

- Events to open generated files when called from VsCode SFDX Hardis
- New deployTips

## [2.89.3] 2022-06-21

- Fix exported file extension ([#266](https://github.com/hardisgroupcom/sfdx-hardis/issues/266))

## [2.89.2] 2022-06-17

- Build full manifest using sfpowerkit excluding `ManagedContentTypeBundle` because it is not managed by retrieve

## [2.89.1] 2022-06-16

- Auto-update gitlab-ci.yml only if variable `AUTO_UPDATE_GITLAB_CI_YML` is set

## [2.89.0] 2022-06-12

- **hardis:package:mergexml**: New command to merge package.Xml files

## [2.88.0] 2022-06-11

- **hardis:project:clean:systemdebug**: New command to comment or remove all System.debug from apex and triggers

## [2.87.5] 2022-05-18

- toml2csv: Allow `hardcoded` values for concat
- Refactor internal CI to use 7.148.3 as recommended version

## [2.87.4] 2022-05-18

- Fix configure org CI
- Hide auth info from console logs
- Fix Bulk Update job not closed

## [2.87.3] 2022-05-12

- Auto-update `.gitlab-ci.yml` if a newest version exists

## [2.87.2] 2022-05-11

- Refactor report directory management

## [2.87.1] 2022-05-11

- Fix monitoring default pipeline

## [2.87.0] 2022-05-08

- New command **hardis:project:clean:xml** allowing to automate the manual cleaning in the XML files using glob pattern and xPath
- Reorganize work:save command code + add auto mode
- Call Save command from Retrofit command to update package.xml files and make sure sources have been cleaned

## [2.86.1] 2022-05-06

- hardis:work:new : Propose to reuse current scratch org when it is not in the local list
- hardis:work:save : Propose to push git branch on server when it is still untracked

## [2.86.0] 2022-05-03

- New wrapper command: sfdx hardis:source:retrieve
- Quickfix toml2csv

## [2.85.2] 2022-05-02

- Fix toml2csv error log
- Deployment tips
  - Allow deployment with pending Apex Jobs
  - Update Can not find folder

## [2.85.1] 2022-04-27

- Enhance sfdx hardis:org:retrieve:sources:retrofit command + JSON schema updates

## [2.85.0] 2022-04-27

- Enhance sfdx hardis:org:retrieve:sources:retrofit command
- Ad deployment tip: Invalid field in related list

## [2.84.0] 2022-04-27

- Update deployTips: improve unknown custom field message
- New command sfdx hardis:doc:extract:permsetgroups to generate permission set groups documentation

## [2.83.6] 2022-04-26

- Fix hardis:work:save who sometimes forgot to ask to push commits

## [2.83.5] 2022-04-24

- Update deployment tips

## [2.83.0] 2022-04-20

- New deployment tips:
  - Not valid sharing model
- Improve purge flows for manual users
- Improve badwords detector
- Open scratch org when reusing one
- Hide prompt result when it contains sensitive information

## [2.82.2] 2022-04-19

- New deployTip: Can not change type due to existing data
- Do not replace ListView Everything by Mine when we are just simulating deployment

## [2.82.1] 2022-04-16

- QuickFix platform compatibility for `sfdx hardis:org:fix:listviewmine`

## [2.82.0] 2022-04-16

- New command `sfdx hardis:org:fix:listviewmine` as a workaround to force:source:deploy not allowing ListView with scope **Mine**

## [2.81.0] 2022-04-15

- New property `autoRetrieveWhenPull` to always retrieve some sources when calling hardis:source:pull (useful when sfdx tracking forgets some updates)

## [2.80.0] 2022-04-15

- Simplify and document more hardis:work:new , hardis:work:pull and hardis:work:save
- Open org in browser when fetched from scratch org pool
- More [deploymentTips](https://sfdx-hardis.cloudity.com/deployTips/)
- Add `customPlugins` definition in json schema

## [2.79.0] 2022-04-10

- New property `extends` in `.sfdx-hardis.yml`, to allow local config file to extend from remote file
- Add `customCommands` definition in json schema

## [2.78.4] 2022-04-09

- Update documentation

## [2.78.3] 2022-04-08

- Add a retrofit command to retrieve changes made directly in an org

## [2.78.2] 2022-04-08

- Fix legacy API command display ([#225](https://github.com/hardisgroupcom/sfdx-hardis/issues/225))

## [2.78.1] 2022-04-07

- Fix CI & remove docker image with sfdx-cli@stable as it does not exists anymore

## [2.78.0] 2022-04-07

- New parameter --skipauth on all hardis commands, to allow the auth check when a default username is required (allows advanced users to improve performances)
- Set user email when fetching a scratch org from scratch org pool

## [2.77.2] 2022-04-07

- Fix bug when subtracting a package.xml from another

## [2.77.1] 2022-04-07

- Fix error in packageDeployOnce.xml document (sfdx hardis:project:deploy:sources:dx)

## [2.77.0] 2022-04-05

- Generate deployment tips documentation
- hardis:org:user:activateinvalid : new --profiles argument
- Update MsTeams WebHooks ENV variables
  - MS_TEAMS_WEBHOOK_URL_CRITICAL
  - MS_TEAMS_WEBHOOK_URL_SEVERE
  - MS_TEAMS_WEBHOOK_URL_WARNING
  - MS_TEAMS_WEBHOOK_URL_INFO
- Allow to install packages during deployment check using INSTALL_PACKAGES_DURING_CHECK_DEPLOY=true env variable
- Enhance prompt org labels

## [2.76.2] 2022-04-04

- Improve activate invalid users commands (allow to select by profile(s))

## [2.76.1] 2022-04-04

- Improve activate invalid users commands

## [2.76.0] 2022-04-03

- New command **sfdx hardis:org:user:activateinvalid** to activate invalid emails in sandbox
- Fix CI org authentication in case the default username is not the org that we want to configure
- Bypass error with force:source:legacy:pull / push
- hardis:work:save : Propose to manually commit files
- Fix hardis:org:select alias & user config
- Colorize command lines in logs
- Enhance new task with sandbox (not fully stable yet)
- New deployTips
  - Please choose a different name

## [2.75.0] 2022-03-28

- Property `availableTargetBranches` can be defined in `.sfdx-hardis.yml` to list the possible target branches for merge requests
- fix hardis:work:save to propose a git push when the current branch is ahead of origin branch
- New deployTips
  - XML item appears more than once

## [2.74.2] 2022-03-26

- Update legacy API detection labels

## [2.74.1] 2022-03-25

- Manage crash when retrieving metadatas from CI jobs

## [2.74.0] 2022-03-24

- Enhance hardis:work:save to request if the files has already been staged and committed
- Deploy manifest and destructive change in the same sfdx force:source:deploy call thanks to new argument postdestructivechanges
- More deployTips
- Improve MsTeams notifications management

## [2.73.0] 2022-03-21

- Improve tips about how to fix deployments directly within error messages
- Wrapper commands to display tips in error logs
  - force:source:deploy can be wrapped using hardis:source:deploy
  - force:source:push can be wrapped using hardis:source:push
  - force:mdapi:deploy can be wrapped using hardis:mdapi:deploy

## [2.72.0] 2022-03-21

- Include tips about how to fix deployments directly within error messages

## [2.71.2] 2022-03-17

- Update JSON schema for customCommands (used by VsCode SFDX Hardis)
- New property for scratch org pool config: maxScratchOrgsNumberToCreateOnce (max number of scratch orgs to create during one CI job)

## [2.71.0] 2022-03-15

- New command hardis:org:data:delete to manage [delete data workspaces](https://help.sfdmu.com/full-documentation/advanced-features/delete-from-source) of sfdmu
- New command hardis:scratch:pool:reset to delete all scratch orgs from a scratch orgs pool (like when a new project-scratch-def is delivered)

## [2.70.0] 2022-03-10

- hardis:org:apex:test : allow command to succeed when no tests are present in the project, useful for new environments initialization

## [2.69.0] 2022-03-02

- Scratch org pool: add history (fetch,auth) on ActiveScratchOrg devhub record

## [2.68.6] 2022-02-22

- remove `DEPLOY PROGRESS` noisy lines from logs

## [2.68.5] 2022-02-18

- Update mkdocs
- fix commit of files with spaces

## [2.68.4] 2022-02-18

- hardis:package:install
  - Add -k, --installationkey CLI param and prompts user for it if not supplied

## [2.68.3] 2022-02-18

- Fix hardis:package:version:promote --auto

## [2.68.2] 2022-02-15

- Fix minimize profiles command

## [2.68.1] 2022-02-02

- Allow property autoRemoveUserPermissions in .sfdx-hardis.yml to clean profiles
- toml2csv:
  - Add concatComposite option for column
  - Add recordType option for column

## [2.68.0] 2022-01-31

- Do not create log files in the current directory if it is empty
- More deployTips
- Clean MDAPI output logs from progression lines
- Add listViewMine in cleaning references
- toml2csv updates

## [2.67.1] 2022-01-20

- Enhance documentation for hardis:scratch:pool:create command
- Fixes and enhancements on toml2csv command

## [2.67.0] 2022-01-18

- hardis:misc:toml2csv enhancements (rename and copy files)
- fix minimizing of profiles
- new command hardis:project:clean:listview

## [2.66.2] 2022-01-13

- hardis:misc:toml2csv enhancements

## [2.66.1] 2022-01-11

- minimizeProfiles: do not remove userPermissions if profile is default Admin profile

## [2.66.0] 2022-01-07

- Check deployment with metadata project

## [2.65.0] 2022-01-05

- Fix contribution install by upgrading dependencies
- Use soqlQuery method everywhere
- Set devhub alias when available

## [2.64.1] 2021-12-29

- Update default apiVersion to 53.0
- Option to not remove empty types when subtracting package.xml

## [2.64.0] 2021-12-24

- New command hardis:clean:minimizeprofiles
- New deployTip `duplicate-value-platform-action-id-list`
- Apply packageDeployOnce.xml and packageDeployOnChange.xml in all contexts
- Package.xml mixing: fix wildcard `<members>*</members>` management
- List metadatas of target org: complete with what sfpowerkit commands does not return (ListView,CustomLabel)

## [2.63.0] 2021-12-21

- New event message refreshPlugins (used by VsCodeSFDX Hardis)
- Display Error message when unable to delete a temporary directory

## [2.62.0] 2021-12-14

- Fix **hardis:work:save** crash when rebuilding deploymentPlan
- Fix XML indentation (#51). Can also be overridden by using env variable `SFDX_XML_INDENT` (ex: `SFDX_INDENT='  '`)

## [2.61.0] 2021-12-02

- Use same XML indentation than Salesforce (#51) (requires also upgrade of sfdx-essentials, using `sfdx plugins:install sfdx-essentials`)

## [2.60.3] 2021-11-08

- Fix hardis:source:pull when there are errors

## [2.60.2] 2021-11-06

- Allow to input URL to use to login

## [2.60.1] 2021-11-05

- Fix hardis:scratch:pool:view when DevHub authentication is expired

## [2.60.0] 2021-11-03

- Deployment failure: Tuning of error message + display of direct link to Deployment Status page in console logs
- When not in CI, prompt for the org to use to simulate deployments

## [2.59.0] 2021-11-03

- (ALPHA,not really usable yet) Allow to use sandboxes for new task (create from production org, or clone from other sandbox)
- Fixes about scratch org initialization and JWT auth configuration

## [2.58.3] 2021-10-23

- hardis:org:files:export: Fix file paths in logs

## [2.58.2] 2021-10-18

- org:user:freeze : Prevent to freeze all profiles and current user profile

## [2.58.1] 2021-10-18

- org:retrieve:sources:metadata : Manage locally defined `remove-items-package.xml` (that can handle wildcard members)

## [2.58.0] 2021-10-16

- org:retrieve:sources:metadata : Run apex tests and legacy api check if we are in CI and in a repository named with `monitoring`
- Teams notifications for apex tests and legacy api failure

## [2.57.2] 2021-10-13

- hardis:org:files:export
  - Add file extension when missing
  - replace .snote by .txt
  - replace special characters in parent folder name and file name

## [2.57.1] 2021-10-12

- Retry when BULK API Query returns a timeout
- hardis:org:files:export
  - Use node-fetch-retry for direct downloads (retry up to 30 seconds by default)
  - New argument `--startchunknumber` to start files extraction from a chunk position

## [2.57.0] 2021-10-11

- Make **hardis:org:user:freeze** and **hardis:org:user:unfreeze** can now handle large volume of users, using Bulk API

## [2.56.0] 2021-10-10

- Update auto-generated documentation to add a commands.md + its link in the menu

## [2.55.3] 2021-10-05

- When not in CI, disable auto-update of .gitignore and .forceignore files because of a prompt library issue. To enable it, define AUTO_UPDATE env variable to "true"

## [2.55.2] 2021-10-03

- Fix link to <https://nicolas.vuillamy.fr/handle-salesforce-api-versions-deprecation-like-a-pro-335065f52238>

## [2.55.1] 2021-10-01

- SFDX_HARDIS_DEBUG_ENV. If set to true, display env vars at startup

## [2.55.0] 2021-10-01

- Manage env var SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES. If "true", package.xmls are not split with deploymentPlan

## [2.54.0] 2021-09-27

- Allow to override force:org:create waiting time using SCRATCH_ORG_WAIT en variable (default: 15mn)
- hardis:org:select : new parameter `--scratch` to allow to list only scratch orgs related to current Dev Hub
- hardis:org:retrieve:sources:dx2 : New parameter `--template` to use default package.xml files (ex: `wave`)
- Scratch org pool: automatically delete too old ready-to-use scratch orgs
- Deploy Tips
  - Wave deployment error

## [2.53.1] 2021-09-14

- Update Object deployed when configuring scratch org pool (replace Html by LongTextArea)

## [2.53.0] 2021-09-14

- Additional docker images, to use when stable and latest sfdx-cli versions arr broken
  - hardisgroupcom/sfdx-hardis:latest-sfdx-recommended
  - hardisgroupcom/sfdx-hardis:beta-sfdx-recommended
  - hardisgroupcom/sfdx-hardis:alpha-sfdx-recommended

## [2.52.0] 2021-09-14

- New command **hardis:project:fix:v53flexipages** to fix v53.0 broken ascending compatibility
- New command **hardis:project:audit:duplicatefiles** to detect doubling files in wrong sfdx folders

## [2.51.6] 2021-09-10

- Take in account parameter `--ignore-whitespace` of sfdx-git-delta for packageOnChange.xml

## [2.51.5] 2021-09-10

- hardis:org:diagnose:legacyapi: Provide additional report with unique list of ips, hostnames (when available) , and number of calls
- Fix hardis:package:version:promote

## [2.51.4] 2021-09-03

- hardis:org:diagnose:legacyapi: Allow to override default output reportfile with `--outputfile` argument

## [2.51.3] 2021-09-02

- Improve authentication log + less cases when launching again the same command can be necessary
- if you define `forceRestDeploy: true` in config, `restDeploy: false` won't be set automatically anymore

## [2.51.2] 2021-08-31

- Quick fixes hardis:doc:plugin:generate
  - Fix crash when there are no license & changelog

## [2.51.1] 2021-08-31

- Quick fixes hardis:doc:plugin:generate
  - Handle when command.title or command.description is empty
  - Add `# Commands` to the README.md truncate markers
- Fix hardis:org:retrieve:sources:dx
  - Empty temp directories at the beginning of the command
  - Add ForecastingType in the list of ignored metadatas for conversion to sfdx sources

## [2.51.0] 2021-08-31

- Update hardis:doc:plugin:generate so main README part is displayed on doc index.md

## [2.50.0] 2021-08-30

- New commands to freeze users before deployment then unfreeze users after deployment
  - sfdx hardis:org:user:freeze
  - sfdx hardis:org:user:unfreeze

## [2.49.1] 2021-08-30

- QuickFix scratch org auth during CI

## [2.49.0] 2021-08-30

- Manage scratch org pools to enhance performances
  - Initialize configuration with hardis:scratch:pool:configure
  - Fetch a new scratch org from the pool when requesting creation of a new scratch org

## [2.48.1] 2021-08-27

- QuickFix hardis:org:files:export

## [2.48.0] 2021-08-27

- New command **hardis:org:files:export** to download all files (ContentVersion) attached to records (ex: Opportunity)
- Generate text log file in hardis-report/commands when sfdx-hardis is not run from CI
- hardis:org:diagnose:legacyapi : simpler logs

## [2.47.3] 2021-08-23

- hardis:org:diagnose:legacyapi: Add more summary and statistics

## [2.47.2] 2021-08-23

- Fix hardis:org:diagnose:legacyapi (display raw logs when CSV builder is crashing) , using papaparse instead of objects-to-csv package

## [2.47.1] 2021-08-19

- Use --permissivediff to call sfdx-git-delta if the argument is available
- Manage env vars SKIP_PACKAGE_DEPLOY_ON_CHANGE and SKIP_PACKAGE_DEPLOY_ONCE . If set to true, related packageDeployOnChange.xml and packageDeployOnce.xml are ignored
- Define locally method to remove package.xml from another, to improve performances

## [2.47.0] 2021-08-19

- New feature: use packageDeployOnChange.xml, to skip deployment of items that has not been updated since last update
- Create docker images with sfdx-cli@stable version
  - alpha-sfdx-stable
  - beta-sfdx-stable
  - latest-sfdx-stable

## [2.46.0] 2021-08-16

- Allow to run git delta command on local updates
- Update labels of hardis:data commands
- New technical command: hardis:work:ws , to call VsCode Extension refresh from CLI

## [2.45.0] 2021-08-15

- Refactor **hardis:org:diagnose:legacyapi** with jsforce to handle more log entries
- Do not display `git branch -v` in logs

## [2.44.0] 2021-08-14

- New command **hardis:org:diagnose:legacyapi** : Detect [use of deprecated API versions](https://help.salesforce.com/articleView?id=000351312&type=1&mode=1&language=en_US) in production org

## [2.43.1] 2021-07-23

- Update deployTips
- Update json schema

## [2.43.0] 2021-07-22

- Better split of elements during hardis:work:save
- Display elapsed time for long running commands

## [2.42.2] 2021-07-20

- Use relative path for sfdmu data import/export

## [2.42.1] 2021-07-19

- Fix data import & export commands when spaces in folder names

## [2.42.0] 2021-07-12

- New command sfdx hardis:project:lint
- Update .sfdx-hardis.yml configuration JsonSchema

## [2.41.2] 2021-07-12

- QuickFix case when title is not set (use first line of description)

## [2.41.1] 2021-07-12

- Quickfix default mkdocs.yml

## [2.41.0] 2021-07-12

- Add [JSON Schema](https://www.schemastore.org/json/) for `.sfdx-hardis.yml` configuration files
- Automatic SFDX Plugin documentation generation for any SFDX Plugin

## [2.40.0] 2021-07-08

- **hardis:scratch:create**: Initialize data using SFDMU, if defined in .sfdx-hardis.json `dataPackages` property with `importInScratchOrgs: true`
  - Example

```yaml
dataPackages:
  - dataPath: scripts/data/LightningSchedulerConfig
    importInScratchOrgs: true
```

- Propose to update or not default target git branch
- List target git branches if defined in .sfdx-hardis.json `availableTargetBranches` property
- **hardis:scratch:delete**: Propose only scratch orgs related to currently selected Dev Hub
- New command **hardis:org:configure:data** to initialize a SFDMU project, sfdx-hardis flavored
- Display data package label & description, from SFDMU folder config.json properties `sfdxHardisLabel` and `sfdxHardisDescription`
- **hardis:org:data:import** & **hardis:org:data:import**: Allow to select current org or another when running data import/export commands
- Display Dev Hub username when listing orgs for selection

## [2.31.1] 2021-07-02

- **hardis:scratch:delete** : Display instanceUrl & last usage of scratch orgs displayed before deletion

## [2.31.0] 2021-07-02

- New command **hardis:scratch:delete** to delete scratch orgs locally referenced.

## [2.30.1] 2021-06-30

- hardis:org:connect : Propose user to open org in browser if not in CI

## [2.30.0] 2021-06-30

- Update hardis:org:retrieve:packageconfig so it allows to select an org, and to update sfdx-hardis configuration

## [2.29.0] 2021-06-29

- New command hardis:org:retrieve:sources:dx2 to assist call to force:source:retrieve using a package.xml file
- Improve hardis:project:generate:gitdelta by allowing to select commits from their description
- Use magenta to display config file updates

## [2.28.0] 2021-06-23

- CI: Check Docker image security with [trivy](https://github.com/aquasecurity/trivy)
- Avoid git error when development branch is updated

## [2.27.1] 2021-06-21

- Fix CountryCode when updating scratch org user. Default FR - France, can be updated with config defaultCountry and defaultCountryCode in .sfdx-hardis.yml

## [2.27.0] 2021-06-20

- Clean Lookup filters before force:source:push, then restore them and push again
- Manage `gitRootFolderPrefix` config property, in case the root of git repository is at a parent level than sfdx project root
- Allow to override separate deployments using config property `separateDeploymentsConfig`
- Set git config core.quotepath to false to manage special characters in git files / folders
- Run sfdx git delta at the root of the git repository
- Rename DeferSharingCalc permission set into SfdxHardisDeferSharingCalc
- New Deployment tips
- Contributing documentation

## [2.26.4] 2021-06-18

- Do not write user config when current folder is empty

## [2.26.1] 2021-06-17

- Take in account testLevel from `.sfdx-hardis.yml` in deployments

## [2.26.0] 2021-06-16

- New command hardis:project:generate:gitdelta to generate the package.xml calculated between two commits
- New command hardis:org:connect to connect to an org without selecting it (can be used to refresh expired token)
- Propose choice to to skip .gitignore & .forceignore files auto-update
- Define triggerNotification on Command class to trigger MsTeams notifs
- Update org type selection message

## [2.25.3] 2021-06-14

- Fix bug when selecting an org from outside a SFDX project folder

## [2.25.2] 2021-06-14

- Refresh VsCode Sfdx Hardis UI when creating / loading a SFDX Project

## [2.25.1] 2021-06-13

- Check if folder is a git repo before updating git config

## [2.25.0] 2021-06-12

- New parameter **keepmetadatatypes** for hardis:org:retrieve:sources:dx
- Check dependencies
  - Improve performances
  - Check application dependencies (git,openssl)

## [2.24.0] 2021-06-10

- New command **hardis:org:purge:apexlog** to purge all Apex Logs of selected org

## [2.23.0] 2021-06-07

- Manage installation key for unlocked packages installation
- Deployment: manage --canmodify SFDMU argument (define sfdmuCanDeploy in sfdx-hardis branch config file)

## [2.22.0] 2021-06-03

- New command hardis:project:clean:orgmissingitems : Remove elements that are not existing in target org (only in ReportType for now)
- hardis:project:clean:references : Remove cleaned items from package.xml files
- Externalization of method to select an org (+ reorder of list of displayed orgs)

## [2.21.0] 2021-06-02

- hardis:project:clean:references: Improve performances for removing files
- hardis:scratch:create : Shorten scratch org auto-generated name
- Authenticate to an org: Request user to set alias if not provided
- Update default gitlab-ci.yml
- New method promptProfiles

## [2.20.3] 2021-05-26

- Set prompt UI timeout to 2h instead of 5mn

## [2.20.2] 2021-05-25

- Fix call to sfdmu (add --noprompt)

## [2.20.1] 2021-05-23

- Fix scratch org listing

## [2.20.0] 2021-05-21

- hardis:work:save : Prompt user to pull from scratch org or not before saving
- Do not update package.json anymore
- hardis:scratch:create : Fix reuse scratch org prompt

## [2.19.0] 2021-05-20

- Detect when auth token is expired
- More deploy tips
- Clean ProductRequest items

## [2.18.0] 2021-05-18

- New commands

  - **hardis:org:retrieve:packageconfig**: Retrieves .sfdx-hardis.yml property installedPackaged from an existing org
  - **hardis:project:clean:emptyitems**: Delete empty items from SFD project
  - **hardis:project:clean:hiddenitems**: Delete hidden items (from managed packages) from SFDX project

- Update default values for JWT connected app creation
- Manage `--targetusername` to be taken in account for all sfdx hardis commands
- More deployment tips
- hardis:project:clean:manageditems: New `--namespace` argument
- org:retrieve:source:dx : Do not erase .gitignore, .forceignore , README.md and project-scratch-def is already existing locally
- Remove shape temp folder to avoid a force:org:create bug

## [2.17.3] 2021-05-18

- Fix .gitignore automatic update constraint

## [2.17.2] 2021-05-10

- Default init scratch org using push and not deploy
- QuickFix mergeRequest links local storage

## [2.17.0] 2021-05-10

- New command hardis:project:convert:profilestopermsets to convert all profiles into permission sets
- hardis:scratch:create : Fix permission set auto assignment when creating a scratch org (use property initPermissionSets in .sfdx-hardis.yml)

## [2.16.1] 2021-05-09

- hardis:work:save : Fix storage in config file of Merge Request info
- Update deploy tips

## [2.16.0] 2021-05-08

- hardis:project:clean:manageditems : Clean SFDX project from managed classes
- hardis:project:clean:retrievefolders: Clean/Complete SFDX project with missing folders (dashboard,email,reports)
- hardis:project:clean:standarditems : Clean SFDX project from objects with no custom within
- More deployment error tips
- New parameter websocket for all commands
- Indicating in logs when deployment is a simulation

## [2.15.1] 2021-05-02

- QuickFix hardis:work:save

## [2.15.0] 2021-04-30

- hardis:project:clean:references : New cleaning module **dashboards** removing reference to users in Dashboards sources

## [2.14.0] 2021-04-29

- Manage **manifest/packageDeployOnce.xml** : all its items that are already present in target org will not be deployed again

## [2.13.4] 2021-04-26

- New deploy tips
- Do not update local files when calling configure commands
- hardis:work:save : Fix branch update issue

## [2.13.3] 2021-04-23

- Remove PMD rule :
  - CyclomaticComplexity

## [2.13.2] 2021-04-22

- QuickFix hardis:package:version:promote --auto

## [2.13.0] 2021-04-21

- hardis:work:save
  - New parameter --nogit for expert developers who want to manage git operations themselves
  - New parameter --noclean for expert developers who want to manage clean operations themselves
- Update default Mega-Linter config

## [2.12.0] 2021-04-19

- New variable CI_DEPLOY_QUICK_ACTIONS_DUMMY
  - set to "true" in CI variables when there are QuickActions dependent of Flows that are later in publication plan
  - then set again to "false" and the deployment will pass :)
- hardis:project:clean:references : now deletes obsolete objects and objectTranslations
- hardis:work:save : More categories in interactive git add
- Improve authentication check performances
- New command hardis:config:get to return all config for project, branch or user
- New deployment errors tips

## [2.11.0] 2021-04-15

- Delete scratch org when its initialization has failed during CI
- Clean obsolete object fields and objectTranslations

## [2.10.4] 2021-04-15

- Provide password to user when creating new scratch org
- Update CI default config to allow to not delete scratch orgs (define `CI_DELETE_SCRATCH_ORG: "true"` in gitlab-ci-config.yml)
- New deploy tips: record type not found, picklist value not found

## [2.10.3] 2021-04-14

- Allow advanced user to bypass auth check (set `skipAuthCheck:true` in config/user/\*\*\*.sfdx-hardis.yml)
- Optimize check of `force:config:set restDeploy: false`
- hardis:package:version:create : Store package installation password in project config + fixes

## [2.10.2] 2021-04-14

- hardis:work:refresh : Make sure the user saved his work (commit) before merging another branch in current branch

## [2.10.1] 2021-04-11

- hardis:org:test:apex : Fix regex to new Apex Test results stdout format

## [2.10.0] 2021-04-11

- hardis:work:save : Automatic generation of split package.xml and deploymentPlan in .sfdx-hardis.yml
- hardis:work:save : Propose to export data when saving
- Remove duplicates from .gitignore and .forceignore
- Add chromium in dockerfile

## [2.9.4] 2021-04-09

- Fix refresh
- Update project cleaning references

## [2.9.3] 2021-04-08

- hardis:work:refresh : allow to refresh from another branch

## [2.9.2] 2021-04-08

- hardis:work:save : Fix issue when trying to stage & commit ignored files after project cleaning
- hardis:project:configure:auth Improve error message when unable to upload ConnectedApp on production environment
- Update default Apex PMD ruleset
- Use replace and not replaceAll for node14 compatibility

## [2.9.1] 2021-04-07

- Clean git reset before save
- Clean git stash before new task

## [2.9.0] 2021-04-06

- New command **hardis:project:create**
- Refactor project cleaning and allow to use external config files (destructiveChanges-like.xml or json)
- Fixes
  - hardis:work:save : Create destructiveChanges.xml if not existing
  - hardis:work:save : call forceSourcePull method to propose to update .forceignore if errors are found
  - hardis:project:configure:auth: call mdapi:deploy with RunLocalTests to manage production environments
  - authentication: auth only to devHub if --devhub sent
  - Disable spinner for restDeploy check

## [2.8.5] 2021-04-06

- QuickFix question icon

## [2.8.4] 2021-04-06

- Allow to skip pull before save
- New deployTip: code coverage items with 0%
- Fix DevHub auth when credential out of date
- Use latest sfdx-cli package
- Init git config only if we are not in CI

## [2.8.3] 2021-04-01

- Fix package creation
- When using VsCode UI via WebSocket, display selected values in console logs

## [2.8.2] 2021-04-01

- hardis:work:save : reset ongoing merge if existing
- Fix git reset call

## [2.8.0] 2021-03-31

- Define git user.name and user.email if not set
- Define VsCode as git merge/diff tool if none is defined
- Unstash changes (git reset) at the beginning of hardis:work:save
- Deploy destructive changes after real deployment
- **hardis:project:clean:references** now works also to remove references to content of manifest/destructiveChanges.xml
- **hardis:work:save**: Clean sfdx project while saving it
- Factorize temp directory creation

## [2.7.2] 2021-03-30

- Check user is sure to want to reuse an existing scratch org
- Fix **hardis:work:refresh**

## [2.7.1] 2021-03-29

- Fix auto-fix of .gitignore and .forceignore
- Propose to auto-update .force ignore when there is a pull issue

## [2.7.0] 2021-03-29

- Communicate with VsCode SFDX Hardis extension via WebSocket if server is found
- Send user input prompts to VsCode UI if WebSocket server found
- Send refreshStatus notifications when context is updated
- Arrange some messages for better display on UI

## [2.6.0] 2021-03-28

- New command **hardis:project:clean:references** to clean SFDX project from data.com license references
- **hardis:scratch:create**: Load sfdmu workspace `scripts/data/ScratchInit` if existing in , to initialize scratch org data

## [2.5.0] 2021-03-28

- New command **hardis:source:push**
- New command **hardis:source:pull**
- Various mini-fixes
- Move deploymentPlan.json within .sfdx-hardis.json
- Retry management for execCommand function. ex: `retry: {retryDelay: 30,retryStringConstraint: 'some string present in output', retryMaxAttempts: 5}`

## [2.4.0] 2021-03-27

- Add sfdmu & sfdx-git-delta in dependencies & Dockerfile
- Import data with sfdmu
- Manage data import steps in `deploymentPlan.json`
- New command **hardis:org:data:export**
- New command **hardis:org:data:import**

## [2.3.0] 2021-03-26

- hardis:work:save: Do not git add manifest files when they have not been updated
- Select type of org to connect: enhance label
- Multi-Select default to 9999 items displayed
- Display tips about deployment failures when they happen
- Create scratch org: When DeferSharingCalc in features, suspend and resume sharing calc during force:source:push
- Allow to define a file `manifest/deploymentPlan.json` to split the deployment into separate package.xml files

Example:

```json
{
  "packages": [
    {
      "label": "SharingRulesAccount",
      "packageXmlFile": "splits/packageXmlSharingRulesAccount.xml",
      "order": 10,
      "waitAfter": 60
    },
    {
      "label": "SharingRulesVisit__c",
      "packageXmlFile": "splits/packageXmlSharingRulesAccountVisit__c.xml",
      "order": 10
    }
  ]
}
```

## [2.2.1] 2021-03-23

- QuickFix 2.2.1
- Use RunLocalTests when deploying ConnectedApp metadata to production org

## [2.2.0] 2021-03-23

- Enhance security by encrypting SSH private key

## [2.1.7] 2021-03-22

- More categories for Interactive Git Add (Aura,LWC, Tech Config)
- Auto-update .forceignore
- Fix `hardis:org:test:apex`

## [2.1.6] 2021-03-20

- Fix org authentication check

## [2.1.5] 2021-03-19

- Unlimited list of items displayed during interactive git add
- Uniformize prompts to user

## [2.1.4] 2021-03-17

- Deploy with --ignorewarnings

## [2.1.3] 2021-03-17

- Fix hardis:retrieve:sources:dx when not in a DX project
- Fix deloyment of Connected App in production
- Display more options by page during interactive git add
- Sort files to git add by group and manage preselection

## [2.1.2] 2021-03-14

- Improve package installation
  - Allow to install a package not listed in sfdx-hardis
  - Allow to configure automatic installation during deployments, or not
  - Allow to configure automatic installation during scratch org initialisation, or not
- Reformat strings when no spaces are allowed in a user input

## [2.1.1] 2021-03-12

- Fix **hardis:scratch:create** when initDataRequests

## [2.1.0] 2021-03-10

- New command **hardis:data:tree:export**
- **scratch:create**: Import init data using .sfdx-hardis.yml `initDataRequests` property
- **scratch:create**: Assign to permission set (or PS groups) using .sfdx-hardis.yml `initPermissionSets` property

## [2.0.0] 2021-03-09

- New command **hardis:package:create** to create Managed and Unlocked packages
- Migrate from tslint to eslint
- Fix dependencies hell
- Fix **hardis:org:purge:flow** with new result format [(#49)](https://github.com/hardisgroupcom/sfdx-hardis/issues/49)

## [1.6.1] 2021-03-09

- Update sfdx-project.json when installing a package
- Refresh env & scratch org if same scratch org is reused
- Update default files for CI & monitoring projects
- Do not deploy packages from hardis:project:deploy:sources:dx when we are in --check mode !
- Better output display for hardis:org:test:apex

## [1.6.0] - 2021-03-08

- New package commands
  - **hardis:package:install**
  - **hardis:package:version:create**
  - **hardis:package:version:list**

## [1.5.1] - 2021-03-07

- Use shared Mega-Linter configuration

## [1.5.0] 2021-03-05

- New command **hardis:org:select**
- New command **hardis:work:resetselection**
- **hardis:work:save**: Upgrade package.xml and destructiveChanges.xml from git diff
- Improve console logging of git operations

## [1.4.1] 2021-03-03

- Update default gitlab-ci.yml
- rename commands:
  - **hardis:work:new**
  - **hardis:work:refresh**
  - **hardis:work:save**
- cosmetic enhancements

## [1.4.0] 2021-02-28

- New work commands to make easier non technical users to use Hardis CI
  - **hardis:work:task:new**
  - **hardis:work:task:save**
  - **hardis:work:task:refresh**

## [1.3.6] 2021-02-26

- Quick fix hardis:org:configure:monitoring + colors

## [1.3.5] 2021-02-26

- Workaround when --soapdeploy argument is not available

## [1.3.4] 2021-02-25

- Reuse msTeamsWebhookUrl during sfdx:org:configure:monitoring prompts
- Allow to override CONFIG_BRANCH to get forced .sfdx.hardis.BRANCH.yml

## [1.3.3] 2021-02-24

- Soap option for force:mdapi:deploy

## [1.3.2] 2021-02-24

- Guide user to assign rights to Connected App in **sfdx:org:configure:monitoring**

## [1.3.1] 2021-02-24

- Manage git clone & push for **sfdx:org:configure:monitoring**
- Manage upload of connected app metadata for **sfdx:org:configure:monitoring**

## [1.3.0] 2021-02-23

- #30: Remove use of sfdx-node
- New command **sfdx:project:deploy:sources:metadata**
- Generate .cache folder only when necessary
- New command **sfdx:org:configure:monitoring**

## [1.2.0] 2021-02-21

- #24: Change the way of listing installed packages
- #26: New command sfdx hardis:project:configure:deployments to configure Connected app
- #27: Check in manifest folder for package.xml
- Auto-generate **alpha** version of plugin package and associated docker image when publishing from branch **alpha**
- Manage cache storage for CI dependent jobs (cache, artifacts)
  - .cache/sfdx-hardis/.sfdx
  - .sfdx
  - config/user
- Improve org authentication
- New command **hardis:org:test**
  - Test org coverage and fail if < 75%
- Installed package management
  - Factorize method
  - Install packages during hardis:project:deploy:sources:dx
- Allow to reuse scratch org if previous creation failed. Force using --forcenew
- Improve auto-update of local project sfdx-hardis files
- Improve console logs
- Allow to store DevHubSfdxClientId in user sfdx-hardis.yml ( in /user folder)

## [1.1.3] 2021-02-17

- Fix cases when directory is not git

## [1.1.0] 2021-02-17

- New command **hardis:project:deploy:sources:dx** (alpha)
- New command **hardis:project:audit:apiversion**

## [1.0.1] 2021-02-15

- Fix auth:login to avoid DevHub auth when not necessary

## [1.0.0] 2021-02-15

- New command **hardis:scratch:create**
- Advanced project initialization using `--shape` argument for `sfdx hardis:org:retrieve:sources:dx`
- Automatic generation of .sfdx-hardis\*.yml configuration files
- Automatic update of project package.json to add sfdx-hardis utilities

## [0.5.10] 2021-02-12

- Allow purges to fail without making sfdx command fail

## [0.5.5] 2021-02-10

- Check if installed sfdx-hardis is the latest version, else display a message to advise the user to upgrade to latest

## [0.5.4] 2021-02-09

- Fixes:
  - `hardis:org:purge:flow`: Do not crash in case the Flow is not deletable

## [0.5.2] 2021-02-07

- Fixes:
  - `--no-prompt` argument is ignored

## [0.5.1] 2021-02-04

- Fixes:
  - Add more items to metadatas not convertible to sfdx sources
  - Issue when using --sandbox argument

## [0.5.0] 2021-02-03

- New command `hardis:project:audit:callincallout`: Audit sfdx project (or metadatas) sources to list all CallIns and CallOuts from Apex / Triggers code parsing
- New command `hardis:project:audit:remotesites`: Audit sfdx project (or metadatas) sources to list all remote site settings of an org

## [0.4.1] 2021-02-01

- Fix: Manage Hooks only from hardis namespace commands

## [0.4.0] 2021-02-01

- Send MS Teams notifications if set environment variable MS_TEAMS_WEBHOOK_URL or msTeamsWebhookUrl in .sfdx-hardis.yml

## [0.3.1] 2021-01-31

- Always regenerate full package.xml before retrieving metadatas

## [0.3.0] 2021-01-31

- Build and upload nvuillam/sfdx-hardis docker image when releasing a new version
- New command force:auth:login + manage login using JWT for CI

## [0.2.0] 2021-01-31

- New command **sfdx hardis:org:retrieve:sources:metadata** : Retrieve all metadata from an org

## [0.1.1] 2021-01-31

- New command **sfdx hardis:org:retrieve:sources:dx** : Create SFDX project from remote org

## [0.0.1] 2021-01-26

- New command **sfdx hardis:org:purge:flow** : Purge Obsolete flow versions to avoid the 50 max versions limit
