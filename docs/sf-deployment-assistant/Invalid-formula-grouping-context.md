---
title: "Invalid formula grouping context (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Pipeline_Report Invalid custom summary formula definition: You must select a grouping context to use any report summary function.\""
---
<!-- markdownlint-disable MD013 -->
# Invalid formula grouping context

## Detection

- String: `Invalid custom summary formula definition: You must select a grouping context to use any report summary function`

## Examples

- `Error Pipeline_Report Invalid custom summary formula definition: You must select a grouping context to use any report summary function.`

## Resolution

```shell
A summary formula of report {1} uses a summary function (PREVGROUPVAL, PARENTGROUPVAL...) without its grouping context.
- Update the report definition, see -> https://salesforce.stackexchange.com/questions/294850/grouping-error-with-prevgroupval-function
- If business users maintain this report in the org, list it in manifest/package-no-overwrite.xml, so CI/CD deploys it only once (https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/)
```
