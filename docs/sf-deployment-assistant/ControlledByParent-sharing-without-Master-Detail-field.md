---
title: "ControlledByParent sharing without Master-Detail field (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Line__c Cannot set sharingModel to ControlledByParent on a CustomObject without a MasterDetail relationship field\""
---
<!-- markdownlint-disable MD013 -->
# ControlledByParent sharing without Master-Detail field

## Detection

- RegExp: `Error (.*) Cannot set sharingModel to ControlledByParent on a CustomObject without a MasterDetail relationship field`

## Examples

- `Error Invoice_Line__c Cannot set sharingModel to ControlledByParent on a CustomObject without a MasterDetail relationship field`

## Resolution

```shell
{1} is deployed with sharing model ControlledByParent, but its Master-Detail field is not in the deployment.
- Add the Master-Detail field of {1} to your sources and package.xml, even if it did not change
- Or deploy the Master-Detail field first, then {1}
```
