---
title: "Custom metadata type not available (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Setting.Default Custom metadata type \"Setting__mdt\" is not available in this organization\""
---
<!-- markdownlint-disable MD013 -->
# Custom metadata type not available

## Detection

- RegExp: `Error (.*) Custom metadata type "?([^"\s]+)"? is not available in this organization`

## Examples

- `Error Setting.Default Custom metadata type "Setting__mdt" is not available in this organization`

## Resolution

```shell
Records of {2} are deployed, but the custom metadata type {2} itself is not in the target org.
- Add the CustomObject {2} (folder objects/{2}) to your sources and package.xml
- Or deploy the type before its records
```
