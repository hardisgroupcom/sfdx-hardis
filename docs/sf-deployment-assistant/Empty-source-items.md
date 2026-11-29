---
title: "Empty source items (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account Required field is missing: sharingOwnerRules\""
---
<!-- markdownlint-disable MD013 -->
# Empty source items

## Detection

- String: `Required field is missing: sharingOwnerRules`
- String: `Required field is missing: standardValue`
- String: `Required field is missing: valueTranslation`

## Examples

- `Error Account Required field is missing: sharingOwnerRules`

## Resolution

```shell
You probably retrieved empty items, that must not be included within the SFDX project
To remove them, please run sf hardis:project:clean:emptyitems
```
