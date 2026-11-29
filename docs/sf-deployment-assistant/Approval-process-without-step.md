---
title: "Approval process without step (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice__c.Invoice_Approval An approval process can't be active until it has at least one approval step.\""
---
<!-- markdownlint-disable MD013 -->
# Approval process without step

## Detection

- String: `An approval process can't be active until it has at least one approval step`

## Examples

- `Error Invoice__c.Invoice_Approval An approval process can't be active until it has at least one approval step.`

## Resolution

```shell
The approval process is deployed active without any step, often because its steps changed while it was active.
- Deploy it with <active>false</active>, then activate it in the target org
- To change the steps of an active process, clone it into a new process, and deactivate the old one
```
