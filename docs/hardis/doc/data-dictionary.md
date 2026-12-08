---
title: "hardis:doc:data-dictionary"
description: "Generates an Excel (.xlsx) data dictionary for one or more Salesforce objects, read live from the target org or from the metadata files of the repository, including Data Cloud (Data 360) Data Model Objects and Data Lake Objects."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:doc:data-dictionary

## Description


## Command Behavior

**Generates an Excel (.xlsx) data dictionary for one or more Salesforce objects, read live from the target org or from the metadata files of the repository, including Data Cloud (Data 360) Data Model Objects and Data Lake Objects.**

This command describes the selected objects and exports their definitions into a single multi-sheet workbook, useful for documentation, audits, and onboarding.

The `Index` sheet lists every documented object with its field, validation rule and record type counts, and links to each object sheet.

![Data dictionary index sheet](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-data-dictionary-index.png)

Each object sheet details its fields (type, required, unique, reference target, picklist values, and more).

![Data dictionary object fields sheet](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-data-dictionary-fields.png)

- **Target Org:** Use `--target-org` to pick the org connection context.
- **Source mode:** Use `--source` to read the objects from the `*.object-meta.xml`, `*.field-meta.xml`, `*.validationRule-meta.xml` and `*.recordType-meta.xml` files of the package directories, with no org and no authentication. Picklists pointing to a Global Value Set or a Standard Value Set of the repository are resolved, and the `Name` of a custom object is read from its `nameField`. Standard fields that were never retrieved into the repository are absent, which is the trade-off of this mode. Without `--objects`, every object of the repository is documented.
- **Change log:** In source mode, `--base-ref` compares the documented dictionary with the one of a past git ref (a tag, a branch or a commit) and adds the `Change Log` and `Change Log Summary` sheets. `--auto-base` picks the most recent tag matching `--tag-pattern` (`v*.*.0` by default) instead. `--head-ref` documents a ref instead of the working tree.
- **Release versioning:** Set `releaseVersioningDataDictionary: true` in the config to attach the workbook to the Release of every production version, with its change log since the previous version. See [Release versioning](https://sfdx-hardis.cloudity.com/salesforce-ci-cd-release-versioning/).
- **Object selection:** Provide one or more API names via `--objects` (comma-separated, e.g. `Account,Contact,MyObject__c`). If omitted in interactive mode, a prompt lists available objects.
- **Data Cloud objects:** Data Model Objects (`__dlm`) and Data Lake Objects (`__dll`) can be listed in `--objects` like any other object. Use `--datacloud` to document every Data Model Object and Data Lake Object the org lists. In interactive mode, the prompt also lists them when Data Cloud is enabled.
- **Customized objects only:** Use `--customizedonly` to exclude objects that have no local customizations. This drops standard objects without custom fields and managed package objects without local custom fields, while keeping local custom objects and any object that has at least one local custom field. In interactive mode, a prompt offers the same filter.
- **Workbook structure:** One `Index` sheet listing the objects, one fields sheet per object, plus consolidated `Validation Rules` and `Record Types` sheets. When Data Cloud objects are documented, the `Index` sheet also shows their object type, category and relationship count, and a `Data Cloud Relationships` sheet lists the relationships of the Data Model Objects (from and to object, field and object type, cardinality, status, origin), including relationships to CRM objects on either side.
- **Navigation:** The `Index` sheet links to each object, Validation Rules and Record Types sheet, and every other sheet has a "Back to Index" link below its data.
- **Fields detail:** API name, label, type, required, unique, external id, length/precision, reference target, picklist values, default value, formula, help text, description, and custom flag. Fields are sorted alphabetically by API name.
- **Data Cloud fields detail:** API name, label, type, data type, primary key, key qualifier, and custom flag.
- **Output:** The XLSX is generated alongside the intermediate CSV files in the report directory. Use `--outputfile` to force the consolidated report path.

<details markdown="1">
<summary>Technical explanations</summary>

- **Fields:** Retrieved with `connection.describe(objectName)`, then sorted alphabetically by API name. Field types are mapped to their Salesforce names (e.g. `reference` becomes `Lookup` or `MasterDetail`, `int`/`double` become `Number`), and formula / roll-up summary fields are tagged. Required is derived from `nillable === false`; picklist values are the active values, capped at 50 with an overflow note.
- **Validation Rules:** Retrieved via the Metadata API (`metadata.list` then `metadata.read` in batches of 10) to include the error condition formula, which is not exposed by describe.
- **Record Types:** Retrieved with a single SOQL query on `RecordType` filtered by `SobjectType`.
- **Data Cloud objects:** Data Model Objects and Data Lake Objects are not in `EntityDefinition`, and their describe shows relationships as generated reference fields and primary keys as optional. They are read from `ssot/metadata` instead, one call per object type, which returns the field types, primary keys and key qualifiers. This listing only contains the objects the org uses: a standard Data Model Object that nothing is mapped to is reported as not found.
- **Data Cloud relationships:** Retrieved for each documented Data Model Object with `ssot/data-model-objects/<name>/relationships`, which returns both directions with their status and includes relationships to CRM objects. That response also contains the standard relationships the org never activated (origin `Standard`, status `INACTIVE`): they are left out. A relationship listed by two documented objects appears once.
- **Reporting:** Each sheet is first written as a CSV, then consolidated into one XLSX via `createXlsxFromCsvFiles`, with explicit worksheet names.
- **Resilience:** Objects that cannot be described, Data Cloud objects the org does not list, and validation rule / record type / Data Cloud relationship retrieval failures are logged as warnings and skipped without aborting the run. On an org without Data Cloud, `--datacloud` only logs a warning.
- **Source mode:** The package directories come from `sfdx-project.json` (`force-app` when it cannot be read), and every `objects` folder below them is read. XML is parsed with `fast-xml-parser` and every value is kept as text, so a reformatted file produces no change in the change log. A field file that is not valid XML is a warning and is skipped. The columns are the same as in org mode, so a workbook of either mode reads the same way. Data Cloud objects have no source representation and are only available in org mode.
- **Change log:** The base ref is materialized in a temporary detached `git worktree`, parsed into the same model, then compared in memory: the diff is semantic, never textual. A field present on one side only is one `ADDED` or `REMOVED` row, a field whose attributes changed is one `MODIFIED` row per attribute, and a renamed field reads as a removal plus an addition. The `Change Log Summary` sheet counts the fields, not the rows: a field changed on three attributes counts once. With `--customizedonly`, an object is compared when it has local customizations on either side, with all its fields on both sides: the first custom field of a standard object is one `ADDED` row, not its whole field list. A shallow clone cannot reach an older tag, so the job needs the full history (`GIT_DEPTH: 0` on GitLab, `fetch-depth: 0` on GitHub Actions).
</details>

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:doc:data-dictionary --agent --objects Account,Contact
```

In agent mode:
- The `--objects` flag or the `--datacloud` flag is **required** in org mode (no interactive prompt for object selection).
- In source mode (`--source`), `--objects` is optional: every object of the repository is documented when it is omitted.
- No other prompt is displayed; the workbook is generated directly.
- Pass `--customizedonly` to restrict the workbook to objects that have local customizations (the prompt is skipped).


## Screenshots

![Pick the objects to document](../../assets/images/commands/doc/data-dictionary-1.webp)

_Pick the objects to document_

- **(1)** A custom object of the project

![Excel data dictionary of the Installation__c and Panel_Batch__c objects, read live from the Helios org](../../assets/images/commands/doc/data-dictionary.webp)

_Excel data dictionary of the Installation__c and Panel_Batch__c objects, read live from the Helios org_

- **(1)** The workbook: an index sheet, then one sheet of fields per object

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### Data dictionary

One Excel workbook with an index sheet (one row per object), one sheet per object listing its fields, and sheets for the validation rules, record types, Data Cloud relationships and, when a git ref is compared, the change log and its summary; each sheet is also written as a CSV file.

Files: `data-dictionary-*.csv`, `xls/data-dictionary-*.xlsx`

![Data dictionary report in Excel](../../assets/images/commands/doc/data-dictionary-report-data-dictionary.webp)

## Parameters

| Name              |  Type   | Description                                                                                                                                                                                                                         | Default | Required | Options |
|:------------------|:-------:|:------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent             | boolean | Run in non-interactive mode for agents and automation                                                                                                                                                                               |         |          |         |
| auto-base         | boolean | Use the most recent tag matching --tag-pattern as the base ref of the change log, instead of passing --base-ref                                                                                                                     |         |          |         |
| base-ref          | option  | Git ref (tag, branch or commit) the documented dictionary is compared with. Adds the Change Log and Change Log Summary sheets                                                                                                       |         |          |         |
| customizedonly    | boolean | Exclude objects that have no local customizations (standard objects without custom fields and managed package objects without local custom fields). Local custom objects and objects with at least one local custom field are kept. |         |          |         |
| datacloud         | boolean | Also document every Data Cloud (Data 360) Data Model Object (__dlm) and Data Lake Object (__dll) listed by the org, with a Data Cloud Relationships sheet                                                                           |         |          |         |
| flags-dir         | option  | Import flag values from a directory.                                                                                                                                                                                                |         |          |         |
| head-ref          | option  | Git ref to document instead of the working tree, in source mode. Used as the compared version of the change log                                                                                                                     |         |          |         |
| json              | boolean | Format output as json.                                                                                                                                                                                                              |         |          |         |
| objects<br/>-o    | option  | Comma-separated API names of the objects to document (e.g. Account,Contact,CustomObject__c). If omitted, an interactive prompt lists available objects.                                                                             |         |          |         |
| outputfile<br/>-f | option  | Force the path and name of the consolidated output report file (the XLSX is generated alongside)                                                                                                                                    |         |          |         |
| skipauth          | boolean | Skip authentication check when a default username is required                                                                                                                                                                       |         |          |         |
| source<br/>-s     | boolean | Read the objects from the source-format metadata of the repository instead of an org. No org connection is needed, and standard fields that were never retrieved are absent                                                         |         |          |         |
| tag-pattern       | option  | Tag pattern --auto-base looks for (glob, e.g. v*.*.0 to only match release tags)                                                                                                                                                    | v*.*.0  |          |         |
| target-org<br/>-o | option  | Username or alias of the target org.                                                                                                                                                                                                |         |          |         |
| websocket         | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                                                                                                                                           |         |          |         |

## Examples

```shell
$ sf hardis:doc:data-dictionary
```

```shell
$ sf hardis:doc:data-dictionary --objects Account,Contact
```

```shell
$ sf hardis:doc:data-dictionary --target-org myOrgAlias --objects CustomObject__c
```

```shell
$ sf hardis:doc:data-dictionary --customizedonly
```

```shell
$ sf hardis:doc:data-dictionary --agent --objects Account,Contact --customizedonly
```

```shell
$ sf hardis:doc:data-dictionary --objects Account,ssot__Individual__dlm,Crm_Contact__dll
```

```shell
$ sf hardis:doc:data-dictionary --agent --datacloud
```

```shell
$ sf hardis:doc:data-dictionary --source
```

```shell
$ sf hardis:doc:data-dictionary --source --objects Contract__c,Installation__c
```

```shell
$ sf hardis:doc:data-dictionary --source --base-ref v1.4.0 --head-ref v1.5.0
```

```shell
$ sf hardis:doc:data-dictionary --source --auto-base
```

```shell
$ sf hardis:doc:data-dictionary --agent --source --base-ref origin/main --head-ref origin/integration
```


