---
title: "Invalid session id (Deployment assistant)"
description: "How to solve Salesforce deployment error \"INVALID_SESSION_ID: Session expired or invalid\""
---
<!-- markdownlint-disable MD013 -->
# Invalid session id

## Detection

- String: `INVALID_SESSION_ID`
- Applies to: component errors, deployment errors

## Examples

- `INVALID_SESSION_ID: Session expired or invalid`

## Resolution

```shell
The session to the target org expired or was revoked.
- Locally, authenticate again with "Select another org" from the Status panel (or sf hardis:org:select)
- In CI/CD, check the authentication variables of the branch (SFDX_CLIENT_ID_<branch>, SFDX_CLIENT_KEY_<branch>), and that the deployment user is still active
```
