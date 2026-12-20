---
title: "hardis:package:install - Install packages in an org"
description: "Install a package in an org using its id (starting with 04t)"
---
<!-- This file has been generated with command 'sf hardis:doc:plugin:generate'. Please do not update it manually or it may be overwritten -->
# hardis:package:install

## Description

Install a package in an org using its id (starting with **04t**)

Assisted menu to propose to update `installedPackages` property in `.sfdx-hardis.yml`

By default, Hardis waits for installation and checks the installed version. If a request is still pending after a timeout, check it with **sf package install report** before retrying.

### Asynchronous installation

Use **--async --package 04t... --approve** for one version. Approval includes enabling external sites
requested by the package. Run **--resume** on the same project and org to check once. Add
**--job-id 0Hf...** to confirm the saved installation request ID. If Hardis did not save the ID, compare the request in Salesforce with your local records manually. Do not supply an ID, remove the lock or resubmit.
Resume each installation to completion before submitting the next package in a bundle.

### Agent Mode

Use `--agent` to disable all interactive prompts. Required flags in agent mode:

- `--package`: Package Version Id to install (starting with 04t). Required unless resuming.
- `--installationkey`: Optional installation key for the package.

All interactive package selection prompts are skipped. The `managePackageConfig` step is also skipped.


## Screenshots

![Pick a package from the list, or Other to give a package version id](../../assets/images/commands/package/install-1.webp)

_Pick a package from the list, or Other to give a package version id_

![Package version 04t0b000000HeLiOSAA of Helios Core is installed in the org](../../assets/images/commands/package/install.webp)

_Package version 04t0b000000HeLiOSAA of Helios Core is installed in the org_

## Parameters

| Name                   |  Type   | Description                                                                                                  | Default | Required | Options |
|:-----------------------|:-------:|:-------------------------------------------------------------------------------------------------------------|:-------:|:--------:|:-------:|
| agent                  | boolean | Run in non-interactive mode for agents and automation                                                        |         |          |         |
| approve                | boolean | Approve installation and any requested external sites without prompting                                      |         |          |         |
| async                  | boolean | Submit one installation without waiting for completion                                                       |         |          |         |
| debug<br/>-d           | boolean | Activate debug mode (more logs)                                                                              |         |          |         |
| flags-dir              | option  | Import flag values from a directory.                                                                         |         |          |         |
| installationkey<br/>-k | option  | installation key for key-protected package (default: null)                                                   |         |          |         |
| job-id                 | option  | Confirm the saved package installation request ID (0Hf...)                                                   |         |          |         |
| json                   | boolean | Format output as json.                                                                                       |         |          |         |
| package<br/>-p         | option  | Package Version Id to install (04t...)                                                                       |         |          |         |
| resume                 | boolean | Check the pending installation once and verify the installed version on success                              |         |          |         |
| skipauth               | boolean | Skip authentication check when a default username is required                                                |         |          |         |
| target-org<br/>-o      | option  | Username or alias of the target org. Not required if the `target-org` configuration variable is already set. |         |   true   |         |
| websocket              | option  | Websocket host:port for VsCode SFDX Hardis UI integration                                                    |         |          |         |

## Examples

```shell
$ sf hardis:package:install
```

```shell
$ sf hardis:package:install --agent --package 04t...
```

```shell
$ sf hardis:package:install --async --package 04t... --approve
```

```shell
$ sf hardis:package:install --resume --job-id 0Hf...
```


