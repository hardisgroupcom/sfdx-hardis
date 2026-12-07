---
title: sfdx-hardis, free Salesforce DevOps on your own infrastructure
description: sfdx-hardis is a free and open source Salesforce DevOps toolbox by Cloudity. CI/CD pipelines for admins and developers, coding agents, org monitoring and AI documentation, run by your own Git platform, CI runners and VS Code.
hide:
  - navigation
  - toc
comments: false
---
<!-- markdownlint-disable MD013 MD025 MD033 MD041 -->
<!-- Home page written by hand: sf hardis:doc:plugin:generate keeps it, as it has no generated header. The blocks between the home-stats and trusted-by markers are written by build.cjs. -->

<div class="hd-home" markdown>

<div class="hd-hero" markdown>
<div class="hd-split" markdown>
<div class="hd-hero-text" markdown>

[<span>NEW</span> What's new in sfdx-hardis v8](sfdx-hardis-v8.md){ .hd-pill }

<p class="hd-eyebrow">Open source Salesforce DevOps</p>

<h1>Salesforce DevOps,<br>free, on your own<br>infrastructure.</h1>

<p class="hd-hero-lead">A complete CI/CD pipeline for admins, developers and coding agents, run by your Git platform, your CI runners and VS Code. There is no sfdx-hardis server, so there is no license to buy and no new vendor for your compliance team to review.</p>

<div class="hd-actions" markdown>
[Set up your pipeline](salesforce-devops-home.md){ .hd-btn .hd-btn--light }
[Take the free course](#course){ .hd-btn .hd-btn--ghost }
</div>

<div class="hd-command" markdown>

```shell
sf plugins install sfdx-hardis
```

</div>

<p class="hd-hero-note">Or install the <a href="installation/#install-with-visual-studio-code-recommended">SFDX Hardis extension</a> in VS Code: no command line needed.</p>

</div>
<div class="hd-hero-visual" markdown="0">
<div class="hd-window">
<div class="hd-window-bar"><i></i><i></i><i></i><span>VS Code - DevOps Pipeline</span></div>
<img class="off-glb" src="assets/images/sfdx-hardis-pipeline-view.gif" alt="The DevOps Pipeline panel of the VS Code extension, with branches, orgs and Pull Requests">
</div>
</div>
</div>
</div>

<!-- home-stats:start -->
<div class="hd-stats" markdown="0">
<a class="hd-stat" href="https://www.npmjs.com/package/sfdx-hardis" target="_blank" rel="noopener"><strong>64k</strong><span><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4,10V14H6V11H7V14H8V10H4M9,10V15H11V14H13V10H9M12,11V13H11V11H12M14,10V14H16V11H17V14H18V11H19V14H20V10H14M3,9H21V15H12V16H8V15H3V9Z"/></svg>npm downloads a month</span></a>
<div class="hd-stat"><strong>368k</strong><span><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M21.81 10.25C21.75 10.21 21.25 9.82 20.17 9.82C19.89 9.82 19.61 9.85 19.33 9.9C19.12 8.5 17.95 7.79 17.9 7.76L17.61 7.59L17.43 7.86C17.19 8.22 17 8.63 16.92 9.05C16.72 9.85 16.84 10.61 17.25 11.26C16.76 11.54 15.96 11.61 15.79 11.61H2.62C2.28 11.61 2 11.89 2 12.24C2 13.39 2.18 14.54 2.58 15.62C3.03 16.81 3.71 17.69 4.58 18.23C5.56 18.83 7.17 19.17 9 19.17C9.79 19.17 10.61 19.1 11.42 18.95C12.54 18.75 13.62 18.36 14.61 17.79C15.43 17.32 16.16 16.72 16.78 16C17.83 14.83 18.45 13.5 18.9 12.35H19.09C20.23 12.35 20.94 11.89 21.33 11.5C21.59 11.26 21.78 10.97 21.92 10.63L22 10.39L21.81 10.25M3.85 11.24H5.61C5.69 11.24 5.77 11.17 5.77 11.08V9.5C5.77 9.42 5.7 9.34 5.61 9.34H3.85C3.76 9.34 3.69 9.41 3.69 9.5V11.08C3.7 11.17 3.76 11.24 3.85 11.24M6.28 11.24H8.04C8.12 11.24 8.2 11.17 8.2 11.08V9.5C8.2 9.42 8.13 9.34 8.04 9.34H6.28C6.19 9.34 6.12 9.41 6.12 9.5V11.08C6.13 11.17 6.19 11.24 6.28 11.24M8.75 11.24H10.5C10.6 11.24 10.67 11.17 10.67 11.08V9.5C10.67 9.42 10.61 9.34 10.5 9.34H8.75C8.67 9.34 8.6 9.41 8.6 9.5V11.08C8.6 11.17 8.66 11.24 8.75 11.24M11.19 11.24H12.96C13.04 11.24 13.11 11.17 13.11 11.08V9.5C13.11 9.42 13.05 9.34 12.96 9.34H11.19C11.11 9.34 11.04 9.41 11.04 9.5V11.08C11.04 11.17 11.11 11.24 11.19 11.24M6.28 9H8.04C8.12 9 8.2 8.91 8.2 8.82V7.25C8.2 7.16 8.13 7.09 8.04 7.09H6.28C6.19 7.09 6.12 7.15 6.12 7.25V8.82C6.13 8.91 6.19 9 6.28 9M8.75 9H10.5C10.6 9 10.67 8.91 10.67 8.82V7.25C10.67 7.16 10.61 7.09 10.5 7.09H8.75C8.67 7.09 8.6 7.15 8.6 7.25V8.82C8.6 8.91 8.66 9 8.75 9M11.19 9H12.96C13.04 9 13.11 8.91 13.11 8.82V7.25C13.11 7.16 13.04 7.09 12.96 7.09H11.19C11.11 7.09 11.04 7.15 11.04 7.25V8.82C11.04 8.91 11.11 9 11.19 9M11.19 6.72H12.96C13.04 6.72 13.11 6.65 13.11 6.56V5C13.11 4.9 13.04 4.83 12.96 4.83H11.19C11.11 4.83 11.04 4.89 11.04 5V6.56C11.04 6.64 11.11 6.72 11.19 6.72M13.65 11.24H15.41C15.5 11.24 15.57 11.17 15.57 11.08V9.5C15.57 9.42 15.5 9.34 15.41 9.34H13.65C13.57 9.34 13.5 9.41 13.5 9.5V11.08C13.5 11.17 13.57 11.24 13.65 11.24"/></svg>Docker image pulls</span></div>
<a class="hd-stat" href="https://github.com/hardisgroupcom/sfdx-hardis/stargazers" target="_blank" rel="noopener"><strong>447</strong><span><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12,15.39L8.24,17.66L9.23,13.38L5.91,10.5L10.29,10.13L12,6.09L13.71,10.13L18.09,10.5L14.77,13.38L15.76,17.66M22,9.24L14.81,8.63L12,2L9.19,8.63L2,9.24L7.45,13.97L5.82,21L12,17.27L18.18,21L16.54,13.97L22,9.24Z"/></svg>stars on GitHub</span></a>
<a class="hd-stat" href="https://github.com/hardisgroupcom/sfdx-hardis/graphs/contributors" target="_blank" rel="noopener"><strong>72</strong><span><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12,5.5A3.5,3.5 0 0,1 15.5,9A3.5,3.5 0 0,1 12,12.5A3.5,3.5 0 0,1 8.5,9A3.5,3.5 0 0,1 12,5.5M5,8C5.56,8 6.08,8.15 6.53,8.42C6.38,9.85 6.8,11.27 7.66,12.38C7.16,13.34 6.16,14 5,14A3,3 0 0,1 2,11A3,3 0 0,1 5,8M19,8A3,3 0 0,1 22,11A3,3 0 0,1 19,14C17.84,14 16.84,13.34 16.34,12.38C17.2,11.27 17.62,9.85 17.47,8.42C17.92,8.15 18.44,8 19,8M5.5,18.25C5.5,16.18 8.41,14.5 12,14.5C15.59,14.5 18.5,16.18 18.5,18.25V20H5.5V18.25M0,20V18.5C0,17.11 1.89,15.94 4.45,15.6C3.86,16.28 3.5,17.22 3.5,18.25V20H0M24,20H20.5V18.25C20.5,17.22 20.14,16.28 19.55,15.6C22.11,15.94 24,17.11 24,18.5V20Z"/></svg>contributors</span></a>
</div>
<!-- home-stats:end -->

<div class="hd-trusted" markdown>

<!-- trusted-by:start -->
<!-- trusted-by:end -->

</div>

<div class="hd-section hd-roles" id="devops" markdown>

<div class="hd-head" markdown>
<div markdown>
<p class="hd-eyebrow">Salesforce CI/CD</p>

## Every role works in the same pipeline

<p class="hd-lead">Admins publish from VS Code with clicks. The CI checks every Pull Request, deploys after the merge, runs the deployment actions and updates the tickets.</p>
</div>

[Discover Salesforce CI/CD](salesforce-devops-home.md){ .hd-more }

</div>

<!-- One tab per role: radio buttons and CSS only (docs/stylesheets/home.css), no script -->
<div class="hd-tabs" markdown="0">
<input type="radio" name="hd-role" id="hd-role-admins" checked>
<input type="radio" name="hd-role" id="hd-role-developers">
<input type="radio" name="hd-role" id="hd-role-release-managers">
<input type="radio" name="hd-role" id="hd-role-project-managers">
<div class="hd-tab-labels">
<label for="hd-role-admins">Admins</label>
<label for="hd-role-developers">Developers</label>
<label for="hd-role-release-managers">Release managers</label>
<label for="hd-role-project-managers">Project managers</label>
</div>
<div class="hd-tab-panels">
<div class="hd-role">
<div>
<h3>Publish your work with clicks</h3>
<p>Admins configure in Setup as usual, then publish from the VS Code extension. No Git command, no XML to edit.</p>
<ul class="hd-checks">
<li>Start a User Story in a sandbox or a scratch org</li>
<li>Retrieve, pick and commit with the Metadata Retriever</li>
<li>Read the Pull Request results in plain words</li>
</ul>
<a class="hd-more" href="salesforce-devops-use-home/">Contributor guide</a>
</div>
<figure><img class="off-glb" src="assets/images/welcome.png" alt="Welcome panel of the VS Code extension" loading="lazy"></figure>
</div>
<div class="hd-role">
<div>
<h3>Same workflow, with the commands visible</h3>
<p>Developers use the same buttons, or the 200+ commands behind them, from the terminal.</p>
<ul class="hd-checks">
<li>Advanced details show the sub-commands and the logs of each step</li>
<li>Deployment actions declared on the Pull Request</li>
<li>Apex tests, code quality and Flow diffs on every Pull Request</li>
</ul>
<a class="hd-more" href="salesforce-devops-work-on-user-story-development/">Development guidelines</a>
</div>
<figure><img class="off-glb" src="assets/images/screenshot-pr-deployment-actions-list.jpg" alt="Deployment actions of a Pull Request" loading="lazy"></figure>
</div>
<div class="hd-role">
<div>
<h3>See every branch, org and Pull Request</h3>
<p>The DevOps Pipeline panel shows what is waiting at each step, and the Pipeline Settings panel configures it.</p>
<ul class="hd-checks">
<li>Promotion branches and backpromote</li>
<li>Release versions, release notes and DORA metrics</li>
<li>Deployment checks of each major branch</li>
</ul>
<a class="hd-more" href="salesforce-devops-release-home/">Release manager guide</a>
</div>
<figure><img class="off-glb" src="assets/images/devops-pipeline.png" alt="DevOps Pipeline panel with major branches and orgs" loading="lazy"></figure>
</div>
<div class="hd-role">
<div>
<h3>Follow delivery from your tickets</h3>
<p>Tickets are updated with each deployment, and the Pull Request comments say what reached which org.</p>
<ul class="hd-checks">
<li>Jira, Azure Boards and Aha! integrations</li>
<li>Notifications in Slack, Teams or Google Chat</li>
<li>Release notes generated from merged stories</li>
</ul>
<a class="hd-more" href="salesforce-devops-setup-integration-jira/">Jira integration</a>
</div>
<figure><img class="off-glb" src="assets/images/screenshot-jira-comment.jpg" alt="Jira issue with the comment and the label added by sfdx-hardis when the story was deployed" loading="lazy"></figure>
</div>
</div>
</div>

<div class="hd-cards" markdown="0" style="margin-top: 1rem">
<a class="hd-card" href="salesforce-devops-config-delta-deployment/"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 7.77 18.39 18H5.61zM12 4 2 20h20"/></svg></i><strong>Delta deployments</strong><span>Deploy only what changed, with smart Apex test selection</span></a>
<a class="hd-card" href="salesforce-devops-work-on-user-story-deployment-actions/"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M14 10H3v2h11zm0-4H3v2h11zM3 16h7v-2H3zm18.5-4.5L23 13l-7 7-4.5-4.5L13 14l3 3z"/></svg></i><strong>Deployment actions</strong><span>Data, Apex, Agentforce agents, manual steps, run once in every org</span></a>
<a class="hd-card" href="salesforce-devops-promotion-branches/"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M13 14c-3.36 0-4.46 1.35-4.82 2.24A3.002 3.002 0 0 1 7 22c-1.66 0-3-1.34-3-3 0-1.31.83-2.42 2-2.83V7.83A2.99 2.99 0 0 1 4 5c0-1.66 1.34-3 3-3s3 1.34 3 3c0 1.31-.83 2.42-2 2.83v5.29c.88-.65 2.16-1.12 4-1.12 2.67 0 3.56-1.34 3.85-2.23A3.01 3.01 0 0 1 14 7c0-1.66 1.34-3 3-3s3 1.34 3 3c0 1.34-.88 2.5-2.09 2.86C17.65 11.29 16.68 14 13 14m-6 4c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1M7 4c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1m10 2c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1m-.25 15.16-2.75-3L15.16 17l1.59 1.59L20.34 15l1.16 1.41z"/></svg></i><strong>Promotion branches</strong><span>Ship a chosen set of User Stories</span></a>
<a class="hd-card" href="salesforce-deployment-agent-home/"><i class="hd-card-icon"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 11h3v2h-3zM1 11h3v2H1zM13 1v3h-2V1zM4.92 3.5l2.13 2.14-1.42 1.41L3.5 4.93zm12.03 2.13 2.12-2.13 1.43 1.43-2.13 2.12zM12 6a6 6 0 0 1 6 6c0 2.22-1.21 4.16-3 5.2V19a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-1.8c-1.79-1.04-3-2.98-3-5.2a6 6 0 0 1 6-6m2 15v1a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-1zm-3-3h2v-2.13c1.73-.44 3-2.01 3-3.87a4 4 0 0 0-4-4 4 4 0 0 0-4 4c0 1.86 1.27 3.43 3 3.87z"/></svg></i><strong>Deployment errors explained</strong><span>175 known errors come with a tip, AI explains the others</span></a>
</div>

</div>

<div class="hd-band hd-band--dark" id="agentic" markdown>
<div class="hd-split" markdown>
<div markdown>
<p class="hd-eyebrow">Agentic Engineering</p>

## Your coding agent drives the pipeline too

<p class="hd-lead">Everything an admin does with a click, a coding agent can do with a command. Same pipeline, same checks, same Pull Request review.</p>

<ul class="hd-checks">
<li><strong>170+ commands with <code>--agent</code></strong>: no prompt, a clear error naming the missing flag, short outputs that save tokens.</li>
<li><strong>Base skills</strong> for Claude Code, GitHub Copilot, Codex, Gemini and Cursor: start a User Story, then publish it.</li>
<li><strong>Ask your org history</strong>: the monitoring repository explains itself to agents, so they answer what changed, when, and through which Pull Request.</li>
</ul>

<div class="hd-factory" markdown="0">
<p class="hd-factory-title">Cloudity Agentic Factory <span class="hd-soon">Coming soon</span></p>
<p>A separate Cloudity offer that changes how a whole Salesforce project is delivered: coding agents with ready-to-use skills, from business requirements and specifications to implementation, documentation, testing and QA, and go live. sfdx-hardis is already fully compatible with it.</p>
<a class="hd-btn hd-btn--light" href="https://cloudity.com/contact-us/" target="_blank" rel="noopener">Be the first to know</a>
<a class="hd-more" href="salesforce-agentic-automation/">Agentic Engineering with sfdx-hardis</a>
</div>

</div>
<div class="hd-wide" markdown="0">
<div class="hd-terminal">
<div class="hd-window-bar"><i></i><i></i><i></i><span>my-salesforce-project - terminal</span></div>
<pre><b>$</b> claude "start PROJ-123, add the Score field to Account, publish it"

<i>  sf hardis:work:new --agent --task-name "PROJ-123 Account score" \
      --target-branch integration --branch-prefix feature</i>
<ins>  Branch feature/PROJ-123-account-score created</ins>
<i>  ... field and Permission Set updated in force-app/</i>
<i>  sf hardis:work:save --agent</i>
<ins>  Sources cleaned, commit pushed, Pull Request created</ins>

<em>  The CI checks the Pull Request like any other one.</em></pre>
</div>
</div>
</div>
</div>

<div class="hd-section" markdown>

<div class="hd-head" markdown>
<div markdown>
<p class="hd-eyebrow">Also in the box</p>

## Watch your orgs, document your project

</div>
</div>

<div class="hd-feature-row" markdown="0">
<article class="hd-feature" id="monitoring">
<img class="off-glb" src="assets/images/grafana-v2-org-home.png" alt="Grafana home dashboard of a Salesforce org" loading="lazy">
<div>
<p class="hd-eyebrow">Org monitoring</p>
<h3>Know what changed in production, and what will break next</h3>
<p>A daily metadata backup in Git shows every change and who made it. 30+ checks warn you before a release update, a retired API version or an expiring login method breaks an integration. Grafana dashboards, alerts in Slack or Teams, and no CI/CD project needed.</p>
<a class="hd-more" href="salesforce-monitoring-home/">Monitor your orgs</a> <a class="hd-more" href="salesforce-monitoring-what-will-break/">What will break</a>
</div>
</article>
<article class="hd-feature" id="documentation">
<img class="off-glb" src="assets/images/flow-visual-git-diff.jpg" alt="Visual diff of two versions of a Flow" loading="lazy">
<div>
<p class="hd-eyebrow">Project documentation</p>
<h3>A documentation site that writes itself</h3>
<p>Every Flow, Object, Profile and Apex class, explained by AI, with the visual history of each Flow. Host it on your own servers, or on Cloudflare or Confluence.</p>
<a class="hd-more" href="salesforce-project-documentation/">Generate your documentation</a>
</div>
</article>
</div>

</div>

<div class="hd-section" id="productivity" markdown>

<div class="hd-head" markdown>
<div markdown>
<p class="hd-eyebrow">VS Code extension</p>

## Not using sfdx-hardis for CI/CD? Install the extension anyway

<p class="hd-lead">Its workbenches work with any pipeline, or none.</p>
</div>

[All the workbenches](vscode-extension.md){ .hd-more }

</div>

<div class="hd-feature-row" markdown="0">
<a class="hd-feature hd-feature--tall" href="vscode-extension-metadata-retriever/">
<img class="off-glb" src="assets/images/metadata-retriever.gif" alt="The Metadata Retriever listing what changed in an org" loading="lazy">
<div>
<h3>Metadata Retriever</h3>
<p>It replaces the Org Browser: see what changed in your org, who changed it and when, then retrieve only what you pick into your project.</p>
</div>
</a>
<div class="hd-cards">
<a class="hd-card" href="vscode-extension-orgs-manager/"><strong>Orgs Manager</strong><span>Connect, reconnect an expired session, pick the default org, forget the orgs you no longer need.</span></a>
<a class="hd-card" href="vscode-extension-metadata-dependencies/"><strong>Metadata Dependencies</strong><span>What uses this field, or what this Flow uses, before you change it.</span></a>
<a class="hd-card" href="vscode-extension-data-workbench/"><strong>Data and Files Workbenches</strong><span>Move records with SFDMU, and files and attachments, between orgs.</span></a>
<a class="hd-card" href="commands/"><strong>200+ commands</strong><span>From the extension menus or the terminal: clean profiles, purge Apex logs and old Flow versions, find unused metadata, export files.</span></a>
</div>
</div>

</div>

--8<-- "assets/snippets/cloudity-services.html"

<div class="hd-section" id="integrations" markdown>

<div class="hd-head" markdown>
<div markdown>
<p class="hd-eyebrow">Your own tools</p>

## It runs on the tools you already have

<p class="hd-lead">sfdx-hardis has no server of its own. Your Git platform keeps the code, your CI runners deploy it, your ticketing and chat tools get the news, and AI runs on your own account, only if you turn it on.</p>
</div>

[All the integrations](salesforce-devops-setup-integrations-home.md){ .hd-more }

</div>

<div class="hd-tools" markdown="0">
<div class="hd-tools-group">
<h3>Git platforms and CI</h3>
<ul>
<li><a href="salesforce-devops-setup-integration-github/"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg></i><span>GitHub</span></a></li>
<li><a href="salesforce-devops-setup-integration-gitlab/" style="--hd-logo:#FC6D26"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="m23.6 9.593-.033-.086L20.3.98a.85.85 0 0 0-.336-.405.875.875 0 0 0-1 .054.88.88 0 0 0-.29.44L16.47 7.818H7.537L5.333 1.07a.86.86 0 0 0-.29-.441.875.875 0 0 0-1-.054.86.86 0 0 0-.336.405L.433 9.502l-.032.086a6.066 6.066 0 0 0 2.012 7.01l.01.009.03.021 4.977 3.727 2.462 1.863 1.5 1.132a1.01 1.01 0 0 0 1.22 0l1.499-1.132 2.461-1.863 5.006-3.75.013-.01a6.07 6.07 0 0 0 2.01-7.002"/></svg></i><span>GitLab</span></a></li>
<li><a href="salesforce-devops-setup-integration-azure/" style="--hd-logo:#0078D7"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="m22 18-5 4-8-3v3l-4.19-5.75 12.91 1.05V6.34L22 5.65zM4.81 16.25V8.96l12.91-2.62L10.6 2v2.84L3.97 6.76 2 9.38v5.69z"/></svg></i><span>Azure DevOps</span></a></li>
<li><a href="salesforce-devops-setup-integration-bitbucket/" style="--hd-logo:#0052CC"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M.778 1.213a.768.768 0 0 0-.768.892l3.263 19.81c.084.5.515.868 1.022.873H19.95a.77.77 0 0 0 .77-.646l3.27-20.03a.768.768 0 0 0-.768-.891zM14.52 15.53H9.522L8.17 8.466h7.561z"/></svg></i><span>Bitbucket</span></a></li>
<li><a href="salesforce-devops-setup-integration-jenkins/" style="--hd-logo:#D24939"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2.872 24h-.975a4 4 0 0 1-.07-.197c-.215-.666-.594-1.49-.692-2.154-.146-.984.78-1.039 1.374-1.465.915-.66 1.635-1.025 2.627-1.62.295-.179 1.182-.624 1.281-.829.201-.408-.345-.982-.49-1.3-.225-.507-.345-.937-.376-1.435-.824-.13-1.455-.627-1.844-1.185-.63-.925-1.066-2.635-.525-3.936.045-.103.254-.305.285-.463.06-.308-.105-.72-.12-1.048-.06-1.692.284-3.15 1.425-3.66.463-1.84 2.113-2.453 3.673-3.367.58-.342 1.224-.562 1.89-.807 2.372-.877 6.027-.712 7.994.783.836.633 2.176 1.97 2.656 2.939 1.262 2.555 1.17 6.825.287 9.934-.12.421-.29 1.032-.533 1.533-.168.35-.689 1.05-.625 1.36.064.314 1.19 1.17 1.432 1.395.434.422 1.26.975 1.324 1.5.07.557-.248 1.336-.41 1.875-.217.721-.436 1.441-.654 2.131H2.87zm11.104-3.54a7.7 7.7 0 0 0-2.065-.757c-.87-.164-.78 1.188-.75 1.994.03.643.36 1.316.51 1.744.076.197.09.41.256.449.3.068 1.29-.326 1.575-.479.6-.328 1.064-.844 1.574-1.189.016-.17.016-.34.03-.508a2.65 2.65 0 0 0-1.095-.277c.314-.15.75-.15 1.035-.332l.016-.193c-.496-.03-.69-.254-1.021-.436zm7.454 2.935a18 18 0 0 0 .465-1.752c.06-.287.215-.918.178-1.176-.059-.459-.684-.799-1.004-1.086-.584-.525-.95-.975-1.56-1.469-.249.375-.78.615-.983.914 1.447-.689 1.71 2.625 1.141 3.69.09.329.391.45.514.735l-.086.166h1.29c.013 0 .03 0 .044.014zm-6.634-.012c-.05-.074-.1-.135-.15-.209l-.301.195h.45zm2.77 0c.008-.209.018-.404.03-.598-.53.029-.825-.48-1.196-.527-.324-.045-.6.361-1.02.195-.095.105-.183.227-.284.316q.23.27.424.584h.815a.3.3 0 0 1 .3-.285c.165 0 .284.121.284.27h.66zm2.116 0c-.314-.479-.947-.898-1.68-.555l-.03.541h1.71zm-8.51 0-.104-.344c-.225-.72-.36-1.26-.405-1.68-.914-.436-1.875-.87-2.654-1.426-.15-.105-1.109-1.35-1.23-1.305-1.739.676-3.359 1.86-4.814 2.984.256.557.48 1.141.69 1.74h8.505zm8.265-2.113c-.029-.512-.164-1.56-.48-1.74-.66-.39-1.846.78-2.34.943.045.15.135.271.15.48.285-.074.645-.029.898.092-.299.03-.629.03-.824.164-.074.195.016.48-.029.764.69.197 1.5.303 2.385.332.164-.227.225-.645.211-1.082zm-4.08-.36c-.044.375.046.51.12.943 1.26.391 1.034-1.74-.135-.959zM8.76 19.5c-.45.457 1.27 1.082 1.814 1.115 0-.29.165-.564.135-.77-.65-.118-1.502-.042-1.945-.347zm5.565.215c0 .043-.061.03-.068.064.58.451 1.014.545 1.802.51.354-.262.67-.563 1.043-.807-.855.074-1.931.607-2.774.23zm3.42-17.726c-1.606-.906-4.35-1.591-6.076-.731-1.38.692-3.27 1.84-3.899 3.292.6 1.402-.166 2.686-.226 4.109-.018.757.36 1.42.391 2.242-.2.338-.825.38-1.26.356-.146-.729-.4-1.549-1.155-1.63-1.064-.116-1.845.764-1.89 1.683-.06 1.08.833 2.864 2.085 2.745.488-.046.608-.54 1.139-.54.285.57-.445.75-.523 1.154-.016.105.06.511.104.705.233.944.744 2.16 1.245 2.88.635.9 1.884 1.051 3.229 1.141.24-.525 1.125-.48 1.706-.346-.691-.27-1.336-.945-1.875-1.529-.615-.676-1.23-1.41-1.261-2.28 1.155 1.604 2.1 3 4.2 3.704 1.59.525 3.45-.254 4.664-1.109.51-.359.811-.93 1.17-1.439 1.35-1.936 1.98-4.71 1.846-7.394-.06-1.111-.06-2.221-.436-2.955-.389-.781-1.695-1.471-2.475-.781-.15-.764.63-1.23 1.545-.96-.66-.854-1.336-1.858-2.266-2.384zM13.58 14.896c.615 1.544 2.724 1.363 4.505 1.323-.084.194-.256.435-.465.515-.57.232-2.145.408-2.937-.012-.506-.27-.824-.873-1.102-1.227-.137-.172-.795-.608-.012-.609zm.164-.87c.893.464 2.52.517 3.731.48.066.267.066.593.068.913-1.55.08-3.386-.304-3.794-1.395h-.005zm6.675-.586c-.473.9-1.145 1.897-2.539 1.928-.023-.284-.045-.735 0-.904 1.064-.103 1.727-.646 2.543-1.017zm-.649-.667c-1.02.66-2.154 1.375-3.824 1.21-.351-.31-.485-1-.14-1.458.181.313.06.885.57.97.944.165 2.038-.579 2.73-.84.42-.713-.046-.976-.42-1.433-.782-.93-1.83-2.1-1.802-3.51.314-.224.346.346.391.45.404.96 1.424 2.175 2.174 3 .18.21.48.39.51.524.092.39-.254.854-.209 1.11zm-13.439-.675c-.314-.184-.393-.99-.768-1.01-.535-.03-.438 1.05-.436 1.68-.37-.33-.435-1.365-.164-1.89-.308-.15-.445.164-.618.284.22-1.59 2.34-.734 1.99.96zM4.713 5.995c-.685.756-.54 2.174-.459 3.188 1.244-.785 2.898.06 2.883 1.394.595-.016.223-.744.115-1.215-.353-1.528.592-3.187.041-4.59-1.064.084-1.939.52-2.578 1.215zm9.12 1.113c.307.562.404 1.148.84 1.57.195.19.574.424.387.95-.045.121-.365.391-.551.45-.674.195-2.254.03-1.721-.81.563.015 1.314.36 1.732-.045-.314-.524-.885-1.53-.674-2.13zm6.198-.013h.068c.33.668.6 1.375 1.004 1.965-.27.628-2.053 1.19-2.023.057.39-.17 1.05-.035 1.395-.25-.193-.556-.48-1.006-.434-1.771zm-6.927-1.617c-1.422-.33-2.131.592-2.56 1.553-.384-.094-.231-.615-.135-.883.255-.701 1.28-1.633 2.119-1.506.359.057.848.386.576.834zM9.642 1.593c-1.56.44-3.56 1.574-4.2 2.974.495-.07.84-.321 1.33-.351.186-.016.428.074.641.015.424-.104.78-1.065 1.102-1.41.31-.345.685-.496.94-.81.167-.09.409-.074.42-.33-.073-.075-.15-.135-.232-.105z"/></svg></i><span>Jenkins</span></a></li>
</ul>
</div>
<div class="hd-tools-group">
<h3>Tickets</h3>
<ul>
<li><a href="salesforce-devops-setup-integration-jira/" style="--hd-logo:#0052CC"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M11.571 11.513H0a5.22 5.22 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.22 5.22 0 0 0 5.215 5.214V6.758a1 1 0 0 0-1.001-1.001M23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1 1 0 0 0 23.013 0"/></svg></i><span>Jira</span></a></li>
<li><a href="salesforce-devops-setup-integration-azure-boards/" style="--hd-logo:#0078D7"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="m22 18-5 4-8-3v3l-4.19-5.75 12.91 1.05V6.34L22 5.65zM4.81 16.25V8.96l12.91-2.62L10.6 2v2.84L3.97 6.76 2 9.38v5.69z"/></svg></i><span>Azure Boards</span></a></li>
<li><a href="salesforce-devops-setup-integration-servicenow/" style="--hd-logo:#62D84E"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4a2 2 0 0 0-2 2v4a2 2 0 0 1 2 2 2 2 0 0 1-2 2v4a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-4a2 2 0 0 1-2-2 2 2 0 0 1 2-2V6a2 2 0 0 0-2-2zm0 2h16v2.54c-1.24.71-2 2.03-2 3.46s.76 2.75 2 3.46V18H4v-2.54c1.24-.71 2-2.03 2-3.46s-.76-2.75-2-3.46z"/></svg></i><span>ServiceNow</span></a></li>
<li><a href="salesforce-devops-setup-integration-aha/" style="--hd-logo:#0B5CAD"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 11h3v2h-3zM1 11h3v2H1zM13 1v3h-2V1zM4.92 3.5l2.13 2.14-1.42 1.41L3.5 4.93zm12.03 2.13 2.12-2.13 1.43 1.43-2.13 2.12zM12 6a6 6 0 0 1 6 6c0 2.22-1.21 4.16-3 5.2V19a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-1.8c-1.79-1.04-3-2.98-3-5.2a6 6 0 0 1 6-6m2 15v1a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-1zm-3-3h2v-2.13c1.73-.44 3-2.01 3-3.87a4 4 0 0 0-4-4 4 4 0 0 0-4 4c0 1.86 1.27 3.43 3 3.87z"/></svg></i><span>Aha!</span></a></li>
<li><a href="salesforce-devops-setup-integration-generic-ticketing/"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M22 10V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v4a2 2 0 1 1 0 4v4c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2v-4c-1.1 0-2-.9-2-2s.9-2 2-2m-2-1.46c-1.19.69-2 1.99-2 3.46s.81 2.77 2 3.46V18H4v-2.54c1.19-.69 2-1.99 2-3.46 0-1.5-.8-2.77-2-3.46V6h16zM11 15h2v2h-2m0-6h2v2h-2m0-6h2v2h-2Z"/></svg></i><span>Any other tool</span></a></li>
</ul>
</div>
<div class="hd-tools-group">
<h3>Notifications</h3>
<ul>
<li><a href="salesforce-devops-setup-integration-slack/" style="--hd-logo:#4A154B"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 15a2 2 0 0 1-2 2 2 2 0 0 1-2-2 2 2 0 0 1 2-2h2zm1 0a2 2 0 0 1 2-2 2 2 0 0 1 2 2v5a2 2 0 0 1-2 2 2 2 0 0 1-2-2zm2-8a2 2 0 0 1-2-2 2 2 0 0 1 2-2 2 2 0 0 1 2 2v2zm0 1a2 2 0 0 1 2 2 2 2 0 0 1-2 2H4a2 2 0 0 1-2-2 2 2 0 0 1 2-2zm8 2a2 2 0 0 1 2-2 2 2 0 0 1 2 2 2 2 0 0 1-2 2h-2zm-1 0a2 2 0 0 1-2 2 2 2 0 0 1-2-2V5a2 2 0 0 1 2-2 2 2 0 0 1 2 2zm-2 8a2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2v-2zm0-1a2 2 0 0 1-2-2 2 2 0 0 1 2-2h5a2 2 0 0 1 2 2 2 2 0 0 1-2 2z"/></svg></i><span>Slack</span></a></li>
<li><a href="salesforce-devops-setup-integration-ms-teams/" style="--hd-logo:#6264A7"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M19.19 8.77q-.46 0-.86-.17-.39-.17-.69-.47t-.47-.69q-.17-.4-.17-.86 0-.45.17-.85t.47-.69q.3-.3.69-.47.4-.18.86-.17.45-.01.85.17.4.17.7.47.29.29.47.69.17.4.17.85 0 .46-.17.86-.17.39-.47.69t-.7.47-.85.17m0-3.12q-.39 0-.69.27-.25.27-.25.66t.25.67q.3.25.69.25t.66-.25q.28-.25.28-.67 0-.39-.28-.66-.27-.27-.66-.27M22 10.33V15q0 .63-.24 1.2-.26.57-.67.99-.43.43-1 .67-.59.25-1.21.25-.38 0-.76-.11-.39-.07-.71-.25-.24.79-.71 1.44t-1.1 1.11-1.39.7q-.76.27-1.58.27-.96 0-1.81-.33-.82-.33-1.5-.94-.66-.57-1.09-1.36-.44-.8-.57-1.74H2.83q-.33 0-.59-.25-.24-.24-.24-.58V7.73q0-.34.24-.59.26-.24.59-.24H10q-.29-.6-.29-1.25 0-.61.23-1.15.22-.5.62-.92.4-.39.94-.62.5-.23 1.12-.23.61 0 1.14.23t.93.62q.4.42.62.92.23.54.23 1.15 0 .6-.23 1.14-.22.53-.62.92-.4.4-.93.63t-1.14.23q-.15 0-.31-.02-.15-.02-.31-.05v.9h9.06q.39 0 .67.27.27.27.27.66M12.63 4q-.35 0-.63.11-.33.13-.56.36-.22.23-.35.53-.13.31-.13.65 0 .35.13.65t.35.53q.23.22.56.36.28.13.63.13.34 0 .64-.13.3-.14.53-.36.23-.23.36-.53.14-.3.14-.65 0-.34-.14-.65-.13-.3-.36-.53t-.53-.36q-.3-.11-.64-.11m-4.85 6.18h1.88V8.62H4.34v1.56h1.88v5h1.56m8.6 1.09v-5.62H12v5.42q0 .34-.24.58-.26.25-.59.25H8.92q.13.67.47 1.25.34.57.82.99.48.41 1.1.65.61.21 1.32.21.77 0 1.45-.27.68-.3 1.2-.81.51-.51.8-1.19.3-.68.3-1.46M20.75 15v-4.35h-3.12v5.71q.25.25.57.38.3.12.68.12.39 0 .73-.15t.59-.4q.26-.25.4-.6.15-.34.15-.71"/></svg></i><span>Microsoft Teams</span></a></li>
<li><a href="salesforce-devops-setup-integration-google-chat/" style="--hd-logo:#00AC47"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1.637 0C.733 0 0 .733 0 1.637v16.5c0 .904.733 1.636 1.637 1.636h3.955v3.323c0 .804.97 1.207 1.539.638l3.963-3.96h11.27c.903 0 1.636-.733 1.636-1.637V5.592L18.408 0Zm3.955 5.592h12.816v8.59H8.455l-2.863 2.863Z"/></svg></i><span>Google Chat</span></a></li>
<li><a href="salesforce-devops-setup-integration-email/"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M22 5.5H9c-1.1 0-2 .9-2 2v9a2 2 0 0 0 2 2h13c1.11 0 2-.89 2-2v-9a2 2 0 0 0-2-2m0 11H9V9.17l6.5 3.33L22 9.17zm-6.5-5.69L9 7.5h13zM5 16.5c0 .17.03.33.05.5H1c-.552 0-1-.45-1-1s.448-1 1-1h4zM3 7h2.05c-.02.17-.05.33-.05.5V9H3c-.55 0-1-.45-1-1s.45-1 1-1m-2 5c0-.55.45-1 1-1h3v2H2c-.55 0-1-.45-1-1"/></svg></i><span>Email</span></a></li>
<li><a href="salesforce-devops-setup-integration-api/" style="--hd-logo:#F46800"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M23.02 10.59a8.6 8.6 0 0 0-.862-3.034 8.9 8.9 0 0 0-1.789-2.445c.337-1.342-.413-2.505-.413-2.505-1.292-.08-2.113.4-2.416.62q-.077-.032-.154-.064-.33-.134-.677-.247-.348-.11-.711-.197a10 10 0 0 0-.875-.161C14.557.753 12.94 0 12.94 0c-1.804 1.145-2.147 2.744-2.147 2.744l-.018.093q-.149.042-.298.088c-.138.042-.275.094-.413.143-.138.055-.275.107-.41.166a9 9 0 0 0-1.557.87l-.063-.029c-2.497-.955-4.716.195-4.716.195-.203 2.658.996 4.33 1.235 4.636a11.6 11.6 0 0 0-.607 2.635C1.636 12.677.953 15.014.953 15.014c1.926 2.214 4.171 2.351 4.171 2.351q.005-.002.006-.005c.285.509.615.994.986 1.446q.235.284.488.548c-.704 2.009.099 3.68.099 3.68 2.144.08 3.553-.937 3.849-1.173a9.8 9.8 0 0 0 3.164.501h.08l.055-.003.107-.002.103-.005.003.002c1.01 1.44 2.788 1.646 2.788 1.646 1.264-1.332 1.337-2.653 1.337-2.94v-.058q-.002-.03-.003-.06.4-.28.758-.6a7.9 7.9 0 0 0 1.415-1.7c1.43.083 2.437-.885 2.437-.885-.236-1.49-1.085-2.216-1.264-2.354l-.018-.013-.016-.013-.031-.02q.013-.137.02-.27.016-.244.016-.48v-.253l-.005-.098-.008-.135a2 2 0 0 0-.01-.13q-.005-.063-.013-.125l-.016-.124-.018-.122a6.2 6.2 0 0 0-2.032-3.73 6 6 0 0 0-3.222-1.46 6 6 0 0 0-.85-.048l-.107.002h-.063l-.044.003-.104.008a4.78 4.78 0 0 0-3.335 1.695c-.332.4-.592.84-.768 1.297a4.6 4.6 0 0 0-.312 1.817l.003.091q.006.083.013.164a3.6 3.6 0 0 0 .698 1.82 3.53 3.53 0 0 0 1.827 1.282c.33.098.66.14.971.137q.06 0 .114-.002l.063-.003q.03-.002.062-.003.05-.004.099-.01.012-.001.028-.003l.031-.005.06-.008a1 1 0 0 0 .112-.02c.036-.008.072-.013.109-.024a2.6 2.6 0 0 0 .914-.415q.042-.03.085-.065a.25.25 0 0 0 .039-.35.244.244 0 0 0-.309-.06l-.078.042q-.135.066-.283.116a2.5 2.5 0 0 1-.475.096q-.04.005-.083.006l-.083.002q-.04 0-.08-.002l-.102-.006h-.012l-.024.006q-.024-.003-.044-.006-.046-.004-.091-.01a2.6 2.6 0 0 1-.724-.213 2.6 2.6 0 0 1-.667-.438 2.52 2.52 0 0 1-.805-1.475 2.3 2.3 0 0 1-.029-.444l.006-.122v-.023l.002-.031q.003-.03.005-.06a3.16 3.16 0 0 1 1.352-2.29 3.1 3.1 0 0 1 .937-.43 3 3 0 0 1 .776-.101h.06l.07.002.045.003h.026l.07.005a4 4 0 0 1 1.635.49 3.94 3.94 0 0 1 1.602 1.662 3.8 3.8 0 0 1 .397 1.414l.005.076.003.075q.002.038.002.075c0 .024.003.052 0 .07v.065l-.002.073-.008.174a6 6 0 0 1-.08.639 5 5 0 0 1-.267.927 5.3 5.3 0 0 1-.624 1.13 5.05 5.05 0 0 1-3.237 2.014 5 5 0 0 1-.649.066l-.039.003h-.287a6.6 6.6 0 0 1-1.716-.265 6.78 6.78 0 0 1-3.4-2.274 6.8 6.8 0 0 1-.746-1.15 6.6 6.6 0 0 1-.714-2.596l-.005-.083-.002-.02v-.056l-.003-.073v-.096l-.003-.104v-.07l.003-.163c.008-.22.026-.45.054-.678a9 9 0 0 1 .28-1.355q.192-.668.473-1.277a7 7 0 0 1 1.456-2.1 6 6 0 0 1 .953-.763q.253-.166.524-.306c.089-.05.182-.091.273-.135q.07-.031.138-.062a7 7 0 0 1 .714-.267l.145-.045c.049-.015.098-.026.148-.041q.147-.042.296-.076c.049-.013.1-.02.15-.033l.15-.032.151-.028.076-.013.075-.01.153-.024c.057-.01.114-.013.171-.023l.169-.021q.055-.006.106-.01l.073-.008.036-.003.042-.002q.086-.006.171-.01l.086-.006h.023l.037-.003.145-.007a8 8 0 0 1 1.708.125 8 8 0 0 1 2.048.68 8.3 8.3 0 0 1 1.672 1.09l.09.077.089.078c.06.052.114.107.171.159q.085.079.166.16.08.08.159.164a8.7 8.7 0 0 1 1.41 1.978c.012.026.028.052.04.078l.04.078.075.156c.023.051.05.1.07.153l.065.15a9 9 0 0 1 .45 1.34.19.19 0 0 0 .201.142.186.186 0 0 0 .172-.184q.015-.37-.024-.856z"/></svg></i><span>Grafana</span></a></li>
</ul>
</div>
<div class="hd-tools-group">
<h3>AI, if you want it</h3>
<ul>
<li><a href="salesforce-ai-setup/#with-agentforce" style="--hd-logo:#00A1E0"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M18.38 6.37c-.7 0-1.31.21-1.91.41-.7-1.21-2.01-2.01-3.42-2.01-1.1 0-2.1.5-2.81 1.2-.8-1-2.01-1.71-3.41-1.71C4.5 4.26 2.5 6.17 2.5 8.5c0 .59.21 1.19.41 1.79A3.68 3.68 0 0 0 1 13.5c0 2 1.61 3.72 3.62 3.72.3 0 .6 0 .8-.1.4 1.51 1.91 2.62 3.72 2.62 1.7 0 3.11-1.01 3.61-2.42.51.21 1.01.41 1.51.41 1.31 0 2.51-.73 3.11-1.81.31.08.63.08.91.08 2.61 0 4.72-2.09 4.72-4.8.1-2.7-2-4.83-4.62-4.83"/></svg></i><span>Agentforce</span></a></li>
<li><a href="salesforce-ai-setup/#with-an-llm-api-openai-anthropic-google-gemini-ollama"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="currentColor" d="M196.4 185.8v-48.6c0-4.1 1.5-7.2 5.1-9.2l97.8-56.3c13.3-7.7 29.2-11.3 45.6-11.3 61.4 0 100.4 47.6 100.4 98.3 0 3.6 0 7.7-.5 11.8l-101.5-59.4c-6.1-3.6-12.3-3.6-18.4 0zm228.3 189.4V259c0-7.2-3.1-12.3-9.2-15.9L287 168.4l42-24.1c3.6-2 6.7-2 10.2 0l97.8 56.4c28.2 16.4 47.1 51.2 47.1 85 0 38.9-23 74.8-59.4 89.6zM166.2 272.8l-42-24.6c-3.6-2-5.1-5.1-5.1-9.2V126.4c0-54.8 42-96.3 98.8-96.3 21.5 0 41.5 7.2 58.4 20l-100.9 58.4c-6.1 3.6-9.2 8.7-9.2 15.9v148.5zm90.4 52.2-60.2-33.8v-71.7l60.2-33.8 60.2 33.8v71.7zm38.7 155.7c-21.5 0-41.5-7.2-58.4-20l100.9-58.4c6.1-3.6 9.2-8.7 9.2-15.9V237.9l42.5 24.6c3.6 2 5.1 5.1 5.1 9.2v112.6c0 54.8-42.5 96.3-99.3 96.3zM173.8 366.5l-97.7-56.3C47.9 293.8 29 259 29 225.2c0-39.4 23.6-74.8 59.9-89.6v116.7c0 7.2 3.1 12.3 9.2 15.9l128 74.2-42 24.1c-3.6 2-6.7 2-10.2 0zm-5.6 84c-57.9 0-100.4-43.5-100.4-97.3 0-4.1.5-8.2 1-12.3l100.9 58.4c6.1 3.6 12.3 3.6 18.4 0l128.5-74.2v48.6c0 4.1-1.5 7.2-5.1 9.2l-97.8 56.3c-13.3 7.7-29.2 11.3-45.6 11.3zm127 60.9c62 0 113.7-44 125.4-102.4 57.3-14.9 94.2-68.6 94.2-123.4 0-35.8-15.4-70.7-43-95.7 2.6-10.8 4.1-21.5 4.1-32.3 0-73.2-59.4-128-128-128-13.8 0-27.1 2-40.4 6.7-23-22.5-54.8-36.9-89.6-36.9-62 0-113.7 44-125.4 102.4-57.3 14.8-94.2 68.6-94.2 123.4 0 35.8 15.4 70.7 43 95.7-2.6 10.8-4.1 21.5-4.1 32.3 0 73.2 59.4 128 128 128 13.8 0 27.1-2 40.4-6.7 23 22.5 54.8 36.9 89.6 36.9"/></svg></i><span>OpenAI</span></a></li>
<li><a href="salesforce-ai-setup/#with-an-llm-api-openai-anthropic-google-gemini-ollama"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M17.304 3.541h-3.672l6.696 16.918H24Zm-10.608 0L0 20.459h3.744l1.37-3.553h7.005l1.369 3.553h3.744L10.536 3.541Zm-.371 10.223L8.616 7.82l2.291 5.945Z"/></svg></i><span>Anthropic</span></a></li>
<li><a href="salesforce-ai-setup/#with-an-llm-api-openai-anthropic-google-gemini-ollama" style="--hd-logo:#8E75B2"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81"/></svg></i><span>Gemini</span></a></li>
<li><a href="salesforce-ai-setup/#with-an-llm-api-openai-anthropic-google-gemini-ollama"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M16.361 10.26a.9.9 0 0 0-.558.47l-.072.148.001.207c0 .193.004.217.059.353.076.193.152.312.291.448.24.238.51.3.872.205a.86.86 0 0 0 .517-.436.75.75 0 0 0 .08-.498c-.064-.453-.33-.782-.724-.897a1.1 1.1 0 0 0-.466 0m-9.203.005c-.305.096-.533.32-.65.639a1.2 1.2 0 0 0-.06.52c.057.309.31.59.598.667.362.095.632.033.872-.205.14-.136.215-.255.291-.448.055-.136.059-.16.059-.353l.001-.207-.072-.148a.9.9 0 0 0-.565-.472 1 1 0 0 0-.474.007m4.184 2c-.131.071-.223.25-.195.383.031.143.157.288.353.407.105.063.112.072.117.136.004.038-.01.146-.029.243-.02.094-.036.194-.036.222.002.074.07.195.143.253.064.052.076.054.255.059.164.005.198.001.264-.03.169-.082.212-.234.15-.525-.052-.243-.042-.28.087-.355.137-.08.281-.219.324-.314a.365.365 0 0 0-.175-.48.4.4 0 0 0-.181-.033c-.126 0-.207.03-.355.124l-.085.053-.053-.032c-.219-.13-.259-.145-.391-.143a.4.4 0 0 0-.193.032m.39-2.195c-.373.036-.475.05-.654.086a4.5 4.5 0 0 0-.951.328c-.94.46-1.589 1.226-1.787 2.114-.04.176-.045.234-.045.53 0 .294.005.357.043.524.264 1.16 1.332 2.017 2.714 2.173.3.033 1.596.033 1.896 0 1.11-.125 2.064-.727 2.493-1.571.114-.226.169-.372.22-.602.039-.167.044-.23.044-.523 0-.297-.005-.355-.045-.531-.288-1.29-1.539-2.304-3.072-2.497a7 7 0 0 0-.855-.031zm.645.937a3.3 3.3 0 0 1 1.44.514c.223.148.537.458.671.662.166.251.26.508.303.82.02.143.01.251-.043.482-.08.345-.332.705-.672.957a3 3 0 0 1-.689.348c-.382.122-.632.144-1.525.138-.582-.006-.686-.01-.853-.042q-.856-.16-1.35-.68c-.264-.28-.385-.535-.45-.946-.03-.192.025-.509.137-.776.136-.326.488-.73.836-.963.403-.269.934-.46 1.422-.512.187-.02.586-.02.773-.002m-5.503-11a1.65 1.65 0 0 0-.683.298C5.617.74 5.173 1.666 4.985 2.819c-.07.436-.119 1.04-.119 1.503 0 .544.064 1.24.155 1.721.02.107.031.202.023.208l-.187.152a5.3 5.3 0 0 0-.949 1.02 5.5 5.5 0 0 0-.94 2.339 6.6 6.6 0 0 0-.023 1.357c.091.78.325 1.438.727 2.04l.13.195-.037.064c-.269.452-.498 1.105-.605 1.732-.084.496-.095.629-.095 1.294 0 .67.009.803.088 1.266.095.555.288 1.143.503 1.534.071.128.243.393.264.407.007.003-.014.067-.046.141a7.4 7.4 0 0 0-.548 1.873 5 5 0 0 0-.071.991c0 .56.031.832.148 1.279L3.42 24h1.478l-.05-.091c-.297-.552-.325-1.575-.068-2.597.117-.472.25-.819.498-1.296l.148-.29v-.177c0-.165-.003-.184-.057-.293a.9.9 0 0 0-.194-.25 1.7 1.7 0 0 1-.385-.543c-.424-.92-.506-2.286-.208-3.451.124-.486.329-.918.544-1.154a.8.8 0 0 0 .223-.531c0-.195-.07-.355-.224-.522a3.14 3.14 0 0 1-.817-1.729c-.14-.96.114-2.005.69-2.834.563-.814 1.353-1.336 2.237-1.475.199-.033.57-.028.776.01.226.04.367.028.512-.041.179-.085.268-.19.374-.431.093-.215.165-.333.36-.576.234-.29.46-.489.822-.729.413-.27.884-.467 1.352-.561.17-.035.25-.04.569-.04s.398.005.569.04a4.07 4.07 0 0 1 1.914.997c.117.109.398.457.488.602.034.057.095.177.132.267.105.241.195.346.374.43.14.068.286.082.503.045.343-.058.607-.053.943.016 1.144.23 2.14 1.173 2.581 2.437.385 1.108.276 2.267-.296 3.153-.097.15-.193.27-.333.419-.301.322-.301.722-.001 1.053.493.539.801 1.866.708 3.036-.062.772-.26 1.463-.533 1.854a2 2 0 0 1-.224.258.9.9 0 0 0-.194.25c-.054.109-.057.128-.057.293v.178l.148.29c.248.476.38.823.498 1.295.253 1.008.231 2.01-.059 2.581a1 1 0 0 0-.044.098c0 .006.329.009.732.009h.73l.02-.074.036-.134c.019-.076.057-.3.088-.516a9 9 0 0 0 0-1.258c-.11-.875-.295-1.57-.597-2.226-.032-.074-.053-.138-.046-.141a1.4 1.4 0 0 0 .108-.152c.376-.569.607-1.284.724-2.228.031-.26.031-1.378 0-1.628-.083-.645-.182-1.082-.348-1.525a6 6 0 0 0-.329-.7l-.038-.064.131-.194c.402-.604.636-1.262.727-2.04a6.6 6.6 0 0 0-.024-1.358 5.5 5.5 0 0 0-.939-2.339 5.3 5.3 0 0 0-.95-1.02l-.186-.152a.7.7 0 0 1 .023-.208c.208-1.087.201-2.443-.017-3.503-.19-.924-.535-1.658-.98-2.082-.354-.338-.716-.482-1.15-.455-.996.059-1.8 1.205-2.116 3.01a7 7 0 0 0-.097.726c0 .036-.007.066-.015.066a1 1 0 0 1-.149-.078A4.86 4.86 0 0 0 12 3.03c-.832 0-1.687.243-2.456.698a1 1 0 0 1-.148.078c-.008 0-.015-.03-.015-.066a7 7 0 0 0-.097-.725C8.997 1.392 8.337.319 7.46.048a2 2 0 0 0-.585-.041Zm.293 1.402c.248.197.523.759.682 1.388.03.113.06.244.069.292.007.047.026.152.041.233.067.365.098.76.102 1.24l.002.475-.12.175-.118.178h-.278c-.324 0-.646.041-.954.124l-.238.06c-.033.007-.038-.003-.057-.144a8.4 8.4 0 0 1 .016-2.323c.124-.788.413-1.501.696-1.711.067-.05.079-.049.157.013m9.825-.012c.17.126.358.46.498.888.28.854.36 2.028.212 3.145-.019.14-.024.151-.057.144l-.238-.06a3.7 3.7 0 0 0-.954-.124h-.278l-.119-.178-.119-.175.002-.474c.004-.669.066-1.19.214-1.772.157-.623.434-1.185.68-1.382.078-.062.09-.063.159-.012"/></svg></i><span>Ollama</span></a></li>
</ul>
</div>
<div class="hd-tools-group">
<h3>Documentation hosting</h3>
<ul>
<li><a href="salesforce-project-documentation/#publish-anywhere"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 4.6v4.8c0 .9.5 1.6 1.2 1.6h17.7c.6 0 1.2-.7 1.2-1.6V4.6C22 3.7 21.5 3 20.8 3H3.2C2.5 3 2 3.7 2 4.6M10 8V6H9v2zM5 8h2V6H5zm15 1H4V5h16zM2 14.6v4.8c0 .9.5 1.6 1.2 1.6h17.7c.6 0 1.2-.7 1.2-1.6v-4.8c0-.9-.5-1.6-1.2-1.6H3.2c-.7 0-1.2.7-1.2 1.6m8 3.4v-2H9v2zm-5 0h2v-2H5zm15 1H4v-4h16z"/></svg></i><span>Your own servers</span></a></li>
<li><a href="salesforce-project-documentation/#publish-anywhere"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M13 14c-3.36 0-4.46 1.35-4.82 2.24C9.25 16.7 10 17.76 10 19a3 3 0 0 1-3 3 3 3 0 0 1-3-3c0-1.31.83-2.42 2-2.83V7.83A2.99 2.99 0 0 1 4 5a3 3 0 0 1 3-3 3 3 0 0 1 3 3c0 1.31-.83 2.42-2 2.83v5.29c.88-.65 2.16-1.12 4-1.12 2.67 0 3.56-1.34 3.85-2.23A3.01 3.01 0 0 1 14 7a3 3 0 0 1 3-3 3 3 0 0 1 3 3c0 1.34-.88 2.5-2.09 2.86C17.65 11.29 16.68 14 13 14m-6 4a1 1 0 0 0-1 1 1 1 0 0 0 1 1 1 1 0 0 0 1-1 1 1 0 0 0-1-1M7 4a1 1 0 0 0-1 1 1 1 0 0 0 1 1 1 1 0 0 0 1-1 1 1 0 0 0-1-1m10 2a1 1 0 0 0-1 1 1 1 0 0 0 1 1 1 1 0 0 0 1-1 1 1 0 0 0-1-1"/></svg></i><span>GitHub or GitLab Pages</span></a></li>
<li><a href="hardis/doc/mkdocs-to-cf/" style="--hd-logo:#F38020"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M16.509 16.845c.147-.507.09-.971-.155-1.316-.225-.316-.605-.499-1.062-.52l-8.66-.113a.16.16 0 0 1-.133-.07.2.2 0 0 1-.02-.156.24.24 0 0 1 .203-.156l8.736-.113c1.035-.049 2.16-.886 2.554-1.913l.499-1.302a.27.27 0 0 0 .014-.168 5.689 5.689 0 0 0-10.937-.584 2.58 2.58 0 0 0-1.794-.498 2.56 2.56 0 0 0-2.223 3.18A3.634 3.634 0 0 0 0 16.751q.002.264.035.527a.174.174 0 0 0 .17.148h15.98c.091 0 .176-.065.204-.155zm2.757-5.564c-.077 0-.161 0-.239.011-.056 0-.105.042-.127.098l-.337 1.174c-.148.507-.092.971.154 1.317.225.316.605.498 1.062.52l1.844.113c.056 0 .105.026.133.07a.2.2 0 0 1 .021.156.24.24 0 0 1-.204.156l-1.92.112c-1.042.049-2.159.887-2.553 1.914l-.141.358c-.028.072.021.142.099.142h6.597a.174.174 0 0 0 .17-.126c.111-.408.175-.837.175-1.28a4.74 4.74 0 0 0-4.734-4.727"/></svg></i><span>Cloudflare</span></a></li>
<li><a href="hardis/doc/mkdocs-to-confluence/" style="--hd-logo:#1868DB"><i class="hd-logo"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M.87 18.257c-.248.382-.53.875-.763 1.245a.764.764 0 0 0 .255 1.04l4.965 3.054a.764.764 0 0 0 1.058-.26c.199-.332.454-.763.733-1.221 1.967-3.247 3.945-2.853 7.508-1.146l4.957 2.337a.764.764 0 0 0 1.028-.382l2.364-5.346a.764.764 0 0 0-.382-1 600 600 0 0 1-4.965-2.361C10.911 10.97 5.224 11.185.87 18.257M23.131 5.743c.249-.405.531-.875.764-1.25a.764.764 0 0 0-.256-1.034L18.675.404a.764.764 0 0 0-1.058.26 66 66 0 0 1-.734 1.225c-1.966 3.246-3.945 2.85-7.508 1.146L4.437.694a.764.764 0 0 0-1.027.382L1.046 6.422a.764.764 0 0 0 .382 1c1.039.49 3.105 1.467 4.965 2.361 6.698 3.246 12.392 3.029 16.738-4.04"/></svg></i><span>Confluence</span></a></li>
</ul>
</div>
</div>

</div>

<div class="hd-section" id="why" markdown>

<div class="hd-head" markdown>
<div markdown>
<p class="hd-eyebrow">Why teams switch</p>

## The same workflow as a SaaS DevOps platform, without the platform

</div>
</div>

<div class="hd-compare" markdown="0">
<table>
<thead>
<tr><th scope="col"></th><th scope="col">Typical SaaS DevOps platform</th><th scope="col">sfdx-hardis</th></tr>
</thead>
<tbody>
<tr><th scope="row">Price</th><td>250+ EUR per contributor per month</td><td>Free and open source</td></tr>
<tr><th scope="row">Where your metadata goes</th><td>The vendor's cloud</td><td>Your Git platform only</td></tr>
<tr><th scope="row">Security and compliance review</th><td>A new vendor, contract and data processing agreement</td><td>Nothing new: it runs in your CI</td></tr>
<tr><th scope="row">If you stop using it</th><td>The pipeline goes with the subscription</td><td>Plain Git branches and YAML, still yours</td></tr>
<tr><th scope="row">Admins without command line</th><td>Yes</td><td>Yes, from the VS Code extension</td></tr>
<tr><th scope="row">Coding agents</th><td>Depends on the vendor</td><td>170+ commands with --agent, and base skills</td></tr>
<tr><th scope="row">Someone to call</th><td>The vendor's support</td><td>Cloudity, the maintainers</td></tr>
</tbody>
</table>
</div>

</div>

<div class="hd-band" id="course" markdown>
<div class="hd-split" markdown>
<div markdown>
<p class="hd-eyebrow">Free course</p>

## Your first badge on a real pipeline in about 2 hours

<p class="hd-lead">Salesforce DevOps with sfdx-hardis: hands-on labs on free orgs, one click at a time, and a badge per level to share on LinkedIn.</p>

[Start the course](salesforce-devops-training.md){ .hd-more }

</div>
<div class="hd-levels" markdown="0">
<a href="https://sfdx-hardis-training.cloudity.com/" target="_blank" rel="noopener"><img class="off-glb" src="assets/images/training/badge-level-1.svg" alt="sfdx-hardis Contributor Basics badge" loading="lazy"><strong>Level 1</strong><span>Contributor Basics</span></a>
<a href="https://sfdx-hardis-training.cloudity.com/" target="_blank" rel="noopener"><img class="off-glb" src="assets/images/training/badge-level-2.svg" alt="sfdx-hardis Contributor Advanced badge" loading="lazy"><strong>Level 2</strong><span>Contributor Advanced</span></a>
<a href="https://sfdx-hardis-training.cloudity.com/" target="_blank" rel="noopener"><img class="off-glb" src="assets/images/training/badge-level-3.svg" alt="sfdx-hardis Release Manager badge" loading="lazy"><strong>Level 3</strong><span>Release Manager</span></a>
</div>
</div>
</div>

<div class="hd-section" id="faq" markdown>

<div class="hd-head" markdown>
<div markdown>
<p class="hd-eyebrow">FAQ</p>

## Frequently asked questions

</div>
</div>

<div class="hd-faq" markdown>
<div markdown>

<details markdown>
<summary>Is it admin friendly?</summary>

Yes. Admins work in Setup as usual, then publish from the VS Code extension with buttons: no command line, no Git command, no XML to edit. The [free course](salesforce-devops-training.md) starts from zero.

</details>

<details markdown>
<summary>We have another CI/CD tool. Is sfdx-hardis still useful?</summary>

Yes. The [Metadata Retriever](vscode-extension-metadata-retriever.md), the Orgs Manager, the data and files workbenches, [org monitoring](salesforce-monitoring-home.md) and the [documentation](salesforce-project-documentation.md) work without the sfdx-hardis pipeline.

</details>

<details markdown>
<summary>Does it work with coding agents?</summary>

Yes. 170+ commands run without prompts with `--agent`, and base [skills](salesforce-devops-agent-skills.md) teach Claude Code, GitHub Copilot, Codex, Gemini or Cursor to start and publish a User Story. Cloudity Agentic Factory, a separate Cloudity offer coming soon, will take coding agents through the whole delivery of a Salesforce project: business requirements, specifications, implementation, documentation, testing and QA, and go live.

</details>

<details markdown>
<summary>Which Git platforms and CI tools are supported?</summary>

GitHub, GitLab, Azure DevOps and Bitbucket, hosted or self-hosted, and Jenkins. Tickets from Jira, Azure Boards, ServiceNow and Aha!, notifications to Slack, Microsoft Teams, Google Chat and email.

</details>

<details markdown>
<summary>How long does the setup take?</summary>

The VS Code extension [installs](installation.md) in about 15 minutes. A CI/CD project follows a [7 step setup guide](salesforce-devops-setup-home.md), or [Cloudity sets it up with you](salesforce-professional-services.md).

</details>

</div>
<div markdown>

<details markdown>
<summary>Does Cloudity see our metadata or our data?</summary>

No. sfdx-hardis runs only in your CI jobs and on your contributors' computers. There is no sfdx-hardis server. See [Security & Privacy](salesforce-security-privacy.md).

</details>

<details markdown>
<summary>And the AI features?</summary>

They are off until you [set them up](salesforce-ai-setup.md), with the provider you choose: Agentforce, your own LLM account, or none.

</details>

<details markdown>
<summary>Is it really free, for any company size?</summary>

Yes. It is open source under the [AGPL-3.0 license](license.md). You pay only if you want Cloudity's [professional services](salesforce-professional-services.md).

</details>

<details markdown>
<summary>Who maintains it, and for how long?</summary>

[Cloudity and 71 contributors](contributors.md), since 2021. Almost 700 releases since January 2021, several each month.

</details>

<details markdown>
<summary>Who do we call when a release is blocked?</summary>

With a [Cloudity support subscription](salesforce-professional-services.md#support-subscription), the team that builds sfdx-hardis. Without one, [GitHub issues](https://github.com/hardisgroupcom/sfdx-hardis/issues), answered by the maintainers and the community.

</details>

</div>
</div>

</div>

</div>
