---
title: "Permission can not be modified on a standard profile (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Read Only You may not modify the permission ViewSetup while editing a Standard Profile\""
---
<!-- markdownlint-disable MD013 -->
# Permission can not be modified on a standard profile

## Detection

- RegExp: `Error (.*) You may not modify the permission (.*) while editing a Standard Profile`

## Examples

- `Error Read Only You may not modify the permission ViewSetup while editing a Standard Profile`

## Resolution

```shell
A deployment can not give or remove permission {2} on the standard profile {1}.
- Remove the <userPermissions> block of {2} from {1}
- If users need {2}, give it with a permission set
- If {2} comes with a feature, enable the same feature in the source and target orgs
```
