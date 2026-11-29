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
- Org: Setup -> Account Teams -> Enable
- Scratch org setting:
"accountSettings": {
  "enableAccountTeams": true
}
```
