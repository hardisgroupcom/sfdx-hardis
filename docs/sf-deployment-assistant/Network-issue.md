---
title: "Network issue (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error (1): read ECONNRESET\""
---
<!-- markdownlint-disable MD013 -->
# Network issue

## Detection

- String: `ECONNABORTED`
- String: `ECONNRESET`

## Examples

- `Error (1): read ECONNRESET`

## Resolution

```shell
The network connection to Salesforce was lost: there is nothing to fix in the metadata.
- Run the job again
- If it goes on, check the status of the Salesforce instance on https://status.salesforce.com
```
