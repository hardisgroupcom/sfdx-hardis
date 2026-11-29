---
title: "Missing Sales Team (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout Invalid field:TEAM.MEMBER in related list:RelatedAccountSalesTeam\""
---
<!-- markdownlint-disable MD013 -->
# Missing Sales Team

## Detection

- String: `related list:RelatedAccountSalesTeam`
- Replaces: [Invalid field in related list](../sf-deployment-assistant/Invalid-field-in-related-list.md)

## Examples

- `Error Account-Account Layout Invalid field:TEAM.MEMBER in related list:RelatedAccountSalesTeam`

## Resolution

```shell
Account Teams must be activated in the target org.
- Turn it on from git: commit force-app/main/default/settings/Account.settings-meta.xml with <enableAccountTeams>true</enableAccountTeams> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or in Setup -> Account Teams -> Enable
- Scratch org setting:
"accountSettings": {
  "enableAccountTeams": true
}
```
