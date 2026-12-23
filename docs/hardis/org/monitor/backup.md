---
title: "hardis:org:monitor:backup - Backup DX sources"
description: "Retrieve sfdx sources in the context of a monitoring backup"
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:org:monitor:backup

## Description

Retrieve sfdx sources in the context of a monitoring backup

The command exists in 2 modes: filtered(default & recommended) and full.

## Filtered mode (default, better performances)

Automatically skips metadatas from installed packages with namespace.

You can remove more metadata types from backup, especially in case you have too many metadatas and that provokes a crash, using:

- Manual update of `manifest/package-skip-items.xml` config file (then commit & push in the same branch)

  - Works with full wildcard (`<members>*</members>`) , named metadata (`<members>Account.Name</members>`) or partial wildcards names (`<members>pi__*</members>` , `<members>*__dlm</members>` , or `<members>prefix*suffix</members>`)

- Environment variable MONITORING_BACKUP_SKIP_METADATA_TYPES (example: `MONITORING_BACKUP_SKIP_METADATA_TYPES=CustomLabel,StaticResource,Translation`): that will be applied to all monitoring branches.

## Data Cloud objects backup

When the org contains Data Cloud objects (`__dlm` and `__dll` suffix on CustomObjects), they are backed up by default in a **separate retrieve call**.

To skip Data Cloud objects backup, use config property `monitoringBackupSkipDataCloud: true` or environment variable `MONITORING_BACKUP_SKIP_DATA_CLOUD=true`.

## Complete Profiles

A file-based retrieve returns a Profile with only the permissions related to the other components of the same request, so a backed up Profile used to miss most of what it grants (standard objects and their fields, tabs, and in full mode everything that is in another chunk).

After the retrieve, the Profiles are read again with the CRUD Metadata API, which returns them whole, and written over the retrieved files. This is what the Auto mode of the VS Code Metadata Retriever does, and what `sf hardis:mdapi:read --metadata Profile --active-only` does.

- The entries that grant nothing are left out (field access with no read and no edit, Apex class access disabled, user permission disabled...), and so are the tab settings of tabs that do not exist. A permission that is revoked in the org shows as a removed line in the next backup.
- Only the Profiles that were retrieved are read: a Profile skipped with `manifest/package-skip-items.xml` or `MONITORING_BACKUP_SKIP_METADATA_TYPES` stays skipped.
- A Profile that can not be read fails the backup, with the names of the Profiles and the error. Skip it with `manifest/package-skip-items.xml` to let the backup go on.
- The first backup that runs with this behavior reports every Profile as updated.

Other types, including Permission Sets, come back whole from the file-based retrieve and are not read again.

## Deleted components

A retrieve never deletes a local file. After the retrieve, the backup deletes the files of the components that no longer exist in the org, so a component deleted in the org shows as deleted files in the next backup.

- A file is deleted only when its component is not in `manifest/package-all-org-items.xml`, the list of everything that exists in the org. A component that still exists but is no longer retrieved (`manifest/package-skip-items.xml`, `MONITORING_BACKUP_SKIP_METADATA_TYPES`, installed package namespace) keeps the file of its last backup.
- Before deleting, the backup asks the org for each component with the Metadata API, and deletes its files only when the org does not return it. A component the org still returns stays, and so does one the org can not be asked about (a type the Metadata API does not read, like `Settings`). The files kept this way are listed in the log.
- A file that the org just returned is never deleted, and neither is a file that can not be linked to a component.
- Some files stay when nothing proves that their component is gone: the children (fields, list views, record types...) of an object that is not retrieved, the types that the org does not list by name, and the types of which nothing is retrieved (a type skipped as a whole, like `Report`). For those, only the components that the previous backup listed and that the org no longer lists are deleted: the list of the org alone is not a proof, it misses components that exist, such as the reports of nested folders.
- The files of `GlobalValueSetTranslation` and `StandardValueSetTranslation` are never deleted: the org lists one language of a value set and not the others.
- There is no limit on the number of deleted files: a cleanup that removes a lot of metadata is mirrored by the next backup.
- An error while deleting the files is logged as a warning: the backup goes on.
- The first backup that runs with this behavior deletes the files of everything that was deleted in the org since the monitoring started.
- Nothing is deleted when the run does not retrieve everything (`--start-chunk`, `FULL_ORG_MANIFEST_PATH`).

To keep the files of deleted components, use config property `monitoringBackupSkipDeletions: true` or environment variable `MONITORING_BACKUP_SKIP_DELETIONS=true`.

## Commands run after the retrieve

To change the retrieved files before they are committed (sort the keys of a JSON that the org returns in another order each time, format them...), list your commands in the config property `monitoringBackupCommandsPostRetrieve`:

```yaml
monitoringBackupCommandsPostRetrieve:
  - id: sortRuleLibraryKeys
    label: Sort the keys of the JSON in rule libraries
    command: node scripts/sort-rule-library-keys.mjs
```

- They run one after the other, from the root of the repository, once the metadata and the installed packages are written and before the changes are listed. A file they set back to its committed content is not reported in the notification.
- A command that fails is logged as a warning: the next ones run and the backup goes on.

## Too many files to retrieve

The org refuses a retrieve of more than 10000 files (`LIMIT_EXCEEDED: Too many files in retrieve call`). When it happens, the backup does not fail at once:

- It retrieves again without the types that matter least in a backup: `Report`, `Dashboard`, `Document`, `EmailTemplate` and their folder types (`ReportFolder`, `DashboardFolder`, `DocumentFolder`, `EmailFolder`, `EmailTemplateFolder`), `ContentAsset`, `StaticResource`, the translation types (`Translations`, `CustomObjectTranslation`, `CustomFieldTranslation`, `StandardValueSetTranslation`, `GlobalValueSetTranslation`) and every `Wave*` type.
- If the org refuses it again, it also leaves out `ExperienceBundle`.
- If the org still refuses it, the backup fails.

The items left out are written in `manifest/package-backup-truncated-items.xml`, and the `BACKUP` notification has the `warning` severity with the list of the types left out. Their files keep the state of the last backup that retrieved them: their changes are not tracked, but a component deleted in the org still has its files deleted, as for a skipped type (see Deleted components).

It is a workaround: the warning comes back at each backup until the filters are fixed. Add what you do not need to `manifest/package-skip-items.xml` or to `MONITORING_BACKUP_SKIP_METADATA_TYPES`, as explained in the [documentation](https://sfdx-hardis.cloudity.com/salesforce-monitoring-config-home/#too-many-files-to-retrieve).

This only applies to the default mode: the full mode already splits the retrieve in chunks.

## Incomplete list of the org

The Salesforce CLI can leave whole metadata types out of the list of the org without any error, so the backup does not retrieve them. The backup compares its list with the one of the previous backup. When a type has disappeared, it asks the org for the items it knew:

- The org still has some of them: the list is incomplete. The `BACKUP` notification has the `warning` severity with the missing types, which are also written in `manifest/package-backup-not-listed-items.xml`. The backup does not fail, and the files of these types keep the state of their last backup. The warning comes back until the type is listed again.
- The org has none of them: the type was emptied, there is no warning.
- The org can not be asked about the type: the job log says it, and there is no notification.

The types and items skipped by the backup are not checked. The first backup has nothing to compare with, and neither has a backup that uses `FULL_ORG_MANIFEST_PATH`.

## Full mode

Activate it with **--full** parameter, or variable MONITORING_BACKUP_MODE_FULL=true

Ignores filters (namespaces items & manifest/package-skip-items.xml) to retrieve ALL metadatas, including those you might not care about (reports, translations...)

As we can retrieve only 10000 files by call, the list of all metadatas will be chunked to make multiple calls (and take more time than filtered mode)

- if you use `--full-apply-filters` , manifest/package-skip-items.xml and MONITORING_BACKUP_SKIP_METADATA_TYPES filters will be applied anyway
- if you use `--exclude-namespaces` , namespaced items will be ignored

_With those both options, it's like if you are not using --full, but with chunked metadata download_

## In CI/CD

This command is part of [sfdx-hardis Monitoring](https://sfdx-hardis.cloudity.com/salesforce-monitoring-metadata-backup/) and can output Grafana, Slack and MsTeams Notifications. When some types were left out because the org refused to retrieve that many files, or because they were missing from the list of the org, the `BACKUP` notification has the `warning` severity. When the backup fails, it sends a `BACKUP` notification with the `error` severity and the error message, then exits with that error.

## Coding agents

After each backup, the command writes an `AGENTS.md` file at the root of the repository. It explains to a coding agent (Claude Code, Codex, Gemini, Copilot...) how the monitoring works, what each file and folder holds, what is not backed up, how to use the git history to answer questions about the org, and which monitoring checks are configured on the branch.

Only the block between the `sfdx-hardis-monitoring-agents-start` and `sfdx-hardis-monitoring-agents-end` markers is rewritten: notes written after the end marker are kept. When the markers are broken (one of them deleted, or several pairs), the file is left untouched and the command logs a warning. A `CLAUDE.md` file that imports `AGENTS.md` is also created when the repository has none.

## MegaLinter

The MegaLinter job of a monitoring pipeline reports its findings and must not fail because of them. After each backup, the command adds `DISABLE_ERRORS: true` to the `.mega-linter.yml` of the repository when the key is missing, and creates the file when the repository has none. A `DISABLE_ERRORS` key that is already there is never changed: write `DISABLE_ERRORS: false` to make the job fail on linter errors.

## GitLab pipeline

When the `AUTO_UPDATE_GITLAB_CI_YML` environment variable is set, the command replaces the `.gitlab-ci.yml` of the repository with the one that ships with sfdx-hardis, so the pipeline files follow the version you run. The file is left alone when it already matches. The next step of the pipeline commits it with the org state.

## Troubleshooting

If you have unknown errors (it happens !), you can investigate using the full command with smaller chunks.

Example: `sf hardis:org:monitor:backup --full --exclude-namespaces --full-apply-filters --max-by-chunk 500`

It will allow you the identify the responsible metadata and ignore it using package-skip-items.xml or MONITORING_BACKUP_SKIP_METADATA_TYPES env variable.

## Documentation

[Doc generation (including visual flows)](https://sfdx-hardis.cloudity.com/hardis/doc/project2markdown/) is triggered at the end of the command.

If you want to also upload HTML Documentation on your Salesforce Org as static resource, use variable **SFDX_HARDIS_DOC_DEPLOY_TO_ORG="true"**

If you want to also upload HTML Documentation on Cloudflare, use variable **SFDX_HARDIS_DOC_DEPLOY_TO_CLOUDFLARE="true"**

If you want to also publish Documentation on Confluence, use variable **SFDX_HARDIS_DOC_DEPLOY_TO_CONFLUENCE="true"** (see [configuration](https://sfdx-hardis.cloudity.com/salesforce-project-doc-confluence/))

By default, only changed files are used to generate the documentation (diff-only). If you want to force the full documentation rebuild, use option **--rebuild-full-doc** or set env variable **MONITORING_BACKUP_REBUILD_FULL_DOC="true"**

- If you want to generate the documentation in multiple languages, define variable SFDX_DOC_LANGUAGES (ex: SFDX_DOC_LANGUAGES=en,fr,de)
- You can define one Cloudflare site by language, for example with the following variables:
  - CLOUDFLARE_PROJECT_NAME_EN=cloudity-demo-english
  - CLOUDFLARE_PROJECT_NAME_FR=cloudity-demo-french
  - CLOUDFLARE_PROJECT_NAME_DE=cloudity-demo-german

A documentation that cannot be generated or published never fails the backup job: the org state is still committed, the other languages are still generated, and a **DOCUMENTATION** warning notification gives the language and the error.

If Flow history doc always display a single state, you probably need to update your workflow configuration:

- on Gitlab: Env variable [`GIT_FETCH_EXTRA_FLAGS: --depth 10000`](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/monitoring/.gitlab-ci.yml#L17)
- on GitHub: [`fetch-depth: 0`](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/monitoring/.github/workflows/org-monitoring.yml#L69)
- on Azure: [`fetchDepth: "0"`](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/monitoring/azure-pipelines.yml#L52)
- on Bitbucket: [`step: clone: depth: full`](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/monitoring/bitbucket-pipelines.yml#L29)

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:org:monitor:backup --agent --target-org myorg@example.com
```

In agent mode:

- Documentation generation proceeds without prompting.
- The rebuild mode defaults to diff-only (changed files only) unless `--rebuild-full-doc` or `MONITORING_BACKUP_REBUILD_FULL_DOC=true` is set.
- All other interactive prompts are skipped.


## Screenshots

![Metadata of the Helios org retrieved into the monitoring repository, with the files changed since the last backup](../../../assets/images/commands/org/monitor/backup.webp)

_Metadata of the Helios org retrieved into the monitoring repository, with the files changed since the last backup_

- **(1)** One row per file added, modified, renamed or deleted since the previous backup

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### Updated metadata

One row per file added, modified, renamed or deleted since the previous backup, with its change type and a readable metadata name.

Files: `backup-updated-files-*.csv`, `xls/backup-updated-files-*.xlsx`

![Updated metadata report in Excel](../../../assets/images/commands/org/monitor/backup-report-backup-updated-files.webp)

## Parameters

| Name                      |  Type   | Description                                                                                                                                 | Default | Required | Options |
|:--------------------------|:-------:|:--------------------------------------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent                     | boolean | Run in non-interactive mode for agents and automation                                                                                       |         |          |         |
| debug<br/>-d              | boolean | Activate debug mode (more logs)                                                                                                             |         |          |         |
| exclude-namespaces<br/>-e | boolean | If mode --full is activated, exclude namespaced metadatas                                                                                   |         |          |         |
| flags-dir                 | option  | Import flag values from a directory.                                                                                                        |         |          |         |
| full                      | boolean | Dot not take in account filtering using package-skip-items.xml and MONITORING_BACKUP_SKIP_METADATA_TYPES. Efficient but much much slower !  |         |          |         |
| full-apply-filters<br/>-z | boolean | If mode --full is activated, apply filters of manifest/package-skip-items.xml and MONITORING_BACKUP_SKIP_METADATA_TYPES anyway              |         |          |         |
| json                      | boolean | Format output as json.                                                                                                                      |         |          |         |
| max-by-chunk<br/>-m       | option  | If mode --full is activated, maximum number of metadatas in a package.xml chunk                                                             |  3000   |          |         |
| outputfile<br/>-f         | option  | Force the path and name of output report file. Must end with .csv                                                                           |         |          |         |
| rebuild-full-doc          | boolean | Rebuild the full project documentation, not just the diff. Can also be activated using env variable MONITORING_BACKUP_REBUILD_FULL_DOC=true |         |          |         |
| skip-doc                  | boolean | Skip the generation of project documentation at the end of the command                                                                      |         |          |         |
| skipauth                  | boolean | Skip authentication check when a default username is required                                                                               |         |          |         |
| start-chunk               | option  | Use this parameter to troubleshoot a specific chunk. It will be used as the first chunk to retrieve                                         |    1    |          |         |
| target-org<br/>-o         | option  | Username or alias of the target org. Not required if the `target-org` configuration variable is already set.                                |         |   true   |         |
| websocket                 | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                                                   |         |          |         |

## Examples

```shell
$ sf hardis:org:monitor:backup
```

```shell
$ sf hardis:org:monitor:backup --full
```

```shell
$ sf hardis:org:monitor:backup --full --exclude-namespaces
```

```shell
$ sf hardis:org:monitor:backup --full --exclude-namespaces --full-apply-filters
```

```shell
$ sf hardis:org:monitor:backup --rebuild-full-doc
```

```shell
$ sf hardis:org:monitor:backup --agent
```

```shell
$ FULL_ORG_MANIFEST_PATH=manifest/package-all-org-items.xml sf hardis:org:monitor:backup
```


