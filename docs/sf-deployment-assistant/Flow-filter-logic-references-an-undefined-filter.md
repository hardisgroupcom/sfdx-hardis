---
title: "Flow filter logic references an undefined filter (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Flow Invalid condition logic: The filter logic references an undefined filter: 3\""
---
<!-- markdownlint-disable MD013 -->
# Flow filter logic references an undefined filter

## Detection

- RegExp: `Error (.*) Invalid condition logic: The filter logic references an undefined filter: (\S+)`

## Examples

- `Error Invoice_Flow Invalid condition logic: The filter logic references an undefined filter: 3`

## Resolution

```shell
In flow {1}, a filter logic (like 1 AND 2) names condition {2}, which does not exist, often after a merge.
- Fix the <filterLogic> or <conditionLogic> of the element, so it only names its existing conditions
```
