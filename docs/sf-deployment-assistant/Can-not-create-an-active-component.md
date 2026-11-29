---
title: "Can not create an active component (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Assignment You can't create a Assignment Rule with an active status.\""
---
<!-- markdownlint-disable MD013 -->
# Can not create an active component

## Detection

- RegExp: `Error (.*) You can't create an? (.*) with an active status`

## Examples

- `Error Invoice_Assignment You can't create a Assignment Rule with an active status.`

## Resolution

```shell
{1} is a new {2}, and Salesforce does not create it already active.
- Deploy {1} inactive first, then activate it in the target org
- Next deployments can keep it active, once it exists in the target org
```
