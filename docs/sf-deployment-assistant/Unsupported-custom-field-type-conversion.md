---
title: "Unsupported custom field type conversion (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Code__c Unsupported custom field type conversion attempted.\""
---
<!-- markdownlint-disable MD013 -->
# Unsupported custom field type conversion

## Detection

- RegExp: `Error (.*) Unsupported custom field type conversion attempted`

## Examples

- `Error Account.Code__c Unsupported custom field type conversion attempted.`

## Resolution

```shell
Salesforce can not convert field {1} to its new type with a deployment.
- Change the type of {1} manually in the target org, if Setup allows this conversion
- Or create a new field with the new type, copy the data, then delete {1}
```
