---
title: "Invalid cross reference id (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales_Console invalid cross reference id\""
---
<!-- markdownlint-disable MD013 -->
# Invalid cross reference id

## Detection

- RegExp: `Error (.*) invalid cross reference id`

## Examples

- `Error Sales_Console invalid cross reference id`

## Resolution

```shell
{1} refers to an item that is missing in the target org (a profile, a record type, a page...).
- Check the references of {1}, and add the missing items to the deployment
- For a CustomApplication, deploy the profiles named in its <profileActionOverrides> with it, or remove those blocks
```
