---
title: "Experience site web address must be alphanumeric (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners The Default Web Address must be alphanumeric.\""
---
<!-- markdownlint-disable MD013 -->
# Experience site web address must be alphanumeric

## Detection

- String: `The Default Web Address must be alphanumeric`

## Examples

- `Error Partners The Default Web Address must be alphanumeric.`

## Resolution

```shell
The URL of the Experience Cloud site holds other characters than letters and digits.
- Remove the other characters from <urlPathPrefix> in the CustomSite and Network files of the site
```
