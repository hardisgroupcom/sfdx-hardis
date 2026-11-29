---
title: "Enable CRM Analytics (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_Analytics The Analytics Cloud Integration User does not exist. It should be created by enabling the CRM Analytics Cloud preference\""
---
<!-- markdownlint-disable MD013 -->
# Enable CRM Analytics

## Detection

- String: `It should be created by enabling the CRM Analytics Cloud preference`

## Examples

- `Error Sales_Analytics The Analytics Cloud Integration User does not exist. It should be created by enabling the CRM Analytics Cloud preference`

## Resolution

```shell
You must enable CRM Analytics (ex Wave, Einstein Analytics & Tableau CRM) in the target org.
You probably also need to add CRM Analytics Admin Permission Set assignment to the deployment user
```
