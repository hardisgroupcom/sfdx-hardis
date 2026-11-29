---
title: "Experience network not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners In field: Network - no Network named Partners found\""
---
<!-- markdownlint-disable MD013 -->
# Experience network not found

## Detection

- RegExp: `Error (.*) In field: Network - no Network named (.*) found`

## Examples

- `Error Partners In field: Network - no Network named Partners found`

## Resolution

```shell
{1} refers to the Experience Cloud site {2}, which is not in the target org.
- Deploy the Network {2} with its CustomSite and ExperienceBundle (or DigitalExperienceBundle): retrieve it from your org with the Metadata Retriever of VS Code, commit it and save your User Story: sfdx-hardis adds it to manifest/package.xml
- With delta deployments, an item that did not change in the Pull Request is not deployed: change it in the Pull Request, or turn on useDeltaDeploymentWithDependencies (https://sfdx-hardis.cloudity.com/salesforce-devops-config-delta-deployment/)
- After the first deployment of a site, publish it with a deployment action of type publish-community (https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-publish-community/)
```
