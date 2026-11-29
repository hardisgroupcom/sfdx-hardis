---
title: "Missing feature Product Request (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: field - no CustomObject named ProductRequest found\""
---
<!-- markdownlint-disable MD013 -->
# Missing feature Product Request

## Detection

- String: `ProductRequest`
- Replaces: [Custom object not found](../sf-deployment-assistant/Custom-object-not-found.md)

## Examples

- `Error Admin In field: field - no CustomObject named ProductRequest found`

## Resolution

```shell
The ProductRequest object is not available in the target org.
- Remove its references from profiles and permission sets: sf hardis:project:clean:references --type productrequest
- Add productrequest to autoCleanTypes in .sfdx-hardis.yml, so sfdx-hardis removes them each time a User Story is saved (https://sfdx-hardis.cloudity.com/salesforce-devops-config-cleaning/)
```
