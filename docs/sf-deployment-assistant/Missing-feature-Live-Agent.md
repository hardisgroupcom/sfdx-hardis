---
title: "Missing feature Live Agent (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: field - no CustomObject named LiveChatTranscript found\""
---
<!-- markdownlint-disable MD013 -->
# Missing feature Live Agent

## Detection

- String: `LiveChatTranscript`
- String: `LiveChatButton`
- String: `LiveChatDeployment`
- String: `LiveAgentSession`
- Replaces: [Custom object not found](../sf-deployment-assistant/Custom-object-not-found.md)

## Examples

- `Error Admin In field: field - no CustomObject named LiveChatTranscript found`

## Resolution

```shell
Chat (formerly Live Agent) must be activated in the target org.
- Org: Setup -> Chat Settings -> Enable Chat
- Scratch org feature: LiveAgent
```
