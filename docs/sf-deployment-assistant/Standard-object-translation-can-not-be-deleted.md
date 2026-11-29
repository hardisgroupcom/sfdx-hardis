---
title: "Standard object translation can not be deleted (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-fr The CustomObjectTranslation called Account-fr is standard and cannot be deleted\""
---
<!-- markdownlint-disable MD013 -->
# Standard object translation can not be deleted

## Detection

- RegExp: `Error (.*) The CustomObjectTranslation called (.*) is standard and cannot be deleted`

## Examples

- `Error Account-fr The CustomObjectTranslation called Account-fr is standard and cannot be deleted`

## Resolution

```shell
The translation {2} of a standard object can not be deleted.
- Remove {2} from destructiveChanges.xml
- To stop translating it, disable the language in the Translation Workbench of the target org
```
