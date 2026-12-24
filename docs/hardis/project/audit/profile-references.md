---
title: "hardis:project:audit:profile-references - Audit Profile references missing in an org"
description: "Lists what the Profiles of your project refer to and that does not exist in an org, so you know what to remove from a Profile before you deploy it there."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:audit:profile-references

## Description


## Command Behavior

**Lists what the Profiles of your project refer to and that does not exist in an org, so you know what to remove from a Profile before you deploy it there.**

Use it when the deployment of a Profile fails with errors like `In field: field - no CustomField named X found`, or before deploying a Profile to an org that does not have every package or feature of the org it comes from. A deployment shows these errors a few at a time, this command shows all of them at once.

The command only reports: it never changes the Profiles nor the org.

Each reference found has a status:

- `missing`: the org does not have the component, and your project can not deploy it: the local sources do not have it, or it is a standard or managed component. Remove the entry from the Profile, or install the package or enable the feature that brings the component.
- `only-in-local-sources`: the org does not have the component, but your project does. The deployment works if the component is deployed before the Profile or with it. Check it when you deploy only a part of the project (delta deployment). An Agentforce agent must be published in the org before the Profile is deployed.
- `not-verified`: the org could not tell. The logs give the reason.

These sections of a Profile are checked: `agentAccesses`, `applicationVisibilities`, `categoryGroupVisibilities`, `classAccesses`, `customMetadataTypeAccesses`, `customPermissions`, `customSettingAccesses`, `externalDataSourceAccesses`, `fieldPermissions`, `flowAccesses`, `layoutAssignments`, `loginFlows`, `objectPermissions`, `pageAccesses`, `recordTypeVisibilities`, `servicePresenceStatusAccesses`, `tabVisibilities` and `userPermissions`.

Standard tabs (`standard-*`) are not checked, because an org only lists the ones the connected user can see.

The connected user must be able to read the setup of the org (System Administrator or equivalent).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:audit:profile-references --agent --profiles Admin --target-org myorg@example.com
```

In agent mode:

- The selection of the Profiles is skipped. All the Profiles of the project are checked when `--profiles` is not provided.
- `--json` gives the list of references (`issues`) and the count of each section (`summary`).

<details markdown="1">
<summary>Technical explanations</summary>

- **Profiles:** The Profile files are searched in the package directories of `sfdx-project.json` and parsed locally.
- **Objects:** `EntityDefinition` is queried with the Tooling API, for objects, custom metadata types and custom settings.
- **Fields:** They are queried in `FieldDefinition` for each object, completed by a describe of the object when some are not found.
- **User permissions:** They are read from the `Permissions<Name>` fields of the `PermissionSet` describe.
- **Other components:** They are read with SOQL for Apex classes, Visualforce pages and custom permissions, and with the Metadata API list for the others, completed by queries on `RecordType` and `Layout` for managed packages. Agents are listed as `Bot` and as `AiAgentDefinition` (API 68.0).
- **Admin Profile of the org:** What these reads do not find is searched in the System Administrator Profile of the org, read with the Metadata API. A Profile has names that no query returns, like `Case.ClosedOnCreate`.
- **Local sources:** The components of the package directories are resolved with the Salesforce metadata registry. Standard and managed components do not count, because deploying their files does not add them in an org.
- **No cache:** The org is read again at each run.
</details>


## Screenshots

![What the Helios Crew profile refers to that the org does not have, counted by section, with the full list in a report](../../../assets/images/commands/project/audit/profile-references.webp)

_What the Helios Crew profile refers to that the org does not have, counted by section, with the full list in a report_

- **(1)** The report of the run: the button opens it in Excel, the arrow lists its other files

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### Profile references

One row per component a Profile refers to that the org does not have, with its Profile section and whether the local sources have it, to know what to remove before deploying.

Files: `profile-references-*.csv`, `xls/profile-references-*.xlsx`

![Profile references report in Excel](../../../assets/images/commands/project/audit/profile-references-report-profile-references.webp)

## Parameters

| Name              |  Type   | Description                                                                                                                                             | Default | Required | Options |
|:------------------|:-------:|:--------------------------------------------------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent             | boolean | Run in non-interactive mode for agents and automation                                                                                                   |         |          |         |
| debug<br/>-d      | boolean | Activate debug mode (more logs)                                                                                                                         |         |          |         |
| flags-dir         | option  | Import flag values from a directory.                                                                                                                    |         |          |         |
| json              | boolean | Format output as json.                                                                                                                                  |         |          |         |
| outputfile<br/>-f | option  | Force the path and name of output report file. Must end with .csv                                                                                       |         |          |         |
| profiles<br/>-p   | option  | Profiles to check: names or paths of .profile-meta.xml files, separated by commas. If not provided, they are asked, or all checked in CI and agent mode |         |          |         |
| skipauth          | boolean | Skip authentication check when a default username is required                                                                                           |         |          |         |
| target-org<br/>-o | option  | Username or alias of the target org. Not required if the `target-org` configuration variable is already set.                                            |         |   true   |         |
| websocket         | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                                                               |         |          |         |

## Examples

```shell
$ sf hardis:project:audit:profile-references
```

```shell
$ sf hardis:project:audit:profile-references --profiles Admin --target-org my-sandbox
```

```shell
$ sf hardis:project:audit:profile-references --profiles "Admin,Sales User" --target-org my-sandbox
```

```shell
$ sf hardis:project:audit:profile-references --agent --profiles Admin --target-org my-sandbox --json
```


