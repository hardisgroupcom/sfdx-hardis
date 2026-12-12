---
title: "hardis:project:clean:references - Clean references in dx sources"
description: "Removes unwanted references and cleans up metadata within your Salesforce DX project sources."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:clean:references

## Description


## Command Behavior

**Removes unwanted references and cleans up metadata within your Salesforce DX project sources.**

This command provides a powerful way to maintain a clean and efficient Salesforce codebase by eliminating unnecessary or problematic metadata. It supports various cleaning types, from removing hardcoded user references in dashboards to minimizing profile attributes.

Key functionalities include:

- **Configurable Cleaning Types:** You can specify a particular cleaning type (e.g., 
- **JSON/XML Configuration:** Cleaning operations can be driven by a JSON configuration file or a 
- **Interactive Selection:** If no cleaning type is specified, the command interactively prompts you to select which references to clean.
- **Persistent Configuration:** You can choose to save your cleaning selections in your project's configuration (`.sfdx-hardis.yml`) so they are automatically applied during future Work Save operations.
- **File Deletion:** Beyond just cleaning XML content, it can also delete related files (e.g., custom field files and their translations when a custom field is marked for deletion).

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:project:clean:references --agent --type all
```

In agent mode:

- The interactive prompt to select cleaning types is skipped. You must provide `--type` or `--config`, otherwise the configured `autoCleanTypes` are used.
- The prompt to save cleaning selections to permanent configuration is skipped.

<details markdown="1">
<summary>Technical explanations</summary>

The command's technical implementation involves several steps:

- **Configuration Loading:** It reads the project's configuration to determine default cleaning types and user preferences.
- **Cleaning Type Processing:** For each selected cleaning type, it either executes a dedicated sub-command (e.g., 
- **Delta scope:** `--delta-from` is passed on to the cleanings that depend on the git delta: `hardis:work:save` sends the commit its git delta starts from. `emptyItems` never deletes a file that already exists there (the next delta would turn that deletion into a destructive change), and `autoAddAgentsDeploymentActions` only handles the agents changed since that commit.
- **Replacement rules:** `replacementRules` runs [hardis:project:replacement:apply](https://sfdx-hardis.cloudity.com/hardis/project/replacement/apply/) without `--commit`: the caller commits the changed files with the other cleanings.
- **XML Filtering:** For template-based cleanings, it constructs a temporary JSON configuration file based on predefined templates or user-provided 
- **Package.xml Cleanup:** It iterates through 
- **Object Property Removal:** The 
</details>


## Screenshots

![Pick the cleanings to run on the sources](../../../assets/images/commands/project/clean/references-1.webp)

_Pick the cleanings to run on the sources_

![A cleaning picked in the list run on the Helios sources, here the check that every custom item is in a permission set](../../../assets/images/commands/project/clean/references.webp)

_A cleaning picked in the list run on the Helios sources, here the check that every custom item is in a permission set_

- **(1)** The report of the run: the button opens it in Excel, the arrow lists its other files

## Parameters

| Name          |  Type   | Description                                                                                                                      | Default | Required |                                                                                                                                                               Options                                                                                                                                                               |
|:--------------|:-------:|:---------------------------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------:|
| agent         | boolean | Run in non-interactive mode for agents and automation                                                                            |         |          |                                                                                                                                                                                                                                                                                                                                     |
| config<br/>-c | option  | Path to a JSON config file or a destructiveChanges.xml file                                                                      |         |          |                                                                                                                                                                                                                                                                                                                                     |
| debug<br/>-d  | boolean | Activate debug mode (more logs)                                                                                                  |         |          |                                                                                                                                                                                                                                                                                                                                     |
| delta-from    | option  | Git commit the next delta starts from, passed to the cleanings that delete files so they keep the files that already exist there |         |          |                                                                                                                                                                                                                                                                                                                                     |
| flags-dir     | option  | Import flag values from a directory.                                                                                             |         |          |                                                                                                                                                                                                                                                                                                                                     |
| flows         | option  | Comma-separated list of Flow API names, to restrict Flow cleanings to those Flows                                                |         |          |                                                                                                                                                                                                                                                                                                                                     |
| json          | boolean | Format output as json.                                                                                                           |         |          |                                                                                                                                                                                                                                                                                                                                     |
| skipauth      | boolean | Skip authentication check when a default username is required                                                                    |         |          |                                                                                                                                                                                                                                                                                                                                     |
| type<br/>-t   | option  | Cleaning type                                                                                                                    |         |          | all<br/>autoAddAgentsDeploymentActions<br/>caseentitlement<br/>checkPermissions<br/>dashboards<br/>datadotcom<br/>destructivechanges<br/>emptyItems<br/>entitlement<br/>flowPositions<br/>listViewsMine<br/>localfields<br/>minimizeProfiles<br/>productrequest<br/>replacementRules<br/>sensitiveMetadatas<br/>systemDebug<br/>v60 |
| websocket     | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                                        |         |          |                                                                                                                                                                                                                                                                                                                                     |

## Examples

```shell
$ sf hardis:project:clean:references
```

```shell
$ sf hardis:project:clean:references --type all
```

```shell
$ sf hardis:project:clean:references --config ./cleaning/myconfig.json
```

```shell
$ sf hardis:project:clean:references --config ./somefolder/myDestructivePackage.xml
```

```shell
$ sf hardis:project:clean:references --agent --type all
```


