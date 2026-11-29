---
title: "Experience component attribute not valid (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners1 We couldn't validate componentAttributes in views/home.json for component 6c4e5a1b. Error: attribute [navigationMenuEditorRefresh]: invalid value\""
---
<!-- markdownlint-disable MD013 -->
# Experience component attribute not valid

## Detection

- RegExp: `Error (.*) We couldn't validate (\S+) in (\S+\.json) for component (\S+)`

## Examples

- `Error Partners1 We couldn't validate componentAttributes in views/home.json for component 6c4e5a1b. Error: attribute [navigationMenuEditorRefresh]: invalid value`

## Resolution

```shell
Property {2} of component {4} in {3} is not accepted by the target org, often because it points to an item of the source org (navigation menu, record, page).
- Remove or fix the line of {2} in {3}, deploy, then set the value again in Experience Builder of the target org
- Check that the items the component uses are deployed with the site
```
