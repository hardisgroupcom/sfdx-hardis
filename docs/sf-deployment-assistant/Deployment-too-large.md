---
title: "Deployment too large (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Maximum size of request reached. Maximum size of request is 52428800 bytes.\""
---
<!-- markdownlint-disable MD013 -->
# Deployment too large

## Detection

- String: `Maximum size of request reached`
- String: `52428800 bytes`
- Applies to: deployment errors

## Examples

- `Maximum size of request reached. Maximum size of request is 52428800 bytes.`

## Resolution

```shell
The deployment is larger than what the Metadata API accepts (about 39 MB zipped).
- Check that no unwanted files are deployed (.forceignore, large static resources, documents)
- Split the deployment in smaller ones
```
