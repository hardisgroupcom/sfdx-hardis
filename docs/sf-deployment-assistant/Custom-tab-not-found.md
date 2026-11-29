---
title: "Custom tab not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: tab - no CustomTab named Invoice__c found\""
---
<!-- markdownlint-disable MD013 -->
# Custom tab not found

## Detection

- RegExp: `Error (.*) In field: tab - no CustomTab named (.*) found`

## Examples

- `Error Admin In field: tab - no CustomTab named Invoice__c found`

## Resolution

```shell
{1} sets the visibility of tab {2}, which is not in the target org.
- If {2} is a custom tab, add it to your sources and to the CustomTab section of package.xml
- If {2} is a standard tab, enable the feature that brings it in the target org
- Or remove the <tabVisibilities> block of {2} from {1} (sf hardis:project:clean:references can help)
```
