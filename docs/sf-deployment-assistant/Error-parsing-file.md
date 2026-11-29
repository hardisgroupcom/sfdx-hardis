---
title: "Error parsing file (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account.Status__c Error parsing file: Element {http://soap.sforce.com/2006/04/metadata}valueSet invalid at this location\""
---
<!-- markdownlint-disable MD013 -->
# Error parsing file

## Detection

- RegExp: `Error (.*) Error parsing file: (.*)`

## Examples

- `Error Account.Status__c Error parsing file: Element {http://soap.sforce.com/2006/04/metadata}valueSet invalid at this location`

## Resolution

```shell
There has been an error parsing the XML file of {1}: {2}
- Open file {1} and look where the error can be ! (merge issue, typo, XML tag not closed...)
```
