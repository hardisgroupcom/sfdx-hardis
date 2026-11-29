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
Field Service is not enabled in the target org.
- Enable it in the target org (Setup -> Field Service Settings), see https://help.salesforce.com/articleView?id=sf.fs_enable.htm&type=5
- The built-in replacement rule builtin-unknown-user-permissions removes the user permissions the target org does not have: check it is on (https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules-builtin/)
```
