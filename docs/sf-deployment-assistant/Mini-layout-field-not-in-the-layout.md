---
title: "Mini layout field not in the layout (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout miniLayoutField: Code__c is not present in the full layout\""
---
<!-- markdownlint-disable MD013 -->
# Mini layout field not in the layout

## Detection

- RegExp: `Error (.*) miniLayoutField: (.*) is not present in the full layout`

## Examples

- `Error Account-Account Layout miniLayoutField: Code__c is not present in the full layout`

## Resolution

```shell
Layout {1} shows {2} in its mini layout (hover details), but {2} is not in its sections.
- Add {2} to a <layoutSections> block of {1}
- Or remove <fields>{2}</fields> from the <miniLayout> of {1}
```
