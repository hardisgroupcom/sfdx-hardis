---
title: "Console workspace mapping tab not defined (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_Console The Invoice__c tab in the workspace mapping is not defined. Include the Invoice__c tab or remove the extra workspace mapping.\""
---
<!-- markdownlint-disable MD013 -->
# Console workspace mapping tab not defined

## Detection

- RegExp: `Error (.*) The (\S+) tab in the workspace mapping is not defined`

## Examples

- `Error Sales_Console The Invoice__c tab in the workspace mapping is not defined. Include the Invoice__c tab or remove the extra workspace mapping.`

## Resolution

```shell
Console app {1} maps tab {2} in its <workspaceConfig>, but {2} is not one of its tabs.
- Add <tabs>{2}</tabs> to {1}
- Or remove the <mappings> block of {2} from {1}
```
