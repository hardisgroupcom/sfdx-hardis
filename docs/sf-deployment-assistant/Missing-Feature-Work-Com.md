---
title: "Missing Feature Work.Com (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: field - no CustomObject named WorkBadgeDefinition found\""
---
<!-- markdownlint-disable MD013 -->
# Missing Feature Work.Com

## Detection

- String: `WorkBadgeDefinition`
- Replaces: [Custom object not found](../sf-deployment-assistant/Custom-object-not-found.md)

## Examples

- `Error Admin In field: field - no CustomObject named WorkBadgeDefinition found`

## Resolution

```shell
Work.com feature must be activated in the target org.
- Org & Scratch: https://developer.salesforce.com/docs/atlas.en-us.workdotcom_dev_guide.meta/workdotcom_dev_guide/wdc_cc_setup_dev_org.htm
```
