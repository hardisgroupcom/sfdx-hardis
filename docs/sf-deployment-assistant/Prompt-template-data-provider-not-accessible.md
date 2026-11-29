---
title: "Prompt template data provider not accessible (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Summary Failure to create template: 0hfAa000000AbCd, Caused by: [We couldn't validate the prompt template because something went wrong. Error while executing the following data provider. Data provider id is not accessible]\""
---
<!-- markdownlint-disable MD013 -->
# Prompt template data provider not accessible

## Detection

- String: `Data provider id is not accessible`

## Examples

- `Error Invoice_Summary Failure to create template: 0hfAa000000AbCd, Caused by: [We couldn't validate the prompt template because something went wrong. Error while executing the following data provider. Data provider id is not accessible]`

## Resolution

```shell
The prompt template uses a data provider (Flow, Apex, related list...) that the target org does not have, or that the deployment user can not run.
- Deploy the Flow or Apex class of the data provider before the prompt template
- Give the deployment user access to it
```
