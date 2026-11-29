---
title: "Global value set of a record type not resolved (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Partner Global value set Regions in record type Partner on the entity Account cannot be resolved\""
---
<!-- markdownlint-disable MD013 -->
# Global value set of a record type not resolved

## Detection

- RegExp: `Error (.*) Global value set (.*) in record type (.*) on the entity (.*) cannot be resolved`

## Examples

- `Error Account.Partner Global value set Regions in record type Partner on the entity Account cannot be resolved`

## Resolution

```shell
Record type {3} of {4} uses global value set {2}, which is not in the target org.
- Add the GlobalValueSet {2} to your sources and package.xml
- Or remove the values of {2} from record type {3}
```
