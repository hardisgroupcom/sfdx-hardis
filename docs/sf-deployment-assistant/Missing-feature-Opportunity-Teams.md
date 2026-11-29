---
title: "Missing feature Opportunity Teams (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: field - no CustomObject named OpportunityTeamMember found\""
---
<!-- markdownlint-disable MD013 -->
# Missing feature Opportunity Teams

## Detection

- String: `OpportunityTeam`
- Replaces: [Custom object not found](../sf-deployment-assistant/Custom-object-not-found.md)

## Examples

- `Error Admin In field: field - no CustomObject named OpportunityTeamMember found`

## Resolution

```shell
Opportunity Teams must be activated in the target org.
- Org: Setup -> Opportunity Team Settings -> Enable Team Selling
- Scratch org:
"opportunitySettings": {
  "enableOpportunityTeam": true
}
```
