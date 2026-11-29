---
title: "Sharing recalculation lock (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account The sharing calculation you requested can't be processed now because it interferes with another operation already in progress\""
---
<!-- markdownlint-disable MD013 -->
# Sharing recalculation lock

## Detection

- String: `because it interferes with another operation already in progress`
- String: `Le calcul de partage demandé ne peut être traité maintenant car il interfère avec une autre opération en cours`
- String: `The sharing calculation you requested can't be processed right now`

## Examples

- `Error Account The sharing calculation you requested can't be processed now because it interferes with another operation already in progress`

## Resolution

```shell
Another sharing recalculation is running in the target org.
- Wait for it to finish, then run the job again
- If you changed a field from MasterDetail to Lookup, you must do it manually in the target org before being able to deploy
```
