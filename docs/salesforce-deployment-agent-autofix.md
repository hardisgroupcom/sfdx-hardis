---
title: Coding Agent Auto-Fix
description: The automatic fix of deployment errors by a coding agent has been removed from sfdx-hardis
search:
  exclude: true
---
<!-- markdownlint-disable MD013 -->

## Feature removed

sfdx-hardis no longer runs a coding agent in your CI/CD jobs to fix deployment errors. These jobs hold the credentials of your orgs, and are easier to secure without an agent that runs commands in them.

- Remove `codingAgentAutoFix`, `codingAgent`, `codingAgentModel` and `codingAgentMaxTurns` from your `.sfdx-hardis.yml`, and the matching variables from your pipelines (`SFDX_HARDIS_CODING_AGENT_AUTO_FIX`, `SFDX_HARDIS_CODING_AGENT`, `SFDX_HARDIS_CODING_AGENT_MODEL`, `SFDX_HARDIS_CODING_AGENT_MAX_TURNS`). They are ignored.
- Keep `codingAgentGenerateReports` if you use the [weekly PowerPoint report](hardis/org/monitor/all.md): it still works, and runs no coding agent.
- Remove the token that let the pipeline push `auto-fix/` branches, if nothing else uses it.
- The Pull Request comments still give [the errors and how to solve them](salesforce-deployment-agent-hints.md).
- To have your own coding agent work on the errors, on your workstation, see [Using sfdx-hardis with AI Coding Agents](salesforce-devops-agent-skills.md).
