---
title: Configure overwrite management on a Salesforce CI/CD Project
description: With sfdx-hardis, learn how to use package-no-overwrite.xml to protect metadata that is maintained directly in a Salesforce org from being overwritten by CI/CD deployments
---

<!-- markdownlint-disable MD013 MD033 -->

## Overwrite management

- [What is overwrite management?](#what-is-overwrite-management)
- [package-no-overwrite.xml](#package-no-overwritexml)
  - [How it works](#how-it-works)
  - [When to use it](#when-to-use-it)
  - [Setup](#setup)
  - [Wildcard support](#wildcard-support)
  - [Reports and Dashboards: the folder is ignored when matching](#reports-and-dashboards-the-folder-is-ignored-when-matching)
  - [Configuration options](#configuration-options)
  - [Example](#example)
- [package-deploy-on-change-only.xml](#package-deploy-on-change-onlyxml)
  - [What is compared](#what-is-compared)
  - [Set it up](#set-it-up)
  - [When the job stops](#when-the-job-stops)
  - [Options](#options)
  - [Limits](#limits)

---

### What is overwrite management?

On most Salesforce projects, **certain metadata types are intentionally maintained directly in the org** via Setup (e.g. production-only credentials, reports managed by business users, org-specific configurations). Deploying these metadata types via CI/CD risks overwriting changes made directly in the org.

**Overwrite management** lets you declare which metadata items should be **deployed only the first time** (when they don't yet exist in the target org) and **left untouched on subsequent deployments**, even if they are tracked in your `package.xml`.

This is controlled by the file `manifest/package-no-overwrite.xml`.

A second file, `manifest/package-deploy-on-change-only.xml`, answers another need: the repository stays the reference, but an item is **not sent again when the org already has the same content**.

| You want to...                                                                      | File                                |
|:------------------------------------------------------------------------------------|:------------------------------------|
| Create the item once, then let the org own it                                       | `package-no-overwrite.xml`          |
| Keep deploying the item from the repository, but only when its content is different | `package-deploy-on-change-only.xml` |

An item listed in both files follows `package-no-overwrite.xml`.

---

### package-no-overwrite.xml

#### How it works

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#eaf5fe", "primaryTextColor": "#032d60", "primaryBorderColor": "#0176d3", "lineColor": "#0176d3", "secondaryColor": "#f3f3f3", "tertiaryColor": "#ffffff", "fontFamily": "Salesforce Sans, Arial, sans-serif"}}}%%
flowchart TD
    START([Deployment starts]) --> GEN_ORG[Generate full package.xml<br/>from target org metadata]

    GEN_ORG --> INTERSECT["Find items that are BOTH:<br/>• listed in package-no-overwrite.xml<br/>• already existing in the target org"]

    INTERSECT --> REMOVE["Remove those items from<br/>the deployment package.xml"]

    REMOVE --> DEPLOY["Deploy remaining package.xml<br/>• protected items deploy only on first run<br/>• unprotected items always deploy"]

    DEPLOY --> END([Deployment proceeds])

    classDef sfStart fill:#d8edff,stroke:#032d60,color:#032d60,stroke-width:3px
    classDef sfAction fill:#eaf5fe,stroke:#0176d3,color:#032d60,stroke-width:1.5px
    classDef sfResult fill:#fef0cd,stroke:#fe9339,color:#5f3e02,stroke-width:1.5px

    class START,END sfStart
    class GEN_ORG,INTERSECT,REMOVE sfAction
    class DEPLOY sfResult
```

The rule applied by `package-no-overwrite.xml` is:

> **An item listed in `package-no-overwrite.xml` is deployed the first time it does not yet exist in the target org. Once it exists in the org, it will never be overwritten by CI/CD: it must be maintained manually via Salesforce Setup.**

In practice, during each deployment:

1. sfdx-hardis reads `manifest/package-no-overwrite.xml`
2. It queries the target org to build its full metadata inventory
3. Items that appear in **both** `package-no-overwrite.xml` **and** the target org are removed from the deployment package
4. The remaining package is deployed: no org-side customizations are overwritten

The job logs describe each of these steps:

- the target org content listing, to detect which `package-no-overwrite.xml` items already exist there;
- per metadata type, how many items already exist in the target org and will be protected (not overwritten), while items absent from the org are created by the deployment;
- per metadata type, how many items are skipped because they are protected, and how many remain to deploy;
- the full list of protected items, written to a `calculated-package-no-overwrite.xml` file (its path is shown in the log);
- the final `package.xml` to deploy, displayed after all package filtering steps (or summarized when it holds more than 100 items).

#### See what is protected in the Pull Request

The validation and deployment Pull Request comments have a folded **Protected by package-no-overwrite.xml** section when the Pull Request contains protected items. It says how many items already in the target org are not overwritten, and how many are created this once, with a table splitting them per metadata type.

![Protected metadata section of a validation Pull Request comment](assets/images/screenshot-package-no-overwrite-pr-comment.png)

The same comment opens on its verdict and a table of checks: the Metadata line counts what the deployment creates, updates and deletes, and a folded table splits the components per metadata type:

![Validation Pull Request comment with the components per metadata type and the protected metadata](assets/images/screenshot-deployment-components-pr-comment.png)

The `deployment-components.xlsx` file of the job artifacts lists every component by name. A protected item has the status **Not overwritten**, or **Created** when it did not exist in the target org yet, and the name of the `package-no-overwrite.xml` file in the **No-overwrite** column. A component that failed has the error of Salesforce in the **Reason** column and how to solve it in the **Tip** column.

![deployment-components.xlsx report of a validation job](assets/images/screenshot-deployment-components-xlsx.png)

#### When to use it

Use `package-no-overwrite.xml` for metadata that:

- Contains **org-specific values** that differ between environments (e.g. authentication URLs in Named Credentials, Remote Site Settings)
- Is **managed by business users directly in production** and should not be reset by deployments (e.g. Reports, Dashboards)
- Contains **hardcoded org references** that cannot be templated (e.g. Connected Apps with OAuth settings, SAML SSO configs)
- Was **initially deployed once** but must be free to evolve independently per org

Common metadata types to protect:

| Metadata type                              | Reason                                                                                                                                   | Scope recommendation |
|:-------------------------------------------|:-----------------------------------------------------------------------------------------------------------------------------------------|:---------------------|
| `ConnectedApp`                             | Contains org-unique OAuth settings                                                                                                       | All (`*`)            |
| `ExternalCredential`                       | Named Credentials v2 (API 57.0+): defines auth protocol and named principals; actual secrets are org-specific and stored at runtime only | All (`*`)            |
| `NamedCredential`                          | Endpoint URLs and auth references vary per environment                                                                                   | All (`*`)            |
| `ExtlClntAppGlobalOauthSettings`           | External Client Apps (API 59.0+): contains OAuth consumer key and consumer secret, highly sensitive, never overwrite                     | All (`*`)            |
| `RemoteSiteSetting`                        | URLs differ between orgs                                                                                                                 | All (`*`)            |
| `ApprovalProcess`                          | May reference usernames specific to that org                                                                                             | All (`*`)            |
| `SamlSsoConfig`                            | SSO configuration is org/IdP-specific                                                                                                    | All (`*`)            |
| `Dashboard` / `Report`                     | Managed by business users directly in production                                                                                         | All (`*`)            |
| `WaveApplication` / `WaveDashboard` / etc. | CRM Analytics items managed in production                                                                                                | All (`*`)            |
| `FlexiPage`                                | Only those embedding hardcoded dashboard or record IDs per org                                                                           | Named items only     |
| `CustomApplication`                        | Only those embedding hardcoded dashboard IDs per org                                                                                     | Named items only     |

#### Setup

1. Create the file `manifest/package-no-overwrite.xml` at the root of your Salesforce project
2. Use the **same XML format as `package.xml`**
3. List the metadata types and members to protect (see [Wildcard support](#wildcard-support) below)
4. Commit the file to your repository

> The file was formerly named `packageDeployOnce.xml`. Both names are still recognized for backward compatibility, but `package-no-overwrite.xml` is the current standard.

#### View it in VS Code

In [VS Code SFDX Hardis](https://marketplace.visualstudio.com/items?itemName=NicolasVuillamy.vscode-sfdx-hardis), open the **DevOps Pipeline**, then the package files menu of its header (the second menu), and choose **No Overwrite** **(2)**.

![Package files menu of the DevOps Pipeline](assets/images/annotated/vscode-guide/pipeline-packages-menu.png)

The package viewer lists the protected metadata types, with **All** when every member of a type is protected. **Edit mode** adds or removes types and members without writing XML.

![package-no-overwrite.xml in the package viewer of VS Code SFDX Hardis](assets/images/vscode-guide/package-no-overwrite.png)

#### Wildcard support

Member entries support three matching modes:

| Pattern                               | Meaning                                        | Example                       |
|:--------------------------------------|:-----------------------------------------------|:------------------------------|
| `*`                                   | Match **all** members of that type             | `<members>*</members>`        |
| `prefix*` or `*suffix` or `part*part` | Match members whose name fits the glob pattern | `<members>*__dlm</members>`   |
| Exact name                            | Match only that specific member                | `<members>MyReport</members>` |

Glob patterns use `*` as a wildcard that matches any sequence of characters. Multiple patterns can be mixed within the same `<types>` block.

```xml
<!-- Protect all Data Cloud (DLM) objects, matched by suffix wildcard -->
<types>
  <members>*__dlm</members>
  <name>CustomObject</name>
</types>

<!-- Protect all fields on DLM objects -->
<types>
  <members>*__dlm.*</members>
  <name>CustomField</name>
</types>
```

#### Reports and Dashboards: the folder is ignored when matching

The API name of a `Report` or of a `Dashboard` is unique in the whole org, so `Mercury/My_Report` and `Global_Follow_up/My_Report` are the **same** component, stored in one folder or in the other. sfdx-hardis matches these two types on their API name only, so a report listed in `package-no-overwrite.xml` stays protected even when your sources place it in a folder different from the one it currently sits in the target org.

The same rule explains a deployment behavior that surprises many teams: listing the **same** report or dashboard API name under two folders in your `package.xml` does not create two components. The deployment moves the single existing component into the folder of the last deployed member, and moves it again at every deployment. sfdx-hardis warns about it before deploying:

```text
9 item(s) of the deployment package use the same API name in several folders

Type    | API name  | Folders
Report  | My_Report | Mercury/Global_Follow_up/My_Report, Mercury/My_Report
```

When you see this warning, keep a single folder per API name in your sources and in `package.xml`.

Note that a nested source path such as `reports/Mercury/Global_Follow_up/My_Report.report-meta.xml` does not create a subfolder of `Mercury` in the org: the report lands in a top-level folder named `Global_Follow_up`.

#### Configuration options

| Configuration                                  | Description                                                                                                                                    |
|:-----------------------------------------------|:-----------------------------------------------------------------------------------------------------------------------------------------------|
| `packageNoOverwritePath` in `.sfdx-hardis.yml` | Override the path to the file for a specific branch (e.g. `manifest/package-no-overwrite-main.xml` in `config/branches/.sfdx-hardis.main.yml`) |
| `PACKAGE_NO_OVERWRITE_PATH` env variable       | Override the file path at pipeline level                                                                                                       |
| `SKIP_PACKAGE_DEPLOY_ONCE=true` env variable   | Disable `package-no-overwrite.xml` processing entirely for a specific run                                                                      |

Example branch-level override in `config/branches/.sfdx-hardis.production.yml`:

```yaml
packageNoOverwritePath: manifest/package-no-overwrite-production.xml
```

This allows you to define stricter protections for production while keeping a more permissive list for lower environments.

#### Example

```xml
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
  <!-- Approval processes can contain references to usernames specific to this org -->
  <types>
    <members>*</members>
    <name>ApprovalProcess</name>
  </types>
  <!-- Connected Apps contain org-unique OAuth settings and must never be overwritten -->
  <types>
    <members>*</members>
    <name>ConnectedApp</name>
  </types>
  <!-- Apps that embed hardcoded dashboard IDs managed directly in production -->
  <types>
    <members>DeclareWork</members>
    <members>Facturation</members>
    <members>SomeApp2</members>
    <name>CustomApplication</name>
  </types>
  <!-- Dashboards are published and managed directly in production by business users -->
  <types>
    <members>*</members>
    <name>Dashboard</name>
  </types>
  <!-- FlexiPages that embed Dashboard IDs hardcoded per org -->
  <types>
    <members>Accueil_administrateur</members>
    <members>Accueil_administratif</members>
    <members>Accueil_Commerciaux</members>
    <members>Accueil_Direction</members>
    <members>Accueil_Recrutement</members>
    <name>Flexipage</name>
  </types>
  <!-- Named Credentials contain auth info that differs between environments -->
  <types>
    <members>*</members>
    <name>NamedCredential</name>
  </types>
  <!-- Profiles: prefer Permission Sets, let Profiles be maintained manually in org -->
  <types>
    <members>*</members>
    <name>Profile</name>
  </types>
  <!-- Remote Site Settings URLs differ between dev, uat, preprod, and production -->
  <types>
    <members>*</members>
    <name>RemoteSiteSetting</name>
  </types>
  <!-- Reports are managed directly in production by business users -->
  <types>
    <members>*</members>
    <name>Report</name>
  </types>
  <!-- SSO configuration must be performed directly in org Setup -->
  <types>
    <members>*</members>
    <name>SamlSsoConfig</name>
  </types>
  <!-- CRM Analytics (Wave) items managed directly in production -->
  <types>
    <members>*</members>
    <name>WaveApplication</name>
  </types>
  <types>
    <members>*</members>
    <name>WaveDashboard</name>
  </types>
  <types>
    <members>*</members>
    <name>WaveDataflow</name>
  </types>
  <types>
    <members>*</members>
    <name>WaveDataset</name>
  </types>
  <types>
    <members>*</members>
    <name>WaveRecipe</name>
  </types>
  <types>
    <members>*</members>
    <name>WaveXmd</name>
  </types>
  <version>53.0</version>
</Package>
```

---

### package-deploy-on-change-only.xml

An item listed in `manifest/package-deploy-on-change-only.xml` is deployed only when its content differs from the target org. Use it for metadata that is slow or disruptive to deploy again for nothing:

- `SharingRules`: a deployment can start a sharing recalculation.
- `UserAccessPolicy`: every deployment puts an active policy back to the **Design** status, so it stops granting access until it is [activated again](salesforce-devops-work-on-user-story-deployment-actions-user-access-policy.md).

During each validation and each deployment, sfdx-hardis:

1. Takes the items of the deployment package that the file lists. When there is none, the org is not contacted.
2. Retrieves them from the target org into a temporary folder. Your repository files are not touched.
3. Compares them with your sources, after the [replacement rules](salesforce-devops-config-replacement-rules.md) changed them for the target org.
4. Removes the identical ones from the deployment package. The different ones and the ones the org does not have yet are deployed.

The Pull Request comment counts them in a folded **Already identical in the target org** section, and the `deployment-components.xlsx` report gives them the status **Identical in org**.

#### What is compared

| Difference between the repository and the org                                            | Result                  |
|:-----------------------------------------------------------------------------------------|:------------------------|
| Indentation, line endings, XML comments, order of different XML tags                     | Identical, not deployed |
| XML header, `apiVersion` lower in the repository than in the org                         | Identical, not deployed |
| `apiVersion` higher in the repository than in the org                                    | Different, deployed     |
| A character written as a code on one side only (`&#39;` and `'`)                         | Identical, not deployed |
| An empty tag (`<description/>` or `xsi:nil`) that the repository does not have           | Identical, not deployed |
| `<allInternalUsers/>`, or another "all users" sharing tag, that only one side has        | Different, deployed     |
| The `status` of a `UserAccessPolicy`, reset by any deployment                            | Identical, not deployed |
| A field, a sharing rule, a label... that only the org has                                | Identical, not deployed |
| Any other XML value, spaces included, or the order of repeated tags (picklist values...) | Different, deployed     |
| A tag with a value that only one side has, even when it is a default value               | Different, deployed     |
| An empty tag that only the repository has: it can be there to clear a value              | Different, deployed     |
| The code, or a file that only one side has in a bundle                                   | Different, deployed     |

A custom label is compared alone, not with the whole labels file.

#### Set it up

Create `manifest/package-deploy-on-change-only.xml` with the format of `package.xml`, and commit it. The [wildcards](#wildcard-support) are the ones of `package-no-overwrite.xml`.

```xml
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
  <types>
    <members>*</members>
    <name>SharingCriteriaRule</name>
  </types>
  <types>
    <members>*</members>
    <name>SharingGuestRule</name>
  </types>
  <types>
    <members>*</members>
    <name>SharingOwnerRule</name>
  </types>
  <types>
    <members>*</members>
    <name>SharingRules</name>
  </types>
  <types>
    <members>*</members>
    <name>UserAccessPolicy</name>
  </types>
  <version>62.0</version>
</Package>
```

> List the child types too. A `package.xml` usually names each rule (`SharingOwnerRule`, `SharingCriteriaRule`...) besides `SharingRules`, and an item that the file does not list is always deployed.

The former name `manifest/packageDeployOnChange.xml` is still read when the new file does not exist.

In [VS Code SFDX Hardis](https://marketplace.visualstudio.com/items?itemName=NicolasVuillamy.vscode-sfdx-hardis), choose **Deploy On Change Only** in the [package files menu](vscode-extension-devops-pipeline.md#edit-the-package-files) of the **DevOps Pipeline** to view the list, or to create and edit it without writing XML.

![package-deploy-on-change-only.xml in the package viewer of VS Code SFDX Hardis](assets/images/vscode-guide/package-deploy-on-change-only.png)

#### When the job stops

- **The file lists Profiles.** Salesforce returns only a part of a Profile, so it can not be compared. Remove the `Profile` type from the file.
- **An item can not be compared**, because the retrieve failed or returned nothing for it. The job names the items and stops, rather than guess whether a change would be lost. Run the job again, or remove these items from the file.

The Pull Request comment gives the reason in both cases.

#### Options

| Configuration                                         | Description                                                           |
|:------------------------------------------------------|:----------------------------------------------------------------------|
| `packageDeployOnChangeOnlyPath` in `.sfdx-hardis.yml` | Use another file, usually in the configuration file of a major branch |
| `PACKAGE_DEPLOY_ON_CHANGE_ONLY_PATH` env variable     | Use another file at pipeline level, wins over the property            |
| `SKIP_PACKAGE_DEPLOY_ON_CHANGE=true` env variable     | Ignore the file for a specific run                                    |

#### Limits

- An item listed in `preDestructiveChanges.xml` is always deployed: the deployment deletes it first, so it has to be created again.
- A type written with `*` in the `package.xml` to deploy is deployed whole: its items are not named, so they can not be removed one by one.
- A Quick Deploy releases what the validation job compared. A change made in the org between the validation and the merge is not seen.

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course does this, click by click, on an org of your own, in these labs:

- [Lab 2.7 - Resolve a Git merge conflict with a teammate](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-7-resolve-a-git-merge-conflict/)
- [Lab 3.4 - Three Pull Requests in one release: review the merge order](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-4-merge-colliding-pull-requests/)
- [Lab 3.5 - Promote to UAT and write the release notes](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-5-promote-to-uat-and-write-release-notes/)

<!-- training-links:end -->
