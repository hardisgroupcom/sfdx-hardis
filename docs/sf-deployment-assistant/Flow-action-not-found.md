---
title: "Flow action not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Flow Send_Invoice (Action) - We can't find an action with the name and action type that you specified.\""
---
<!-- markdownlint-disable MD013 -->
# Flow action not found

## Detection

- RegExp: `Error (\S+) (.*)We can't find an action with the name and action type that you specified`

## Examples

- `Error Invoice_Flow Send_Invoice (Action) - We can't find an action with the name and action type that you specified.`

## Resolution

```shell
Flow {1} calls an action (invocable Apex, prompt template, quick action...) that is not in the target org.
- Deploy the called item with the flow: retrieve it from your org with the Metadata Retriever of VS Code, commit it and save your User Story: sfdx-hardis adds it to manifest/package.xml
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
- Check that its name and type in the flow match the item
```
