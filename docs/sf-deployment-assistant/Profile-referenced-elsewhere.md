---
title: "Profile referenced elsewhere (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Old_Sales_Profile This profile is referenced elsewhere in Salesforce. Remove the usage and try again.\""
---
<!-- markdownlint-disable MD013 -->
# Profile referenced elsewhere

## Detection

- RegExp: `Error (.*) This profile is referenced elsewhere in Salesforce`

## Examples

- `Error Old_Sales_Profile This profile is referenced elsewhere in Salesforce. Remove the usage and try again.`

## Resolution

```shell
Profile {1} can not be deleted while something uses it in the target org (users, a Login Flow, a Connected App...).
- Assign its users to another profile, and remove the other usages in the target org
- Then deploy the deletion again
```
