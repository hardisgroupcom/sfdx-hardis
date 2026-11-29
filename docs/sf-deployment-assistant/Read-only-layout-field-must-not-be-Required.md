---
title: "Read only layout field must not be Required (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout Field:Code__c must not be Required\""
---
<!-- markdownlint-disable MD013 -->
# Read only layout field must not be Required

## Detection

- RegExp: `Field:(.*) must not be Required`

## Examples

- `Error Account-Account Layout Field:Code__c must not be Required`

## Resolution

```shell
You probably made read only field {1} that was required before.
Find field {1} in the layout source XML, then replace Required by Readonly
```
