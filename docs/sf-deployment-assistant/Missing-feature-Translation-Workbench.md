---
title: "Missing feature Translation Workbench (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error force-app/main/default/reports/Sales/Pipeline.report-meta.xml Sales/Pipeline Invalid value for filterlanguage\""
---
<!-- markdownlint-disable MD013 -->
# Missing feature Translation Workbench

## Detection

- RegExp: `report-meta.xml(.*)filterlanguage`

## Examples

- `Error force-app/main/default/reports/Sales/Pipeline.report-meta.xml Sales/Pipeline Invalid value for filterlanguage`

## Resolution

```shell
Translation workbench must be activated in the target org.
- Org: Setup -> https://help.salesforce.com/articleView?id=sf.customize_wbench.htm&type=5
- Scratch org:
"languageSettings": {
  "enableTranslationWorkbench":  true,
  "enableEndUserLanguages": true
}
```
