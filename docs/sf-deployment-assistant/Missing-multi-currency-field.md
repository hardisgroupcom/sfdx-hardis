---
title: "Missing multi-currency field (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: field - no CustomField named Account.CurrencyIsoCode found\""
---
<!-- markdownlint-disable MD013 -->
# Missing multi-currency field

## Detection

- RegExp: `A reference to a custom field (.*)CurrencyIsoCode`
- RegExp: `no CustomField named (.*)\.CurrencyIsoCode found`
- Replaces: [Custom field not found](../sf-deployment-assistant/Custom-field-not-found.md)

## Examples

- `Error Admin In field: field - no CustomField named Account.CurrencyIsoCode found`

## Resolution

```shell
You probably need to activate MultiCurrency (from Setup -> Company information)
```
