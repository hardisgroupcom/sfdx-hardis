---
title: "Duplicate profile action override (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_Console CustomApplication - You specified one or more duplicate ProfileActionOverride values.\""
---
<!-- markdownlint-disable MD013 -->
# Duplicate profile action override

## Detection

- String: `You specified one or more duplicate ProfileActionOverride values`

## Examples

- `Error Sales_Console CustomApplication - You specified one or more duplicate ProfileActionOverride values.`

## Resolution

```shell
The application has the same <profileActionOverrides> block twice (same profile, page, form factor and record type), often after a merge.
- Remove the duplicate blocks from the application file
```
