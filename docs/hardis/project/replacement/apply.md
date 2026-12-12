---
title: "hardis:project:replacement:apply - Apply the replacement rules fixes for every org"
description: "Writes in the local files the replacement rules whose result is the same for every org, and keeps the changes. With --commit, commits them."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:replacement:apply

## Description


## Command Behavior

**Writes in the local files the replacement rules whose result is the same for every org, and keeps the changes. With `--commit`, commits them.**

Use it to fix the sources once for good instead of at every deployment: elements Salesforce dropped from the Metadata API, user permissions that no longer exist, a fixed text or value the project always wants.

- Applied: the rules of `config/.sfdx-hardis.yml` with a single `value` (or no value, `xml-remove`), the built-in rules of elements Salesforce dropped (`removedIn`), whatever the API version, and the user permissions Salesforce dropped and never brought back.
- Left to the deployments, and listed in the report with the reason: rules reading a secret, rules with a value per org, rules with a branch filter, rules defined or changed in a branch config file or in the issue, built-in rules removing elements too new for older orgs (removing them from git would take them from the newer orgs too), the agent running user, rules turned off. When the issue cannot be read (no connection to the git provider), the rules of the project file are left out too: the issue may turn them off or change them.
- Refused: a `text` rule whose value contains what it finds, because it would change the file again at every run.
- `--package-xml` restricts the files to the components of a package.xml. Without it, every file of the package directories is processed.
- `--commit` commits the changed files, and only them, in one commit. Nothing is pushed.
- `skipReplacementRules: true` in `config/.sfdx-hardis.yml` or `SFDX_HARDIS_SKIP_REPLACEMENT_RULES=true` turns it off.

It is also a cleaning of `hardis:work:save`: add `replacementRules` to `autoCleanTypes`, and the save commits the fixes with the other cleaned files.

See [Replacement rules](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/#apply-the-fixes-for-every-org) for the full reference.

### Agent Mode

```sh
sf hardis:project:replacement:apply --agent --commit --json
```

The command never prompts, with or without `--agent`: nothing is committed unless `--commit` is passed.

<details markdown="1">
<summary>Technical explanations</summary>

- Runs the engine of the deployments (`applyReplacementRules`) with `permanent: true` (no target org, no API version) and `persist: true` (no backup, no restore).
- Every branch config file and the issue are read only to find the rules they define or change: the result is the same on every branch.
- The JSON result lists `results`, `appliedRules`, `skippedRules` (id, reason, detail), `warnings`, `changedFiles` and `commit` (hash or null).
</details>


## Screenshots

![The fixes for every org written in the Helios sources, next to the rules left to the deployments of each org](../../../assets/images/commands/project/replacement/apply.webp)

_The fixes for every org written in the Helios sources, next to the rules left to the deployments of each org_

- **(1)** The report of the run: the button opens it in Excel, the arrow lists its other files

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### Changed files

One row per file and rule that changed it, with the detail of the change.

Files: `replacement-rules-applied-*.csv`, `xls/replacement-rules-applied-*.xlsx`

![Changed files report in Excel](../../../assets/images/commands/project/replacement/apply-report-replacement-rules-applied.webp)

### Rules left to the deployments

One row per rule not written in the files, with the reason: its result depends on the target org, or it is turned off.

Files: `replacement-rules-apply-skipped-*.csv`, `xls/replacement-rules-apply-skipped-*.xlsx`

![Rules left to the deployments report in Excel](../../../assets/images/commands/project/replacement/apply-report-replacement-rules-apply-skipped.webp)

## Parameters

| Name         |  Type   | Description                                                                       | Default | Required | Options |
|:-------------|:-------:|:----------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent        | boolean | Run in non-interactive mode for agents and automation                             |         |          |         |
| commit       | boolean | Commit the changed files in one commit (never pushed)                             |         |          |         |
| debug<br/>-d | boolean | Activate debug mode (more logs)                                                   |         |          |         |
| flags-dir    | option  | Import flag values from a directory.                                              |         |          |         |
| json         | boolean | Format output as json.                                                            |         |          |         |
| package-xml  | option  | Only the files of the components of this package.xml. Can be passed several times |         |          |         |
| websocket    | option  | Websocket host:port for VsCode SFDX Hardis UI integration                         |         |          |         |

## Examples

```shell
$ sf hardis:project:replacement:apply
```

```shell
$ sf hardis:project:replacement:apply --commit
```

```shell
$ sf hardis:project:replacement:apply --package-xml manifest/package.xml
```

```shell
$ sf hardis:project:replacement:apply --agent --commit --json
```


