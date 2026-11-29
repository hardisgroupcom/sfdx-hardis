---
title: "Can not find folder (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Sales/Pipeline_Report Cannot find folder:Sales\""
---
<!-- markdownlint-disable MD013 -->
# Can not find folder

## Detection

- RegExp: `Error (.*) Cannot find folder:(.*)`

## Examples

- `Error Sales/Pipeline_Report Cannot find folder:Sales`

## Resolution

```shell
Folder {2} is missing.
- If folder {2} is in your sources, check that it is in manifest/package.xml: saving your User Story adds it
- If folder {2} is not in your sources, run sf hardis:project:clean:retrievefolders to retrieve the folders of reports, dashboards, documents and email templates
- If both did not work, create folder {2} manually in the target org
```
