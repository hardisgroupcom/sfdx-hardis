---
title: "Missing feature Enhanced notes (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout In field: QuickAction - no QuickAction named FeedItem.ContentNote found\""
---
<!-- markdownlint-disable MD013 -->
# Missing feature Enhanced notes

## Detection

- String: `FeedItem.ContentNote`
- Replaces: [Missing Quick Action](../sf-deployment-assistant/Missing-Quick-Action.md)

## Examples

- `Error Account-Account Layout In field: QuickAction - no QuickAction named FeedItem.ContentNote found`

## Resolution

```shell
Enhanced Notes must be activated in the target org.
- Turn it on from git: commit force-app/main/default/settings/EnhancedNotes.settings-meta.xml with <enableEnhancedNotes>true</enableEnhancedNotes> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or in Setup -> Notes Settings -> Enable Notes
- Scratch org setting:
"enhancedNotesSettings": {
  "enableEnhancedNotes": true
}
```
