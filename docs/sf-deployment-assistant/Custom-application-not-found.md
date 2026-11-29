---
title: "Custom application not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_User In field: application - no CustomApplication named Sales_Console found\""
---
<!-- markdownlint-disable MD013 -->
# Custom application not found

## Detection

- RegExp: `Error (.*) In field: application - no CustomApplication named (.*) found`

## Examples

- `Error Sales_User In field: application - no CustomApplication named Sales_Console found`

## Resolution

```shell
{1} gives access to the application {2}, which is not in the target org.
- Add the CustomApplication {2} to your sources and to the CustomApplication section of package.xml
- Or remove the <applicationVisibilities> block of {2} from {1}
```
