---
title: "hardis:project:skills:import - Import Skills"
description: "This command is deprecated: it no longer imports anything and always fails."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:project:skills:import

## Description


## DEPRECATED

**This command is deprecated: it no longer imports anything and always fails.**

Cloudity Agentic Factory, the ready-to-use skills and agents for Salesforce delivery, is now distributed as private plugins of your coding agent. [Contact Cloudity](https://cloudity.com/contact-us/) to get it.

## Command Behavior

**Fails with a message saying that Cloudity Agentic Factory is now distributed as private plugins of your coding agent.**

The command used to clone a git repository holding Claude Code skills, agents and rules, and copy them into the `.claude/` folder of the project. Its flags are still accepted, so existing scripts get the message instead of an unknown flag error.

<details markdown="1">
<summary>Technical explanations</summary>

- Logs the deprecation message as an error and sets the exit code to 1.
- Reads no configuration and writes nothing: the `skillsRepo` and `skillsRepoAddOns` config properties are no longer used.
</details>

### Agent Mode

`--agent` is accepted and changes nothing: the command fails the same way, without any prompt.


## Screenshots

![The import command is deprecated: Cloudity Agentic Factory now comes as private plugins of your coding agent](../../../assets/images/commands/project/skills/import.webp)

_The import command is deprecated: Cloudity Agentic Factory now comes as private plugins of your coding agent_

## Parameters

| Name         |  Type   | Description                                                   | Default | Required | Options |
|:-------------|:-------:|:--------------------------------------------------------------|:-------:|:--------:|:-------:|
| addon        | boolean | Deprecated, no longer used                                    |         |          |         |
| agent        | boolean | Run in non-interactive mode for agents and automation         |         |          |         |
| debug<br/>-d | boolean | Activate debug mode (more logs)                               |         |          |         |
| flags-dir    | option  | Import flag values from a directory.                          |         |          |         |
| json         | boolean | Format output as json.                                        |         |          |         |
| repo<br/>-r  | option  | Deprecated, no longer used                                    |         |          |         |
| skipauth     | boolean | Skip authentication check when a default username is required |         |          |         |
| websocket    | option  | Websocket host:port for VsCode SFDX Hardis UI integration     |         |          |         |

## Examples

```shell
$ sf hardis:project:skills:import
```

```shell
$ sf hardis:project:skills:import --agent
```


