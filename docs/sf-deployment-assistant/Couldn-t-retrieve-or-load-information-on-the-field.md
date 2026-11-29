---
title: "Couldn't retrieve or load information on the field (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account_Record_Page Something went wrong. We couldn't retrieve or load the information on the field: Account.Old__c.\""
---
<!-- markdownlint-disable MD013 -->
# Couldn't retrieve or load information on the field

## Detection

- RegExp: `Error (.*) Something went wrong. We couldn't retrieve or load the information on the field: (.*)\.`

## Examples

- `Error Account_Record_Page Something went wrong. We couldn't retrieve or load the information on the field: Account.Old__c.`

## Resolution

```shell
{1} refers to field {2}, which is not in the target org. You can either:
- Deploy {2}: retrieve it from your org with the Metadata Retriever of VS Code, commit it and save your User Story: sfdx-hardis adds it to manifest/package.xml
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
- Remove the reference to {2} from {1}
```
