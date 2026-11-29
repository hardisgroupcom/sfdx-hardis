---
title: "Can not delete custom field (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Old_Field__c This custom field is referenced elsewhere in salesforce.com. : Apex Class - AccountService\""
---
<!-- markdownlint-disable MD013 -->
# Can not delete custom field

## Detection

- RegExp: `This (.*) is referenced elsewhere in salesforce.com`
- RegExp: `Le champ personnalisé (.*) est utilisé dans (.*)`

## Examples

- `Error Account.Old_Field__c This custom field is referenced elsewhere in salesforce.com. : Apex Class - AccountService`

## Resolution

```shell
Custom field {1} can not be deleted because it is used elsewhere. Remove its references and try again
THIS MAY BE A FALSE POSITIVE if you are just testing the deployment, as destructiveChanges are deployed separately from updated items deployment check
```
