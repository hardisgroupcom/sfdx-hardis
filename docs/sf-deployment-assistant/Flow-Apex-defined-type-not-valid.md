---
title: "Flow Apex-defined type not valid (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Flow InvoiceData - \"apexClass\" is invalid. Provide the API name of an Apex class that includes an Apex data type supported in flows.\""
---
<!-- markdownlint-disable MD013 -->
# Flow Apex-defined type not valid

## Detection

- String: `"apexClass" is invalid. Provide the API name of an Apex class that includes an Apex data type supported in flows`

## Examples

- `Error Invoice_Flow InvoiceData - "apexClass" is invalid. Provide the API name of an Apex class that includes an Apex data type supported in flows.`

## Resolution

```shell
A variable of the flow uses an Apex-defined type whose class is not in the target org, or has no property the flow can use.
- Add the Apex class to the deployment
- Check that the properties the flow uses are @AuraEnabled, with types supported in flows
```
