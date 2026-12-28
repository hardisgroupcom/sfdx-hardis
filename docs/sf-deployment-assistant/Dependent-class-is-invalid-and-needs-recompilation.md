---
title: "Dependent class is invalid and needs recompilation (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error AccountService Dependent class is invalid and needs recompilation: Class AccountHelper : Invalid type: Foo\""
---
<!-- markdownlint-disable MD013 -->
# Dependent class is invalid and needs recompilation

## Detection

- RegExp: `Error (.*) Dependent class is invalid and needs recompilation`
- Replaces: [Invalid type](../sf-deployment-assistant/Invalid-type.md), [Variable does not exist](../sf-deployment-assistant/Variable-does-not-exist.md), [Invalid field for upsert](../sf-deployment-assistant/Invalid-field-for-upsert.md)

## Examples

- `Error AccountService Dependent class is invalid and needs recompilation: Class AccountHelper : Invalid type: Foo`

## Resolution

```shell
Solve the other errors and this one will disappear !

```
