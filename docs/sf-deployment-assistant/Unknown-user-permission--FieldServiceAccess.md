---
title: "Unknown user permission: FieldServiceAccess (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin Unknown user permission: FieldServiceAccess\""
---
<!-- markdownlint-disable MD013 -->
# Unknown user permission: FieldServiceAccess

## Detection

- String: `Unknown user permission: FieldServiceAccess`
- Replaces: [Unknown user permission](../sf-deployment-assistant/Unknown-user-permission.md)

## Examples

- `Error Admin Unknown user permission: FieldServiceAccess`

## Resolution

```shell
You need to enable the "Field Service Access" permission in the target org
Please check https://help.salesforce.com/articleView?id=sf.fs_enable.htm&type=5
```
