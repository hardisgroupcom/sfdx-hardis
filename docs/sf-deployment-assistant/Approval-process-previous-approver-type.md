---
title: "Approval process previous approver type (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice__c.Invoice_Approval The approver null has an invalid type. Replace PreviousApprover with a valid enumeration value\""
---
<!-- markdownlint-disable MD013 -->
# Approval process previous approver type

## Detection

- String: `Replace PreviousApprover with a valid enumeration value`

## Examples

- `Error Invoice__c.Invoice_Approval The approver null has an invalid type. Replace PreviousApprover with a valid enumeration value`

## Resolution

```shell
A step of the approval process uses the approver type PreviousApprover, which the Metadata API can not deploy.
- Change the <type> of that approver in the approval process file (queue, user, relatedUserField...)
- Or remove it, deploy, then set the approver manually in the target org
```
