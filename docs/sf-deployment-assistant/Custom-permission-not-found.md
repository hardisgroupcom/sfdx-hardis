---
title: "Custom permission not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: customPermission - no CustomPermission named Bypass_Validation found\""
---
<!-- markdownlint-disable MD013 -->
# Custom permission not found

## Detection

- RegExp: `Error (.*) In field: customPermission - no CustomPermission named (.*) found`

## Examples

- `Error Admin In field: customPermission - no CustomPermission named Bypass_Validation found`

## Resolution

```shell
{1} grants custom permission {2}, which is not in the target org.
- Add the CustomPermission {2} to your sources and package.xml
- Or remove the <customPermissions> block of {2} from {1}
```
