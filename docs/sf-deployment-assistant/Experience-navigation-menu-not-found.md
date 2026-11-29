---
title: "Experience navigation menu not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners1 The navigation menu `Default_Navigation` doesn't exist..\""
---
<!-- markdownlint-disable MD013 -->
# Experience navigation menu not found

## Detection

- RegExp: `` Error (.*) The navigation menu `?([^`]+?)`? doesn't exist ``

## Examples

- `` Error Partners1 The navigation menu `Default_Navigation` doesn't exist.. ``

## Resolution

```shell
Site {1} uses navigation menu {2}, whose name is not the same in the target org (the developer names of menus get a suffix in each org).
- Query NavigationLinkSet in the target org to find the developer name of the menu
- Update the navigation menu name in the files of site {1}, or deploy the NavigationMenu {2} with the site
```
