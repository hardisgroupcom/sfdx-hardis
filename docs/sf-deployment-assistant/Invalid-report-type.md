---
title: "Invalid report type (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales/Pipeline_Report invalid report type\""
---
<!-- markdownlint-disable MD013 -->
# Invalid report type

## Detection

- RegExp: `Error (.*) invalid report type`

## Examples

- `Error Sales/Pipeline_Report invalid report type`

## Resolution

```shell
The report type of report {1} is not in the target org.
- Open report {1} to see what report type it uses
- Deploy the report type: retrieve it from your org with the Metadata Retriever of VS Code, commit it and save your User Story: sfdx-hardis adds it to manifest/package.xml
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
- If business users maintain this report in the org, list it in manifest/package-no-overwrite.xml (https://sfdx-hardis.cloudity.com/salesforce-devops-config-overwrite/)
```
