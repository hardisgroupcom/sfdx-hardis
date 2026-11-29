---
title: "NoTestRun not allowed in production (Deployment assistant)"
description: "How to solve Salesforce deployment error \"INVALID_OPERATION: testLevel of NoTestRun cannot be used in production organizations\""
---
<!-- markdownlint-disable MD013 -->
# NoTestRun not allowed in production

## Detection

- String: `testLevel of NoTestRun cannot be used in production organizations`
- Applies to: deployment errors

## Examples

- `INVALID_OPERATION: testLevel of NoTestRun cannot be used in production organizations`

## Resolution

```shell
A deployment to a production org always runs Apex tests.
- Use test level RunLocalTests (the default) or RunSpecifiedTests: check testLevel in the .sfdx-hardis.yml of the branch
```
