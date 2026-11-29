---
title: "Missing field Suffix (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Contact_Form Invalid field Suffix for SObject Contact\""
---
<!-- markdownlint-disable MD013 -->
# Missing field Suffix

## Detection

- String: `field Suffix`

## Examples

- `Error Contact_Form Invalid field Suffix for SObject Contact`

## Resolution

```shell
Name suffixes must be activated in the target org.
- Turn it on from git: commit force-app/main/default/settings/Name.settings-meta.xml with <enableNameSuffix>true</enableNameSuffix> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or activate them in Setup -> User Interface -> "Enable Name Suffixes for Person Names"
- Scratch org setting:
"nameSettings": {
  "enableNameSuffix": true
}
```
