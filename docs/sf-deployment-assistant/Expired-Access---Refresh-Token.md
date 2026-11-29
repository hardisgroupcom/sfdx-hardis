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
The authentication to the org expired.
- Locally, run "Select another org" from the Status panel of VS Code (or sf hardis:org:select) to authenticate again
- In CI/CD, configure the authentication of the branch again with sf hardis:project:configure:auth
```
