---
title: "Missing field MiddleName (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error ContactService Variable does not exist: MiddleName (8:20)\""
---
<!-- markdownlint-disable MD013 -->
# Missing field MiddleName

## Detection

- String: `field MiddleName`
- String: `Variable does not exist: MiddleName`
- Replaces: [Variable does not exist](../sf-deployment-assistant/Variable-does-not-exist.md)

## Examples

- `Error ContactService Variable does not exist: MiddleName (8:20)`

## Resolution

```shell
Middle names must be activated in the target org.
- Turn it on from git: commit force-app/main/default/settings/Name.settings-meta.xml with <enableMiddleName>true</enableMiddleName> (retrieve it with the Metadata Retriever of VS Code), and deploy it in a Pull Request merged before this one
- Or activate them in Setup -> User Interface -> "Enable Middle Names for Person Names"
- Scratch org setting:
"nameSettings": {
  "enableMiddleName": true
}
```
