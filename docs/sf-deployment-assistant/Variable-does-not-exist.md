---
title: "Variable does not exist (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error AccountService Variable does not exist: accountList (12:8)\""
---
<!-- markdownlint-disable MD013 -->
# Variable does not exist

## Detection

- RegExp: `Error (.*) Variable does not exist: (.*) \((.*)\)`

## Examples

- `Error AccountService Variable does not exist: accountList (12:8)`

## Resolution

```shell
Apex error in {1} with unknown variable {2} at position {3}. If {2} is a class name, try to fix it, or maybe it is missing in the files or in package.xml !
```
