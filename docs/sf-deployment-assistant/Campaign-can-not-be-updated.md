---
title: "Campaign can not be updated (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Spring_Campaign The object \"Campaign\" can't be updated\""
---
<!-- markdownlint-disable MD013 -->
# Campaign can not be updated

## Detection

- String: `The object "Campaign" can't be updated`

## Examples

- `Error Spring_Campaign The object "Campaign" can't be updated`

## Resolution

```shell
Campaigns need the Marketing User checkbox on the user.
- In the target org, check Marketing User on the user of the CI/CD deployments (Setup -> Users)
- In a scratch org, add MarketingUser to the features of project-scratch-def.json
```
