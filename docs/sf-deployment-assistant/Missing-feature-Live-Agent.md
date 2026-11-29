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
- Turn it on from git: commit force-app/main/default/settings/LiveAgent.settings-meta.xml with <enableLiveAgent>true</enableLiveAgent> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or in Setup -> Chat Settings -> Enable Chat
- Scratch org feature: LiveAgent
```
