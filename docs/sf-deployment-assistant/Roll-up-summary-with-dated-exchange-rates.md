---
title: "Roll-up summary with dated exchange rates (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Total_Amount__c One of the objects selected for your roll-up summary uses dated exchange rates and the other object does not\""
---
<!-- markdownlint-disable MD013 -->
# Roll-up summary with dated exchange rates

## Detection

- String: `uses dated exchange rates and the other object does not`

## Examples

- `Error Account.Total_Amount__c One of the objects selected for your roll-up summary uses dated exchange rates and the other object does not`

## Resolution

```shell
With Advanced Currency Management, Salesforce refuses a roll-up summary of a currency field between an object with dated exchange rates (Opportunity...) and one without.
- Compute the total with a Flow or Apex instead of a roll-up summary
- Or disable Advanced Currency Management in the target org, if it is not needed
```
