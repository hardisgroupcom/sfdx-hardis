---
title: "Unsupported sharing configuration (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Contact Sharing rules are not supported for Contact since it's org wide default is Controlled by Parent\""
---
<!-- markdownlint-disable MD013 -->
# Unsupported sharing configuration

## Detection

- RegExp: `not supported for (.*) since it's org wide default is`

## Examples

- `Error Contact Sharing rules are not supported for Contact since it's org wide default is Controlled by Parent`

## Resolution

```shell
Consistency error between {1} sharing settings and {1} object configuration
Please check https://salesforce.stackexchange.com/questions/260923/sfdx-deploying-contact-sharing-rules-on-a-fresh-deployment
If you already did that, please try again to run the job
```
