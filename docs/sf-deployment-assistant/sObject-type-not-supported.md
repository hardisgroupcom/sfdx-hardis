---
title: "sObject type not supported (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error InvoiceService sObject type 'Invoice__c' is not supported.\""
---
<!-- markdownlint-disable MD013 -->
# sObject type not supported

## Detection

- RegExp: `Error (.*) sObject type '(\w+)' is not supported`

## Examples

- `Error InvoiceService sObject type 'Invoice__c' is not supported.`

## Resolution

```shell
Apex {1} uses object {2}, which the target org does not have, or that the deployment user can not access.
- Add the object {2} to your sources and package.xml
- Check the API name: __c suffix, namespace prefix
- If {2} is a standard object, enable the feature that brings it in the target org
```
