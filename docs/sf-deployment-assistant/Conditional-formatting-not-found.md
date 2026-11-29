---
title: "Conditional formatting not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account_Record_Page Revenue_Colors isn't a valid value for Conditional Formatting.\""
---
<!-- markdownlint-disable MD013 -->
# Conditional formatting not found

## Detection

- RegExp: `Error (.*) (\S+) isn't a valid value for Conditional Formatting`

## Examples

- `Error Account_Record_Page Revenue_Colors isn't a valid value for Conditional Formatting.`

## Resolution

```shell
Lightning page {1} uses conditional formatting {2}, defined in a UiFormatSpecificationSet that is not in the target org.
- Add the UiFormatSpecificationSet {2} to your sources and package.xml, and deploy it with {1}
```
