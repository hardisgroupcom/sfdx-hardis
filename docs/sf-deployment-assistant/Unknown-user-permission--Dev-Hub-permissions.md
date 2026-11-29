---
title: "Unknown user permission: Dev Hub permissions (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin Unknown user permission: packaging2promoteversion\""
---
<!-- markdownlint-disable MD013 -->
# Unknown user permission: Dev Hub permissions

## Detection

- RegExp: `Error (.*) Unknown user permission: (\w*Packaging2\w*)`
- Replaces: [Unknown user permission](../sf-deployment-assistant/Unknown-user-permission.md)

## Examples

- `Error Admin Unknown user permission: packaging2promoteversion`

## Resolution

```shell
Permission {2} only exists in an org where Dev Hub is enabled (usually production): the target org of {1} does not have it.
- sfdx-hardis removes such permissions before each deployment with the built-in replacement rule builtin-unknown-user-permissions: check it is on (https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules-builtin/)
- Or remove the <userPermissions> block of {2} from {1}
```
