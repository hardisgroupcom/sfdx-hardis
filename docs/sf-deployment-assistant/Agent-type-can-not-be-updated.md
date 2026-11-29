---
title: "Agent type can not be updated (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Customer_Agent BotType can't be updated\""
---
<!-- markdownlint-disable MD013 -->
# Agent type can not be updated

## Detection

- RegExp: `Error (.*) BotType can't be updated`

## Examples

- `Error Customer_Agent BotType can't be updated`

## Resolution

```shell
Agent {1} is already in the target org with another type, or its committed version is deployed again.
- Deploy a new version of the agent instead of overwriting the committed one
- See https://sfdx-hardis.cloudity.com/salesforce-ci-cd-agentforce-agents/
```
