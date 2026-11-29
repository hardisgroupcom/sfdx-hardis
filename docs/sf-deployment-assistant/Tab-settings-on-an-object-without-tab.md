---
title: "Tab settings on an object without tab (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Admin You can't edit tab settings for Invoice__c, as it's not a valid tab.\""
---
<!-- markdownlint-disable MD013 -->
# Tab settings on an object without tab

## Detection

- RegExp: `Error (.*) You can't edit tab settings for (.*), as it's not a valid tab`

## Examples

- `Error Admin You can't edit tab settings for Invoice__c, as it's not a valid tab.`

## Resolution

```shell
{1} sets the visibility of the tab of {2}, but {2} has no tab in the target org.
- Add the CustomTab of {2} to your sources and package.xml
- Or remove the <tabVisibilities> block of {2} from {1}
```
