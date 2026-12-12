---
title: Configure a Salesforce CI/CD Cleaning using sfdx-hardis
description: With sfdx-hardis, learn how to configure the automated cleaning of sfdx sources before creating a Merge Request
---
<!-- markdownlint-disable MD013 -->

## Automated cleaning

- [Why clean the sources](#why-clean-the-sources)
- [Dashboards](#dashboards)
- [Destructive Changes](#destructive-changes)
- [List Views Mine](#list-views-mine)
- [Minimize Profiles](#minimize-profiles)
- [Replacement rules](#replacement-rules)
- [System.debug](#systemdebug)
- [Named metadata](#named-metadata)
  - [Case Entitlement](#case-entitlement)
  - [DataDotCom](#datadotcom)
  - [Local Field](#local-field)
  - [Product Request](#product-request)

___

### Why clean the sources

Salesforce CI/CD pipelines do not work natively: many manual XML updates are needed for the deployments to pass.

sfdx-hardis provides a set of commands to automate those boring XML updates that can be called every time a user [prepares a Pull Request](salesforce-devops-publish-user-story.md#prepare-merge-request) (Merge Request on GitLab) using command [sf hardis:work:save](https://sfdx-hardis.cloudity.com/hardis/work/save/)

Here is the list of available automated cleanings, that can also be called manually using the command ![Clean SFDX project sources button](assets/images/btn-clean-sources.jpg)

Example of cleaning config in a .sfdx-hardis.yml config file:

```yaml
autoCleanTypes:
  - destructivechanges
  - datadotcom
  - minimizeProfiles
  - listViewsMine
```
___

### Agentforce agents deployment actions

Property: **autoAddAgentsDeploymentActions**

For each [Agentforce agent](salesforce-ci-cd-agentforce-agents.md) whose authoring bundle changed in the User Story, writes in the deployment actions of the Pull Request an `agent-publish` action, which publishes the agent in each org and activates the new version, and, for an agent that runs as a user, an `agent-running-user` action. See [hardis:project:clean:agents-deployment-actions](hardis/project/clean/agents-deployment-actions.md).

___

### Dashboards

Property: **dashboards**

Removes hardcoded user ids from Dashboards

___

### Destructive Changes

Property: **destructivechanges**

Any file corresponding to an element existing in **manifest/destructiveChanges.xml** is deleted.

___

### List Views Mine

Property: **listViewsMine**

List views with scope **Mine** can not be deployed.

As a workaround, scope is set back to **Everything** in XML, but the list view reference is kept in a property **listViewsToSetToMine** in .sfdx-hardis.yml, and after deployment, manual clicks are simulated to **set back their scope to Mine**.

___

### Minimize Profiles

Property: **minimizeProfiles**

It is a bad practice to define on Profiles elements that can be defined on Permission Sets.

Salesforce [announced in 2023](https://admin.salesforce.com/blog/2023/permissions-updates-learn-moar-spring-23) that permissions on Profiles would eventually be retired in favor of Permission Sets (the date has been postponed since, but the direction remains).

Do not wait for that: use the minimizeProfiles cleaning to automatically remove from Profiles any permission that exists on a Permission Set.

The following XML tags are removed automatically:

- classAccesses
- customMetadataTypeAccesses
- externalDataSourceAccesses
- fieldPermissions
- objectPermissions
- pageAccesses
- userPermissions _(except on Admin Profile)_

You can override this list by defining a property **minimizeProfilesNodesToRemove** in your .sfdx-hardis.yml config file.

___

### Replacement rules

Property: **replacementRules**

Writes in the sources the [replacement rules](salesforce-devops-config-replacement-rules.md#apply-the-fixes-for-every-org) whose result is the same for every org: elements Salesforce dropped from the Metadata API, user permissions that no longer exist, rules of `config/.sfdx-hardis.yml` with a single value. Rules that depend on the target org stay with the deployments. See [hardis:project:replacement:apply](hardis/project/replacement/apply.md).

___

### System.debug

Property: **systemDebug**

System.debug statements are useless, as explained in [this article](https://medium.com/@michael.bobard/get-rid-of-your-system-debug-with-2-clicks-to-improve-your-performance-80febae76755)

Automatically comments out all System.debug statements in the code to improve performance.

___

### Named metadata

Cleaning can remove files related to named elements.

#### Case Entitlement

Property: **caseentitlement**

Removes [all Case Entitlement related fields](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/clean/caseentitlement.json), like Case.EntitlementId and Case.MilestoneStatus

#### DataDotCom

Property: **datadotcom**

Removes [all Case Data.com related fields](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/clean/datadotcom.json), like Account.DandbCompanyId and Account.Jigsaw

#### Local Field

Property: **localfields**

Removes [all Local fields](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/clean/localfields.json), like Account.NameLocal and Lead.CompanyLocal

#### Product Request

Property: **productrequest**

Removes [all Product Request fields](https://github.com/hardisgroupcom/sfdx-hardis/blob/main/defaults/clean/productrequest.json), like ProductRequest.ShipToAddress and ProductRequest.ShipmentType

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course does this, click by click, on an org of your own, in these labs:

- [Lab 1.5 - Retrieve, commit and publish your Salesforce changes](https://sfdx-hardis-training.cloudity.com/en/level-1-contributor-basics/1-5-retrieve-commit-and-publish-your-changes/)
- [Lab 3.4 - Three Pull Requests in one release: review the merge order](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-4-merge-colliding-pull-requests/)

<!-- training-links:end -->
