---
title: "Experience translation of a missing component (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners1 The component 6c4e5a1b can't be included in the translation variant because it doesn't exist in the primary content.\""
---
<!-- markdownlint-disable MD013 -->
# Experience translation of a missing component

## Detection

- RegExp: `Error (.*) The component (\S+) can't be included in the translation variant because it doesn't exist in the primary content`

## Examples

- `Error Partners1 The component 6c4e5a1b can't be included in the translation variant because it doesn't exist in the primary content.`

## Resolution

```shell
A translation of site {1} holds component {2}, which the page itself does not have anymore.
- Remove the entry of {2} from the translation file of the page, then deploy again
```
