---
title: "CRM Analytics: A Recipe must specify a DataFlow (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_Recipe A Recipe must specify a Dataflow\""
---
<!-- markdownlint-disable MD013 -->
# CRM Analytics: A Recipe must specify a DataFlow

## Detection

- RegExp: `Error (.*) A Recipe must specify a Dataflow`

## Examples

- `Error Sales_Recipe A Recipe must specify a Dataflow`

## Resolution

```shell
Recipe {1} needs its WaveDataFlow {1} in the deployment.
- Retrieve it with the Metadata Retriever of VS Code (or sf project retrieve start -m WaveDataFlow:{1} -o SOURCE_ORG_USERNAME), commit it and save your User Story
- Or retrieve all the CRM Analytics sources at once with sf hardis:org:retrieve:source:analytics -o SOURCE_ORG_USERNAME
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
  - https://salesforce.stackexchange.com/a/365453/33522
  - https://help.salesforce.com/s/articleView?id=000319274&type=1
```
