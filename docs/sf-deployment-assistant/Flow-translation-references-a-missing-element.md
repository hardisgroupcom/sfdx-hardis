---
title: "Flow translation references a missing element (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error fr The translation for the 'Invoice_Flow' flow references the Old_Screen screen, which isn't available in the flow.\""
---
<!-- markdownlint-disable MD013 -->
# Flow translation references a missing element

## Detection

- RegExp: `Error (.*) The translation for the (.*) flow references the (.*), which isn't available in the flow`

## Examples

- `Error fr The translation for the 'Invoice_Flow' flow references the Old_Screen screen, which isn't available in the flow.`

## Resolution

```shell
Translation {1} translates {3}, which flow {2} does not have anymore.
- Remove the block of {3} from the translation files of {2}
- Or retrieve the translations of {2} again with the Metadata Retriever of VS Code, and commit them
```
