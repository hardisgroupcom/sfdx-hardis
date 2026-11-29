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
The Translation Workbench must be activated in the target org.
- Turn it on from git: commit force-app/main/default/settings/Language.settings-meta.xml with <enableTranslationWorkbench>true</enableTranslationWorkbench> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or in Setup, see https://help.salesforce.com/articleView?id=sf.customize_wbench.htm&type=5
- Scratch org setting:
"languageSettings": {
  "enableTranslationWorkbench":  true,
  "enableEndUserLanguages": true
}
```
