---
title: "Flow screen property not supported (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Flow Customer_Name (Screen Component) inputsOnNextNavToAssocScrn isn't supported for field Type \"InputField\"\""
---
<!-- markdownlint-disable MD013 -->
# Flow screen property not supported

## Detection

- RegExp: `Error (\S+) (.*) (\w+) isn't supported for field Type "(\w+)"`

## Examples

- `Error Invoice_Flow Customer_Name (Screen Component) inputsOnNextNavToAssocScrn isn't supported for field Type "InputField"`

## Resolution

```shell
In flow {1}, a screen component of type {4} has property {3}, which this type does not accept.
- Remove {3} from that screen field in the flow file
```
