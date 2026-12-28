---
title: "Variable does not exist (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error AccountService Variable does not exist: accountList (12:8)\""
---
<!-- markdownlint-disable MD013 -->
# Variable does not exist

## Detection

- RegExp: `Error (.*) Variable does not exist: (.*?)(?: \(\d+:\d+\))?\s*$`

## Examples

- `Error AccountService Variable does not exist: accountList (12:8)`
- `Error AccountService Variable does not exist: accountList`

## Resolution

```shell
Apex {1} uses {2}, unknown in the target org.
- If {2} is a field, an object or an Apex class of the project, deploy it: retrieve it from your org with the Metadata Retriever of VS Code, commit it and save your User Story: sfdx-hardis adds it to manifest/package.xml
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
- If {2} is a typo, fix it in {1}
```
