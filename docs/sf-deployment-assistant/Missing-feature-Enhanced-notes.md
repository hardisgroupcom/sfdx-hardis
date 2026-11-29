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
- Org: Setup -> Notes settings -> Enable Notes
- Scratch org setting:
"enhancedNotesSettings": {
  "enableEnhancedNotes": true
},
```
