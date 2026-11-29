---
title: "Invalid scope:Mine, not allowed (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.My_Accounts Invalid scope:Mine, not allowed\""
---
<!-- markdownlint-disable MD013 -->
# Invalid scope:Mine, not allowed

## Detection

- String: `Invalid scope:Mine, not allowed`

## Examples

- `Error Account.My_Accounts Invalid scope:Mine, not allowed`

## Resolution

```shell
Replace Mine by Everything in the list view SFDX source XML.
Have a look at this command to manage that automatically 😊
https://sfdx-hardis.cloudity.com/hardis/org/fix/listviewmine/ 

```
