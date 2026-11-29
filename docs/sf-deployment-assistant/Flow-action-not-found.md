---
title: "Flow action not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Flow Send_Invoice (Action) - We can't find an action with the name and action type that you specified.\""
---
<!-- markdownlint-disable MD013 -->
# Flow action not found

## Detection

- RegExp: `Error (\S+) (.*)We can't find an action with the name and action type that you specified`

## Examples

- `Error Invoice_Flow Send_Invoice (Action) - We can't find an action with the name and action type that you specified.`

## Resolution

```shell
Flow {1} calls an action (invocable Apex, prompt template, quick action...) that is not in the target org.
- Add the called item to your sources and package.xml, so it is deployed with the flow
- Check that its name and type in the flow match the item
```
