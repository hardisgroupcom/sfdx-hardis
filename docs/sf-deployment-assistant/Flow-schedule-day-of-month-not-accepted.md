---
title: "Flow schedule day of month not accepted (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Invoice_Reminder Error parsing file: Element {http://soap.sforce.com/2006/04/metadata}dayOfMonthToRun invalid at this location in type FlowSchedule\""
---
<!-- markdownlint-disable MD013 -->
# Flow schedule day of month not accepted

## Detection

- String: `dayOfMonthToRun invalid at this location in type FlowSchedule`
- Replaces: [Error parsing file](../sf-deployment-assistant/Error-parsing-file.md)

## Examples

- `Error Invoice_Reminder Error parsing file: Element {http://soap.sforce.com/2006/04/metadata}dayOfMonthToRun invalid at this location in type FlowSchedule`

## Resolution

```shell
The schedule of the flow has <dayOfMonthToRun>, which only a monthly schedule accepts, or which the API version of the target org does not know yet.
- Remove <dayOfMonthToRun> from the <schedule> of the flow, or set its <frequency> to a monthly schedule
- If the source org runs a newer Salesforce release than the target org, wait for the target org upgrade
```
