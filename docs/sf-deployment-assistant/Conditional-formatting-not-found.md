---
title: "Conditional formatting not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account_Record_Page Revenue_Colors isn't a valid value for Conditional Formatting.\""
---
<!-- markdownlint-disable MD013 -->
# Conditional formatting not found

## Detection

- RegExp: `Error (.*) (\S+) isn't a valid value for Conditional Formatting`

## Examples

- `Error Account_Record_Page Revenue_Colors isn't a valid value for Conditional Formatting.`

## Resolution

```shell
Lightning page {1} uses conditional formatting {2}, defined in a UiFormatSpecificationSet that is not in the target org.
- Deploy the UiFormatSpecificationSet {2} with {1}: retrieve it from your org with the Metadata Retriever of VS Code, commit it and save your User Story: sfdx-hardis adds it to manifest/package.xml
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
```
