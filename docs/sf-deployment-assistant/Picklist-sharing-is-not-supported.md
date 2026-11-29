---
title: "Picklist sharing is not supported (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Type__c Picklist sharing is not supported\""
---
<!-- markdownlint-disable MD013 -->
# Picklist sharing is not supported

## Detection

- String: `Picklist sharing is not supported`

## Examples

- `Error Account.Type__c Picklist sharing is not supported`

## Resolution

```shell
You probably changed the type of a field.
Go manually make the change in the target org, so the deployment will pass

```
