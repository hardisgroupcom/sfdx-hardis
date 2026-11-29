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
- Turn it on from git: commit force-app/main/default/settings/Opportunity.settings-meta.xml with <enableOpportunityTeam>true</enableOpportunityTeam> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or in Setup -> Opportunity Team Settings -> Enable Team Selling
- Scratch org setting:
"opportunitySettings": {
  "enableOpportunityTeam": true
}
```
