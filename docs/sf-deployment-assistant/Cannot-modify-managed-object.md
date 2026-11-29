---
title: "Cannot modify managed object (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error acme__Admin Cannot modify managed object: entity=CustomPermissionSet, component=0PSAa000000AbCd, field=Description, state=installed\""
---
<!-- markdownlint-disable MD013 -->
# Cannot modify managed object

## Detection

- RegExp: `Error (.*) Cannot modify managed object: entity=(\w+), component=(\w+)`

## Examples

- `Error acme__Admin Cannot modify managed object: entity=CustomPermissionSet, component=0PSAa000000AbCd, field=Description, state=installed`

## Resolution

```shell
{1} belongs to a managed package installed in the target org: only the vendor of the package can change it.
- Remove {1} from your sources and from package.xml
- Or let a deployment action remove it from package.xml before each deployment
- Use the same package version in the source and target orgs, so the retrieved item matches the installed one
```

## Deployment action

A deployment action can solve this error. Create it on the Pull Request of the current branch:

```shell
sf hardis:project:action:create --agent --scope pr --pr-id current --when pre-deploy --type remove-packagexml-items --label "Remove managed item {1} from package.xml" --packagexml-items "METADATA_TYPE:{1}"
```

Before running it, replace METADATA_TYPE in the command with the real value.

Documentation: https://sfdx-hardis.cloudity.com/salesforce-devops-work-on-user-story-deployment-actions-remove-packagexml-items/
