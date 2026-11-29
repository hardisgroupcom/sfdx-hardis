---
title: "Not available for deploy for this API version (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Customer_Agent Not available for deploy for this API version\""
---
<!-- markdownlint-disable MD013 -->
# Not available for deploy for this API version

## Detection

- RegExp: `Error (.*) Not available for deploy for this API version`

## Examples

- `Error Customer_Agent Not available for deploy for this API version`

## Resolution

```shell
{1} has a metadata type that this API version can not deploy anymore (for example GenAiPlanner, replaced by GenAiPlannerBundle from API 64).
- Retrieve {1} again with its new type, and remove the files and package.xml entries of the old type
- Or deploy with an API version that still supports the old type
```
