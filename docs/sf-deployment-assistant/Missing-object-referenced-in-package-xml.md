---
title: "Missing object referenced in package.xml (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice__c An object Invoice__c of type CustomObject was named in package.xml, but was not found in zipped directory\""
---
<!-- markdownlint-disable MD013 -->
# Missing object referenced in package.xml

## Detection

- RegExp: `An object (.*) of type (.*) was named in package.xml, but was not found in zipped directory`

## Examples

- `Error Invoice__c An object Invoice__c of type CustomObject was named in package.xml, but was not found in zipped directory`

## Resolution

```shell
You can either:
- Update the package.xml to remove the reference to the missing {2} {1}
- Add the missing {2} {1} in your project source files
```
