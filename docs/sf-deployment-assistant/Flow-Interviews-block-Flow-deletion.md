---
title: "Flow Interviews block Flow deletion (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error My_Flow This flow version is referenced elsewhere in salesforce.com. : Flow Interview - 0FoAa000000AbCdEFG\""
---
<!-- markdownlint-disable MD013 -->
# Flow Interviews block Flow deletion

## Detection

- String: `Flow Interview - `
- Replaces: [Can not delete custom field](../sf-deployment-assistant/Can-not-delete-custom-field.md)

## Examples

- `Error My_Flow This flow version is referenced elsewhere in salesforce.com. : Flow Interview - 0FoAa000000AbCdEFG`

## Resolution

```shell
A Flow version can not be deleted because Flow Interviews are still running on it.
- To let sfdx-hardis delete these Flow Interviews before deleting the Flow, set FLOW_DELETE_INTERVIEWS=true (or add FLOW_DELETE_INTERVIEWS on its own line in your Pull Request description, or set flowDeleteInterviews: true in .sfdx-hardis.yml)
- Caution: deleting Flow Interviews is irreversible and destroys in-flight process state
```
