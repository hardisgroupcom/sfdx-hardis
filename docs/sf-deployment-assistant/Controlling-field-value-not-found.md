---
title: "Controlling field value not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Sub_Region__c Control field value EMEA not found, valid values are APAC, AMER\""
---
<!-- markdownlint-disable MD013 -->
# Controlling field value not found

## Detection

- RegExp: `Error (.*) Control field value (.*) not found, valid values are (.*)`

## Examples

- `Error Account.Sub_Region__c Control field value EMEA not found, valid values are APAC, AMER`

## Resolution

```shell
Dependent picklist {1} uses the controlling value {2}, which the controlling field does not have in the target org.
- Add the controlling field (or its StandardValueSet or GlobalValueSet) with value {2} to the deployment
- Or remove the <valueSettings> blocks of {2} from {1}
```
