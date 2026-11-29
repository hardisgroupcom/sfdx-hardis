---
title: "Hidden standard button unknown (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout In field: excludeButtons, no such standard action:SmartFillEnrich\""
---
<!-- markdownlint-disable MD013 -->
# Hidden standard button unknown

## Detection

- RegExp: `Error (.*) In field: excludeButtons, no such standard action:\s*(\w+)`

## Examples

- `Error Account-Account Layout In field: excludeButtons, no such standard action:SmartFillEnrich`

## Resolution

```shell
Layout {1} hides the standard button {2}, which does not exist in the target org (its feature is not enabled there).
- Remove <excludeButtons>{2}</excludeButtons> from {1}
- Or enable the feature that brings {2} in the target org
```
