---
title: Setup a Salesforce CI/CD Project
description: How to set up a sfdx-hardis CI/CD pipeline on a new or existing Salesforce project, step by step
---
<!-- markdownlint-disable MD013 -->

## Setup Guide

This guide takes you from an empty Git repository to a working CI/CD pipeline, with a first Pull Request validated and deployed. Count one to three days for a first setup, depending on your Git platform and the state of your production org.

<!-- training-callout:start -->

!!! tip "Learn by doing"
    Level 3 - Release Manager of the free [Salesforce DevOps with sfdx-hardis](salesforce-devops-training.md) course walks through this guide on a free org of your own: 11 labs, about 6 h 55. [Start Level 3](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/)

<!-- training-callout:end -->

![CI/CD branch and org schema](assets/images/ci-cd-schema-main.jpg){ align=center }

---

### Prerequisites

- Basic knowledge of Git and Salesforce DX. If you are new to them, these resources are a good start: [Learn Git Branching](https://learngitbranching.js.org/) and the [Salesforce DX Trailmix](https://trailhead.salesforce.com/users/manueljohnson/trailmixes/sfdx).
- [The tools installed on your computer](salesforce-devops-use-install.md): VS Code, the SFDX Hardis extension and its dependencies.
- An account on a Git platform (GitHub, GitLab, Azure DevOps, Bitbucket or Gitea) with CI runner minutes, or a Jenkins server.
- Administrator access to the Salesforce production org.

---

### Setup steps

1. [**Create the Git repository**](salesforce-devops-setup-git.md): create the repository and the major branches (`main`, `preprod`, `uat`, `integration`...), protect them and define the merge rules.
2. [**Prepare the Salesforce orgs**](salesforce-devops-setup-activate-org.md): activate Dev Hub and source tracking, create one sandbox per major branch.
3. [**Initialize the SFDX project**](salesforce-devops-setup-init-project.md): generate the project structure and the CI/CD workflow files with `sf hardis:project:create`.
4. [**Configure CI authentication**](salesforce-devops-setup-auth.md): let the CI server connect to each major org with an External Client App and a JWT certificate.
5. [**Retrieve an existing org**](salesforce-devops-setup-existing-org.md) _(optional)_: bring the metadata of an existing production org into the repository, then clean it.
6. [**Set up a scratch org pool**](salesforce-devops-setup-scratch-org-pool.md) _(optional)_: for scratch org projects, keep scratch orgs ready in your git provider, so jobs and developers get one in seconds.
7. [**Create the first Pull Request**](salesforce-devops-setup-merge-request.md): merge the setup branch and get the validation jobs green.

Then:

- [**Configure the integrations**](salesforce-devops-setup-integrations-home.md): Pull Request comments, Slack or Teams notifications, Jira or Azure Boards, AI.
- [**Configure the project**](salesforce-devops-config-home.md): overwrite management, delta deployments, automated cleaning and the other `.sfdx-hardis.yml` settings.
- [**Publish job artifacts**](salesforce-devops-setup-publish-artifacts.md): keep the detailed deployment reports after the jobs end (already done in recent pipeline templates).
- [**Go through the setup checklist**](salesforce-devops-setup-checklist.md): a complete list of what must be in place before the team starts.

---

### Need help?

<div class="hd-page-hero hd-ps-cta" markdown="0">
<div>
<h2>Let the people who build sfdx-hardis set up your pipeline</h2>
<p>Cloudity writes sfdx-hardis. Its experts can set up your pipeline end to end, ready to go live, or ride along while your team follows this guide.</p>
</div>
<div class="hd-actions">
<a class="hd-btn hd-btn--light" href="https://cloudity.com/contact-us/" target="_blank" rel="noopener">Talk to a Cloudity expert</a>
<a class="hd-btn hd-btn--ghost" href="../salesforce-professional-services/#tiers">Compare the setup offers</a>
</div>
</div>

Prefer to do it on your own? Ask the community in [GitHub issues](https://github.com/hardisgroupcom/sfdx-hardis/issues).

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course does this, click by click, on an org of your own:

- [Lab 3.1 - Configure the CI/CD pipeline up to production](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-1-configure-the-pipeline-up-to-production/)

<!-- training-links:end -->
