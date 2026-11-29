---
title: "QuickText is not a valid tab (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin QuickText is not a valid Tab\""
---
<!-- markdownlint-disable MD013 -->
# QuickText is not a valid tab

## Detection

- String: `QuickText is not a valid Tab`

## Examples

- `Error Admin QuickText is not a valid Tab`

## Resolution

```shell
Quick Text is not enabled in the target org.
- Enable Quick Text in the target org (Setup -> Quick Text Settings)
- Or remove the <tabVisibilities> block of standard-QuickText from the profile
```
