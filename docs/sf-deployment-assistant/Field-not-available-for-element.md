---
title: "Field not available for element (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout Field Code__c is not available for this element\""
---
<!-- markdownlint-disable MD013 -->
# Field not available for element

## Detection

- RegExp: `Field (.*) is not available for`

## Examples

- `Error Account-Account Layout Field Code__c is not available for this element`

## Resolution

```shell
You probably changed the type of field {1}.
Find field {1} in the source XML, and remove the section using it
```
