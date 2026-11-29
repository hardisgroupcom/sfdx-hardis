---
title: "Tableau CRM / Wave digest error (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_Dataflow Fix the sfdcDigest node errors and then upload the file again\""
---
<!-- markdownlint-disable MD013 -->
# Tableau CRM / Wave digest error

## Detection

- String: `Fix the sfdcDigest node errors and then upload the file again`

## Examples

- `Error Sales_Dataflow Fix the sfdcDigest node errors and then upload the file again`

## Resolution

```shell
The Analytics Cloud Integration User can not read some fields the dataflow extracts.
- Give READ access to those fields in the profile Analytics Cloud Integration User, in git (its .profile-meta.xml), so every org gets it with the deployment
- Or add the access manually in the profile of the target org
```
