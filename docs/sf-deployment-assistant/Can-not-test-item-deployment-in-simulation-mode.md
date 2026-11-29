---
title: "Can not test item deployment in simulation mode (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice__c.Account__c Test only deployment cannot update a field from a Lookup to MasterDetail\""
---
<!-- markdownlint-disable MD013 -->
# Can not test item deployment in simulation mode

## Detection

- RegExp: `Test only deployment cannot update`

## Examples

- `Error Invoice__c.Account__c Test only deployment cannot update a field from a Lookup to MasterDetail`

## Resolution

```shell
THIS IS A FALSE POSITIVE of the deployment check
A validation (check only deployment) can not make this change: the real deployment, after the merge of the Pull Request, will pass
```
