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
The target org does not have this user permission: unknown to its API version, or not enabled by its licenses and features.
- sfdx-hardis removes such permissions before each deployment with the built-in replacement rule builtin-unknown-user-permissions: check it is on in .sfdx-hardis.yml (https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules-builtin/)
- Or enable the feature that brings the permission in the target org
- Or remove the permission from the profile or permission set
```
