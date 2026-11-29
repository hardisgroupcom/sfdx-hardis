---
title: "Apex action of a Lightning component not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error invoiceList Unable to find Apex action class referenced as 'InvoiceController'.\""
---
<!-- markdownlint-disable MD013 -->
# Apex action of a Lightning component not found

## Detection

- RegExp: `Error (.*) Unable to find Apex action (class|method) referenced as '([^']+)'`

## Examples

- `Error invoiceList Unable to find Apex action class referenced as 'InvoiceController'.`

## Resolution

```shell
Component {1} calls Apex {2} {3}, which is not in the target org, or is not callable from a component.
- Add the Apex class to your sources and package.xml
- Check that the method is static and @AuraEnabled, in a public or global class
- Check the import in {1}: @salesforce/apex/ClassName.methodName
```
