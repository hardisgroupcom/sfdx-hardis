---
title: "QuickText is not a valid tab (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin QuickText is not a valid Tab\""
---
<!-- markdownlint-disable MD013 -->
# QuickText is not a valid tab

## Detection

- String: `QuickText is not a valid Tab`

## Examples

- `Error Admin QuickText is not a valid Tab`

## Resolution

```shell
Quick Text is not enabled in the target org.
- Enable Quick Text in the target org (Setup -> Quick Text Settings)
- Or, to keep it for the orgs that have it, add a replacement rule that removes it before each deployment to the orgs that refuse it (https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/):
  sf hardis:project:replacement:create --agent --layer project --id remove-quick-text-tab --type xml-remove --files "**/profiles/*.profile-meta.xml" --xml-path "Profile/tabVisibilities[tab=standard-QuickText]" --include-branches TARGET_BRANCH
```
