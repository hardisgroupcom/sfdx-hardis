---
title: "Missing e-mail template (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Case_Alert In field: template - no EmailTemplate named Support/Case_Created found\""
---
<!-- markdownlint-disable MD013 -->
# Missing e-mail template

## Detection

- RegExp: `In field: template - no EmailTemplate named (.*) found`

## Examples

- `Error Case_Alert In field: template - no EmailTemplate named Support/Case_Created found`

## Resolution

```shell
An email template should be present in the sources. To retrieve it, you can run:
sf project retrieve start -m EmailTemplate:{1} -o YOUR_ORG_USERNAME
```
