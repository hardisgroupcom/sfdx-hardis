---
title: "Lightning page action not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account_Record_Page Component [force:highlightsPanel] attribute [actionNames]: We couldn't validate Custom Action Account.Send_Invoice\""
---
<!-- markdownlint-disable MD013 -->
# Lightning page action not found

## Detection

- RegExp: `Error (.*) Component \[force:highlightsPanel\] attribute \[actionNames\]: We couldn't validate Custom Action (\S+)`

## Examples

- `Error Account_Record_Page Component [force:highlightsPanel] attribute [actionNames]: We couldn't validate Custom Action Account.Send_Invoice`

## Resolution

```shell
Lightning page {1} shows action {2} in its highlights panel, but {2} is not in the target org.
- Add the QuickAction {2} to your sources and package.xml
- Or remove {2} from the actionNames of the highlights panel in {1}
```
