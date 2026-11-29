---
title: "Too many fields with history tracking (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Code__c exceeded the allowed number of fields to track on a given entity\""
---
<!-- markdownlint-disable MD013 -->
# Too many fields with history tracking

## Detection

- RegExp: `Error (.*) exceeded the allowed number of fields to track`

## Examples

- `Error Account.Code__c exceeded the allowed number of fields to track on a given entity`

## Resolution

```shell
The object of {1} tracks the history of more fields than allowed (20 per object, 60 with Field Audit Trail).
- Remove <trackHistory>true</trackHistory> from the fields that do not need it
- Fields tracked in the target org but not in your sources count too: untrack them in the target org
```
