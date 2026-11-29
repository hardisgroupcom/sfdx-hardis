---
title: "Unknown user permission: CreateAuditFields (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin Unknown user permission: CreateAuditFields\""
---
<!-- markdownlint-disable MD013 -->
# Unknown user permission: CreateAuditFields

## Detection

- String: `Unknown user permission: CreateAuditFields`
- Replaces: [Unknown user permission](../sf-deployment-assistant/Unknown-user-permission.md)

## Examples

- `Error Admin Unknown user permission: CreateAuditFields`

## Resolution

```shell
You need to enable the "Create audit field" permission in the target org
Please check https://help.salesforce.com/articleView?id=000334139&type=1&mode=1
```
