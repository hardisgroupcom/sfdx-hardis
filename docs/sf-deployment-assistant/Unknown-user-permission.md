---
title: "Unknown user permission (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin Unknown user permission: ManageDataIntegrations\""
---
<!-- markdownlint-disable MD013 -->
# Unknown user permission

## Detection

- String: `Unknown user permission:`

## Examples

- `Error Admin Unknown user permission: ManageDataIntegrations`

## Resolution

```shell
You can:
- enable the related permission in the target org
- or remove references to the permission in source XML files (Probably a Profile or a Permission set)
```
