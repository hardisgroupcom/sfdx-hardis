---
title: "Workflow Rules not allowed in this org (Deployment assistant)"
description: "How to solve Salesforce deployment error \"INVALID_TYPE: Cannot use: WorkflowRule in this organization\""
---
<!-- markdownlint-disable MD013 -->
# Workflow Rules not allowed in this org

## Detection

- String: `Cannot use: WorkflowRule in this organization`
- Applies to: component errors, deployment errors

## Examples

- `INVALID_TYPE: Cannot use: WorkflowRule in this organization`

## Resolution

```shell
The edition of the target org does not allow Workflow Rules.
- Migrate the Workflow Rules to Flows (Setup -> Migrate to Flow)
- Meanwhile, remove the WorkflowRule items from package.xml, or let a deployment action do it before each deployment
```

## Deployment action

A deployment action can solve this error. Create it on the Pull Request of the current branch:

```shell
sf hardis:project:action:create --agent --scope pr --pr-id current --when pre-deploy --type remove-packagexml-items --label "Remove Workflow Rules from package.xml" --packagexml-items "WorkflowRule:*"
```

Documentation: https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-remove-packagexml-items/
