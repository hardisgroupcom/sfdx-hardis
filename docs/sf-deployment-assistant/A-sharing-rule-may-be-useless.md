---
title: "A sharing rule may be useless (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account Required field is missing: sharingCriteriaRules\""
---
<!-- markdownlint-disable MD013 -->
# A sharing rule may be useless

## Detection

- String: `Required field is missing: sharingCriteriaRules`

## Examples

- `Error Account Required field is missing: sharingCriteriaRules`

## Resolution

```shell
Are you sure you need this sharing rule ? You may remove it from the sfdx project
```
