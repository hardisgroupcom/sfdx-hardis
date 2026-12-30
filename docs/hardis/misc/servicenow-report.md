---
title: "hardis:misc:servicenow-report - ServiceNow Report"
description: "This command retrieves user stories from Salesforce and enriches them with data from ServiceNow."
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:misc:servicenow-report

## Description

This command retrieves user stories from Salesforce and enriches them with data from ServiceNow.

Define the following environment variables (in CICD variables or locally in a **.env** file):

- SERVICENOW_URL: The base URL of the ServiceNow API (ex: https://your-instance.service-now.com/). It can also be set once for the project with `serviceNowUrl` in `config/.sfdx-hardis.yml`, which SERVICENOW_URL overrides.
- SERVICENOW_USERNAME: The username for ServiceNow API authentication.
- SERVICENOW_PASSWORD: The password for ServiceNow API authentication.

You also need to define JSON configuration file(e) in folder **config/user-stories/**

When a user story carries several tickets in the field named by `ticketField`, separate them with a comma, a semicolon or a space. The command splits on all three, and on a mix of them, so each ticket becomes its own report row and is looked up in ServiceNow on its own.

Example:

```json
{
    "userStoriesConfig": {
        "fields": [
            "Id",
            "Name",
            "Ticket_Number__c",
            "copado__User_Story_Title__c",
            "CreatedBy.Name",
            "copado__Release__r.Name",
            "copado__Environment__r.Name"
        ],
        "table": "copado__User_Story__c",
        "where": "copado__Environment__r.Name ='UAT'",
        "whereChoices": {
          "UAT all": "copado__Environment__r.Name ='UAT'",
          "UAT postponed": "copado__Environment__r.Name ='UAT' AND copado__Release__r.Name = 'postponed'",
          "UAT in progress": "copado__Environment__r.Name ='UAT' AND copado__Release__r.Name != 'postponed' AND copado__Release__r.Name != 'cancelled'"
        },
        "orderBy": "Ticket_Number__c ASC",
        "ticketField": "Ticket_Number__c",
        "reportFields": [
            { "key": "US Name", "path": "Name" },
            { "key": "US SN Identifier", "path": "Ticket_Number__c" },
            { "key": "US Title", "path": "copado__User_Story_Title__c" },
            { "key": "US Created By", "path": "CreatedBy.Name" },
            { "key": "US Environment", "path": "copado__Environment__r.Name" },
            { "key": "US Release", "path": "copado__Release__r.Name" },
            { "key": "SN Identifier", "path": "serviceNowInfo.number", "default": "NOT FOUND" },
            { "key": "SN Title", "path": "serviceNowInfo.short_description", "default": "NOT FOUND" },
            { "key": "SN Status", "path": "serviceNowInfo.state", "default": "NOT FOUND" },
            { "key": "SN Created By", "path": "serviceNowInfo.sys_created_by", "default": "NOT FOUND" },
            { "key": "SN URL", "special": "serviceNowTicketUrl" }
        ]
    },
    "serviceNowConfig": {
        "tables": [
            { "tableName": "dmn_demand" },
            { "tableName": "incident" }
        ]
    }
}
```

### Agent Mode

Supports non-interactive execution with `--agent`:

```sh
sf hardis:misc:servicenow-report --config config/user-stories/my-config.json --where-choice "UAT all" --agent
```

In agent mode:
- The `--config` flag is recommended. If not provided and multiple config files exist, the first one found is used automatically.
- The `--where-choice` flag is recommended. If not provided and multiple WHERE choices exist, the first one is used automatically.
- All interactive prompts are skipped.
  

## Screenshots

![Choose which deployments to check against ServiceNow](../../assets/images/commands/misc/servicenow-report-1.webp)

_Choose which deployments to check against ServiceNow_

![The user stories of UAT are cross-checked with their ServiceNow change requests, all valid, with a report of the matches](../../assets/images/commands/misc/servicenow-report.webp)

_The user stories of UAT are cross-checked with their ServiceNow change requests, all valid, with a report of the matches_

- **(1)** The report of the run: the button opens it in Excel, the arrow lists its other files

## Reports

The command writes these reports in the `hardis-report` folder of the project: a CSV file, and its Excel copy (XLSX) in the `xls` sub-folder.

### ServiceNow cross-report

One row per Salesforce user story enriched with its ServiceNow ticket, with an "Is Valid" column and the invalid fields; a second file ending with -invalid lists only the invalid rows.

Files: `service-now-report-*.csv`, `xls/service-now-report-*.xlsx`

![ServiceNow cross-report report in Excel](../../assets/images/commands/misc/servicenow-report-report-service-now-report.webp)

## Parameters

| Name                |  Type   | Description                                                                                                 | Default | Required | Options |
|:--------------------|:-------:|:------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent               | boolean | Run in non-interactive mode for agents and automation                                                       |         |          |         |
| config<br/>-c       | option  | Path to JSON config file containing user stories and ServiceNow configuration                               |         |          |         |
| debug<br/>-d        | boolean | Activate debug mode (more logs)                                                                             |         |          |         |
| flags-dir           | option  | Import flag values from a directory.                                                                        |         |          |         |
| json                | boolean | Format output as json.                                                                                      |         |          |         |
| outputfile<br/>-f   | option  | Force the path and name of output report file. Must end with .csv                                           |         |          |         |
| skipauth            | boolean | Skip authentication check when a default username is required                                               |         |          |         |
| target-org<br/>-o   | option  | Username or alias of the target org.                                                                        |         |          |         |
| websocket           | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                   |         |          |         |
| where-choice<br/>-w | option  | Where selection for user stories. If not provided, you will be prompted to select one from the config file. |         |          |         |

## Examples

```shell
$ sf hardis:misc:servicenow-report
```

```shell
$ sf hardis:misc:servicenow-report --config config/user-stories/my-config.json --where-choice "UAT all"
```

```shell
$ sf hardis:misc:servicenow-report --agent
```


