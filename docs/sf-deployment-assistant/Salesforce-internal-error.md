---
title: "Salesforce internal error (Deployment assistant)"
description: "How to solve Salesforce deployment error \"UNKNOWN_EXCEPTION: An unexpected error occurred. Please include this ErrorId if you contact support: 1234567890-12345 (-1234567890)\""
---
<!-- markdownlint-disable MD013 -->
# Salesforce internal error

## Detection

- String: `An unexpected error occurred. Please include this ErrorId`
- Applies to: component errors, deployment errors

## Examples

- `UNKNOWN_EXCEPTION: An unexpected error occurred. Please include this ErrorId if you contact support: 1234567890-12345 (-1234567890)`

## Resolution

```shell
Salesforce failed internally: the message does not say what is wrong.
- Run the job again, it is sometimes temporary
- Deploy the failing items alone, or split the deployment by metadata type, to find which item causes it
- If it goes on, open a Salesforce support case with the ErrorId
```
