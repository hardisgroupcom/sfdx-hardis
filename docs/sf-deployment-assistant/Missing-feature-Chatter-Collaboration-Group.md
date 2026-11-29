---
title: "Missing feature Chatter Collaboration Group (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: field - no CustomObject named CollaborationGroup found\""
---
<!-- markdownlint-disable MD013 -->
# Missing feature Chatter Collaboration Group

## Detection

- String: `CollaborationGroup`
- Replaces: [Custom object not found](../sf-deployment-assistant/Custom-object-not-found.md)

## Examples

- `Error Admin In field: field - no CustomObject named CollaborationGroup found`

## Resolution

```shell
Chatter must be enabled in the target org, with records allowed in groups.
- Turn it on from git: commit force-app/main/default/settings/Chatter.settings-meta.xml with <allowRecordsInChatterGroup>true</allowRecordsInChatterGroup> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or in Setup -> Chatter Settings -> Allow Records in Groups
- Scratch org setting:
"chatterSettings": {
  "allowRecordsInChatterGroup": true
}
```
