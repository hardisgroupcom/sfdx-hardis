---
title: Initialize scratch orgs and sandboxes
description: With sfdx-hardis, define once the steps that set up a new scratch org or sandbox (packages, sources, permission sets, Apex scripts, data, commands) and edit them from VS Code
---

<!-- markdownlint-disable MD013 -->

## Initialize scratch orgs and sandboxes (optional)

A new scratch org or developer sandbox is empty: it needs the project packages, the sources, the permission sets of the team, a few Apex scripts and some test data before anyone can work in it. sfdx-hardis runs these **org initialization steps** for you, in the order your project defines.

This step is optional: without any configuration, a new scratch org still gets the project packages and sources.

- [When the steps run](#when-the-steps-run)
- [Edit the steps from VS Code](#edit-the-steps-from-vs-code)
- [Step types](#step-types)
- [The scratch org definition](#the-scratch-org-definition)
- [Configuration reference](#configuration-reference)
- [Projects configured before orgInitSteps](#projects-configured-before-orginitsteps)

### When the steps run

| Situation                                                                     | Steps that run                                                                                                       |
|-------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------|
| [hardis:scratch:create](hardis/scratch/create.md) creates a new scratch org   | Every enabled step that applies to scratch orgs                                                                      |
| The [scratch org pool](salesforce-devops-setup-scratch-org-pool.md) is filled | The steps with **Run when filling the pool** (all of them by default), so an org taken from the pool is ready to use |
| A scratch org is taken from the pool (New User Story, CI jobs)                | The steps without **Run when filling the pool**                                                                      |
| [hardis:org:create](hardis/org/create.md) creates a new sandbox               | Every enabled step that applies to sandboxes                                                                         |
| [hardis:org:init](hardis/org/init.md) on an existing org                      | The steps you pick, among the ones that apply to that org                                                            |

New User Story never initializes an existing sandbox. Its metadata comes from a [backpromote](salesforce-devops-backpromote.md), and **Run now** in the Org Initialization panel (or `sf hardis:org:init`) runs the other steps when you need them.

`hardis:org:init` refuses production orgs.

### Edit the steps from VS Code

Open **Org Initialization** from the sfdx-hardis commands of the VS Code extension.

![Org Initialization panel](assets/images/org-initialization.png)

- The **Steps** tab lists the steps in their run order. Move them up and down, switch them on or off, and open one to edit it.
- **Add step** creates a step of any [type](#step-types).
- **Run now** runs the selected steps on the org you pick, with `sf hardis:org:init`.
- The **Scratch org definition** tab edits `config/project-scratch-def.json` and the scratch org duration.

The panel writes `orgInitSteps` in `config/.sfdx-hardis.yml`.

### Step types

| Type                                               | What it does                                                                                                                                                                                                                                                                                                           | Org types        |
|----------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------|
| `install-packages`                                 | Installs the packages of `installedPackages` (on a scratch org, not the ones with `installOnScratchOrgs: false`)                                                                                                                                                                                                       | scratch, sandbox |
| `deploy-sources`                                   | Pushes the project sources (deploys them in CI when `CI_SCRATCH_MODE=deploy`)                                                                                                                                                                                                                                          | scratch only     |
| `assign-permission-sets`                           | Assigns permission sets or permission set groups to the org user                                                                                                                                                                                                                                                       | scratch, sandbox |
| `apex`                                             | Runs an anonymous Apex script                                                                                                                                                                                                                                                                                          | scratch, sandbox |
| `data`                                             | Imports an SFDMU workspace of `scripts/data`                                                                                                                                                                                                                                                                           | scratch, sandbox |
| `command`                                          | Runs a command line. sf commands without `--target-org` target the org being initialized                                                                                                                                                                                                                               | scratch, sandbox |
| `run-batch`, `schedule-batch`, `publish-community` | Same as the [deployment actions](salesforce-devops-work-on-user-story-deployment-actions.md) of the same type                                                                                                                                                                                                          | scratch, sandbox |
| `user-access-policy`, `browser`                    | Same as the deployment actions [User Access Policies](salesforce-devops-work-on-user-story-deployment-actions-user-access-policy.md) and [Browser](salesforce-devops-work-on-user-story-deployment-actions-browser.md): activate the policies `deploy-sources` left in Design, apply a Setup setting with Browserforce | scratch, sandbox |
| A custom function                                  | A [custom function](salesforce-devops-work-on-user-story-custom-functions.md) declared without a deployment phase                                                                                                                                                                                                      | scratch, sandbox |

`install-packages`, `deploy-sources` and `assign-permission-sets` only exist in org initialization steps: deployments already install packages and deploy sources, and a permission set assignment only reaches the user running it.

Each step also has:

- **Enabled**: a switched off step stays in the list and never runs.
- **Org types**: scratch orgs, sandboxes, or both.
- **Continue on error** (`allowFailure`): a failed step is reported as a warning and the next steps run. Without it, a failure stops the initialization.
- **Run when filling the pool** (`runAtPoolFill`, on by default).
- **Wait for** (`waitFor`): SOQL conditions the step waits for after it succeeded. See [Wait for an org condition](#wait-for-an-org-condition).

While the steps run, `SF_TARGET_ORG`, `SFDX_HARDIS_ORG_USERNAME` and `SFDX_HARDIS_ORG_TYPE` (`scratch` or `sandbox`) point to the org, so your scripts know where they run.

### Wait for an org condition

Some work goes on in the org after the step that started it ends: permission set group recalculation, decision table activation, Apex jobs queued by the sources, a feature provisioned after a settings deployment. The next step then passes or fails depending on timing. Add `waitFor` to the step that starts the work: once it succeeded, its SOQL conditions are checked in order, and the next step starts when they are all met.

```yaml
orgInitSteps:
  - id: deploy-sources
    label: Deploy project sources
    type: deploy-sources
    waitFor:
      # Permission set groups recalculated
      - soql: "SELECT Id FROM PermissionSetGroup WHERE Status != 'Updated'"
        until: no-rows          # or has-rows
      # Apex jobs queued by the sources done
      - soql: "SELECT Id FROM AsyncApexJob WHERE Status IN ('Queued','Preparing','Processing','Holding')"
        until: no-rows
        useToolingApi: false    # default false
        pollIntervalSeconds: 15 # default 15, minimum 5
        waitTimeoutMinutes: 30  # default 30
```

- The first check runs at once, then one every `pollIntervalSeconds`.
- `until: no-rows` waits until the query returns no row, `until: has-rows` until it returns at least one. Without `useToolingApi`, a `SELECT COUNT()` query counts its total.
- When `waitTimeoutMinutes` is reached, the step fails with the row count of the last check. With `allowFailure: true` the next steps still run.
- A query that cannot succeed (unknown object or field, malformed query, missing access) fails the step at once. Other errors are tolerated for 2 checks in a row.
- A failed step does not wait: its error is reported as is.
- The work started by the sources of a scratch org taken from the pool is not a step: put the `waitFor` on the first step with `runAtPoolFill: false`.

To wait for rows of the user that initializes the org, such as its own permission set or permission set license assignment, write `{{orgUsername}}` inside a quoted string of the query. Each check replaces it with the username of the org being initialized, in a synchronous run and on every `--resume`, so rows of another user never meet the condition:

```yaml
orgInitSteps:
  - id: assign-access
    label: Assign access to the deploying user
    type: assign-permission-sets
    parameters:
      permissionSets:
        - ExampleAccess
    waitFor:
      - soql: "SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = 'ExampleAccess' AND Assignee.Username = '{{orgUsername}}' LIMIT 1"
        until: has-rows
      - soql: "SELECT Id FROM PermissionSetLicenseAssign WHERE PermissionSetLicense.DeveloperName = 'ExampleUserPsl' AND Assignee.Username = '{{orgUsername}}' LIMIT 1"
        until: has-rows
```

- Quotes and backslashes in the username are escaped, so the value always stays one string literal.
- Queries without `{{orgUsername}}` run as written.
- Without an org username, a condition with `{{orgUsername}}` fails at once, without a query.

`waitFor` works the same on [deployment actions](salesforce-devops-work-on-user-story-deployment-actions.md#wait-for-an-org-condition), except `{{orgUsername}}`: deployment actions and `deploymentWaitFor` have no org initialization user, so such a condition fails at once.

### The scratch org definition

`config/project-scratch-def.json` defines the edition, the features and the settings of the scratch orgs. The panel shows a form for the main fields and a JSON editor for `settings`, and checks the file against the Salesforce CLI schema before saving it.

- **Language, country and release** are picked from lists read from your default Dev Hub (or your default org): its user languages and countries, and its API versions with their release names.
- **Features** are picked from the list Salesforce CLI knows, with a number field for the ones that take one (`MaxApexCodeSize`...). **Import from an org shape** creates an [org shape](https://developer.salesforce.com/docs/atlas.en-us.sfdx_dev.meta/sfdx_dev/sfdx_dev_shape_intro.htm) of an org and adds its features. Org Shape must be enabled in that org and in the Dev Hub.
- **Settings** can be imported from any connected org, production included: pick the settings types, the panel reads them with the Metadata API and merges them into the definition. Check them before saving, some values cannot be set on a scratch org.
- **Org shape**: pick the active org shape the scratch orgs are created from (`scratchOrgShape`, overridden by the `SCRATCH_ORG_SHAPE` variable). It belongs to a major branch: the panel writes it in `config/branches/.sfdx-hardis.<branch>.yml`, and a scratch org uses the shape of the branch its User Story started from, or none. With an org shape, the definition needs no edition. Importing the features of an org shape is different: it copies them into the definition, and the scratch orgs are still created from the edition.
- The **Documentation** buttons open the Salesforce pages that list the features and the settings.

The panel reads these values with [hardis:config:org-init](hardis/config/org-init.md) (`--org-values`, `--import-settings`, `--import-features-from-shape`).

[hardis:scratch:create](hardis/scratch/create.md) runs the same check before it asks the Dev Hub for an org, and lists every issue it finds.

### Configuration reference

```yaml
orgInitSteps:
  - id: install-packages
    label: Install packages
    type: install-packages
    orgTypes: [scratch]
  - id: deploy-sources
    label: Deploy project sources
    type: deploy-sources
    orgTypes: [scratch]
  - id: assign-permsets
    label: Assign permission sets
    type: assign-permission-sets
    parameters:
      permissionSets:
        - PS_Admin
        - PS_Sales
  - id: init-custom-settings
    label: Initialize custom settings
    type: apex
    parameters:
      apexScript: scripts/apex/init-custom-settings.apex
    allowFailure: true
  - id: load-accounts
    label: Load test accounts
    type: data
    parameters:
      sfdmuProject: ScratchInit
    runAtPoolFill: false
```

List the steps and their ids with `sf hardis:config:org-init --json`, and run some of them with `sf hardis:org:init --steps assign-permsets,load-accounts`.

### Projects configured before orgInitSteps

When `orgInitSteps` is not defined, sfdx-hardis builds the steps from the older properties, in the order they always ran:

1. `installedPackages` (scratch orgs)
2. The project sources (scratch orgs)
3. `initPermissionSets` (both, a failure does not stop the initialization)
4. `scratchOrgInitApexScripts` (scratch orgs) and `sandboxOrgInitApexScripts` (sandboxes)
5. `scripts/data/ScratchInit` (scratch orgs) and `scripts/data/SandboxInit` (sandboxes), when the folders exist
6. `dataPackages` entries with `importInSandboxOrgs: true` (both)

The Org Initialization panel shows that list. The first save writes `orgInitSteps` and removes `initPermissionSets`, `scratchOrgInitApexScripts` and `sandboxOrgInitApexScripts`. Once `orgInitSteps` exists, the older properties are ignored for org initialization.

All these steps now run when the scratch org pool is filled. Before, the pool only installed the packages and the rest ran when someone took the org. A scratch org filled by an older sfdx-hardis version gets every step when someone takes it.

The pool job pushes the sources from its own runner, and stores the commit and the branch they came from with the org. When you take a scratch org from the pool:

1. If your branch is on another commit, sfdx-hardis deploys what changed between the two (with deletions), so the org matches your branch. When that commit is not in your local history, it fetches the branch of the pool job first (the branch your User Story started from), and deploys every source again if the commit is still missing.
2. It resets the source tracking (`sf project reset tracking`), so a pull only lists the changes made after you took the org.

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course does this, click by click, on an org of your own:

- [Lab 3.1 - Configure the CI/CD pipeline up to production](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-1-configure-the-pipeline-up-to-production/)

<!-- training-links:end -->
