---
title: "Permission depends on other permissions (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Support Permission ManageCases depends on permission(s): EditCaseComments\""
---
<!-- markdownlint-disable MD013 -->
# Permission depends on other permissions

## Detection

- RegExp: `Error (.*) Permission (.*) depends on permission\(s\): (.*)`

## Examples

- `Error Support Permission ManageCases depends on permission(s): EditCaseComments`

## Resolution

```shell
In {1}, permission {2} needs {3}.
- Add the <userPermissions> of {3} with <enabled>true</enabled> to {1}
- Or remove {2} from {1}
```
