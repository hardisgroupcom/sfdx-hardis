---
title: "Child relationship name already used (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice__c.Account__c There is already a Child Relationship named Invoices on Account.\""
---
<!-- markdownlint-disable MD013 -->
# Child relationship name already used

## Detection

- RegExp: `Error (.*) There is already a Child Relationship named (\S+) on (\w+)`

## Examples

- `Error Invoice__c.Account__c There is already a Child Relationship named Invoices on Account.`

## Resolution

```shell
A deleted field of the target org still holds the relationship name {2} on {3}: deleted fields stay 15 days in the org.
- In the target org, open Setup -> Object Manager -> the object of the deleted field -> Deleted Fields, then Erase it
- Or give another <relationshipName> to {1}
```
