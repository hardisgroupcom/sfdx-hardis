---
title: "Missing report (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_Dashboard The Pipeline report chart has a problem with the \"reportName\" field\""
---
<!-- markdownlint-disable MD013 -->
# Missing report

## Detection

- RegExp: `Error (.*) The (.*) report chart has a problem with the "reportName" field`

## Examples

- `Error Sales_Dashboard The Pipeline report chart has a problem with the "reportName" field`

## Resolution

```shell
{1} uses report {2}, which is not in the target org.
- Deploy it: retrieve it from your org with the Metadata Retriever of VS Code, commit it and save your User Story: sfdx-hardis adds it to manifest/package.xml. With a command: sf project retrieve start -m Report:FOLDER_NAME/{2}
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
- If business users maintain the report in the org, list it in manifest/package-no-overwrite.xml, so CI/CD deploys it only once (https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/)
```
