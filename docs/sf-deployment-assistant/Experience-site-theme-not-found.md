---
title: "Experience site theme not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners1 The currentThemeId property in config/partners.json is null or points to a non-theme component.\""
---
<!-- markdownlint-disable MD013 -->
# Experience site theme not found

## Detection

- RegExp: `Error (.*) The currentThemeId property in (\S+) is null or points to a non-theme component`

## Examples

- `Error Partners1 The currentThemeId property in config/partners.json is null or points to a non-theme component.`

## Resolution

```shell
File {2} of site {1} refers to a theme that is not in the deployment.
- Set currentThemeId in {2} to the id of a theme of the site, from the themes folder of the bundle
- Or retrieve the whole site again with the Metadata Retriever of VS Code, and commit it
```
