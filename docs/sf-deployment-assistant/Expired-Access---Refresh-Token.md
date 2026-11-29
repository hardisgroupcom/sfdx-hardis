---
title: "Expired Access / Refresh Token (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error authenticating with the refresh token due to: expired access/refresh token\""
---
<!-- markdownlint-disable MD013 -->
# Expired Access / Refresh Token

## Detection

- String: `expired access/refresh token`
- Applies to: component errors, deployment errors

## Examples

- `Error authenticating with the refresh token due to: expired access/refresh token`

## Resolution

```shell
Run command "Select another org" from Status panel (or sf hardis:org:select) to authenticate again to your org
```
