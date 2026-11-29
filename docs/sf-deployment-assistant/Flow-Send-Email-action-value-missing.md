---
title: "Flow Send Email action value missing (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Flow Flow Action Error: The value in Send_Invoice_Email is either missing or contains multiple fields\""
---
<!-- markdownlint-disable MD013 -->
# Flow Send Email action value missing

## Detection

- RegExp: `Error (.*?) (?:Flow Action Error: )?The value in (\S+) is either missing or contains multiple fields`

## Examples

- `Error Invoice_Flow Flow Action Error: The value in Send_Invoice_Email is either missing or contains multiple fields`

## Resolution

```shell
In flow {1}, an input of the Send Email action {2} needs exactly one value.
- Fix the inputs of {2} in the flow so each one gets a single value
```
