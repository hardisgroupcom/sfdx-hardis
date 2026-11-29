---
title: "Approval process with pending records (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice__c.Invoice_Approval You can't delete this approval process because records were submitted for approval and haven't completed the process\""
---
<!-- markdownlint-disable MD013 -->
# Approval process with pending records

## Detection

- String: `You can't delete this approval process because records were submitted for approval`

## Examples

- `Error Invoice__c.Invoice_Approval You can't delete this approval process because records were submitted for approval and haven't completed the process`

## Resolution

```shell
Records are still waiting in this approval process in the target org.
- Approve, reject or recall the pending records in the target org
- Then deploy the deletion again
```
