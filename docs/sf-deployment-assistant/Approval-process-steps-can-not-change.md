---
title: "Approval process steps can not change (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice__c.Invoice_Approval Once an approval process has been activated, you cannot add or remove steps. Please create a new approval process from this one for modification.\""
---
<!-- markdownlint-disable MD013 -->
# Approval process steps can not change

## Detection

- String: `Once an approval process has been activated, you cannot add or remove steps`

## Examples

- `Error Invoice__c.Invoice_Approval Once an approval process has been activated, you cannot add or remove steps. Please create a new approval process from this one for modification.`

## Resolution

```shell
An approval process that has been active keeps its steps forever.
- Create a new approval process from this one (Clone in Setup -> Approval Processes) with a new name, and deploy it
- Deactivate the old process in the target org once the new one is active
```
