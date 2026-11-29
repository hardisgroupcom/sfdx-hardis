---
title: "Experience component name not valid (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners1 Component names can only contain alphanumeric characters, hyphens, colons, and underscores. Correct label in views/home.json and try again.\""
---
<!-- markdownlint-disable MD013 -->
# Experience component name not valid

## Detection

- RegExp: `Error (.*) Component names can only contain alphanumeric characters, hyphens, colons, and underscores. Correct label in (\S+) and try again`

## Examples

- `Error Partners1 Component names can only contain alphanumeric characters, hyphens, colons, and underscores. Correct label in views/home.json and try again.`

## Resolution

```shell
A component label in {2} of site {1} holds characters a component name does not accept.
- Fix the label in {2}: letters, digits, hyphens, colons and underscores only
```
