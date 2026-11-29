---
title: "Layout section not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout Couldn't locate layout section: Details in layout Account-Account Layout\""
---
<!-- markdownlint-disable MD013 -->
# Layout section not found

## Detection

- RegExp: `Error (.*) Couldn't locate layout section: (.*) in layout (.*)`

## Examples

- `Error Account-Account Layout Couldn't locate layout section: Details in layout Account-Account Layout`

## Resolution

```shell
{1} refers to section {2} of layout {3}, which the target org does not have. With a managed package, the layout name may miss its namespace prefix.
- Check the name of {3}, namespace prefix included, in your sources and in the target org
- Or remove the reference to section {2} from {1}
```
