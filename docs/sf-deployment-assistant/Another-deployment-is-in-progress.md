---
title: "Another deployment is in progress (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Deployment failed (ALREADY_IN_PROCESS)\""
---
<!-- markdownlint-disable MD013 -->
# Another deployment is in progress

## Detection

- String: `ALREADY_IN_PROCESS`
- Applies to: deployment errors

## Examples

- `Deployment failed (ALREADY_IN_PROCESS)`

## Resolution

```shell
Another deployment or setup change is running in the target org.
- Wait for it to finish (Setup -> Deployment Status), then run the job again
```
