---
title: "Apex class access not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: apexClass - no ApexClass named InvoiceController found\""
---
<!-- markdownlint-disable MD013 -->
# Apex class access not found

## Detection

- RegExp: `Error (.*) In field: apexClass - no ApexClass named (.*) found`

## Examples

- `Error Admin In field: apexClass - no ApexClass named InvoiceController found`

## Resolution

```shell
{1} gives access to Apex class {2}, which is not in the target org.
- Add the ApexClass {2} to your sources and package.xml
- Or remove the <classAccesses> block of {2} from {1}
```
