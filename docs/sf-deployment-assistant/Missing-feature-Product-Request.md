---
title: "Missing feature Product Request (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin In field: field - no CustomObject named ProductRequest found\""
---
<!-- markdownlint-disable MD013 -->
# Missing feature Product Request

## Detection

- String: `ProductRequest`
- Replaces: [Custom object not found](../sf-deployment-assistant/Custom-object-not-found.md)

## Examples

- `Error Admin In field: field - no CustomObject named ProductRequest found`

## Resolution

```shell
ProductRequest object is not available in the target org.
Maybe you would like to clean its references within Profiles / PS using the following command ?
sf hardis:project:clean:references , then select "ProductRequest references"
```
