---
title: "Lightning component module not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error invoiceList No MODULE named markup://c:invoiceRow found\""
---
<!-- markdownlint-disable MD013 -->
# Lightning component module not found

## Detection

- RegExp: `Error (.*) No MODULE named markup:\/\/(\S+) found`

## Examples

- `Error invoiceList No MODULE named markup://c:invoiceRow found`

## Resolution

```shell
Component {1} uses {2}, which is not in the target org.
- Add the component {2} to your sources and package.xml
- Or fix the import or the tag in {1}, and check the case of the name
```
