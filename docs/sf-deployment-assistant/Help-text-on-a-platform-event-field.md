---
title: "Help text on a platform event field (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Order_Event__e.Status__c Cannot specify: inlineHelpText for platform event field\""
---
<!-- markdownlint-disable MD013 -->
# Help text on a platform event field

## Detection

- RegExp: `Error (.*) Cannot specify: inlineHelpText for platform event field`

## Examples

- `Error Order_Event__e.Status__c Cannot specify: inlineHelpText for platform event field`

## Resolution

```shell
Platform event fields do not accept help text: remove <inlineHelpText> from the field file of {1}
```
