---
title: "Highlights panel fields not in the layout (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Account-Account Layout Fields in highlights panel must be a subset of fields in detail section\""
---
<!-- markdownlint-disable MD013 -->
# Highlights panel fields not in the layout

## Detection

- RegExp: `Error (.*) Fields in highlights panel must be a subset of fields in detail section`

## Examples

- `Error Account-Account Layout Fields in highlights panel must be a subset of fields in detail section`

## Resolution

```shell
Layout {1} shows fields in its highlights panel that are not in its sections.
- Add those fields to a section of {1}
- Or remove them from the highlights panel of {1}
```
