---
title: External tests in a Salesforce CI/CD pipeline
description: With sfdx-hardis, block the merge of a Pull Request until its tests are green in TestZeus, Xray, Azure DevOps Test Plans or any test tool with a command line, and start external tests after each deployment
---

<!-- markdownlint-disable MD013 MD033 -->

## External tests

- [What are external tests?](#what-are-external-tests)
- [Before a deployment](#before-a-deployment)
- [After a deployment](#after-a-deployment)
- [Declare the test tools](#declare-the-test-tools)
- [Where external tests are declared](#where-external-tests-are-declared)
- [Which tests are checked or run](#which-tests-are-checked-or-run)
- [Environment and test user](#environment-and-test-user)
- [Test tools](#test-tools)
- [Feature branches](#feature-branches)
- [Skip an external test](#skip-an-external-test)
- [Where results show](#where-results-show)

---

### What are external tests?

An external test ties a deployment to tests run by a test tool outside Salesforce: end to end tests in TestZeus, manual or automated tests recorded in Xray or Azure DevOps Test Plans, or anything your own command line runs.

- **Before a deployment** (`externalTestsPreDeploy`), an external test checks that the tests are green on the org of the source branch, or runs them there. An external test that does not pass stops the validation of the Pull Request.
- **After a deployment** (`externalTestsPostDeploy`), an external test starts the tests on the org of the target branch. sfdx-hardis does not wait for them: the test tool keeps their results.

The two work together. Example on `integration` -> `uat`:

1. A User Story is merged into `integration`: after the deployment, a post-deployment external test starts the end to end tests of its tickets on the integration org.
2. Later, the Pull Request `integration` -> `uat` is validated: a pre-deployment external test reads those results on the integration org. If a test failed or never ran, the Pull Request cannot be merged.

sfdx-hardis never sends a credential of an org to a test tool: the tool keeps its own access to each org.

### Before a deployment

Pre-deployment external tests run at the start of the validation job, before the deployment actions, then again at the start of the deployment job.

| `mode`            | What the external test does                                                                      |
|-------------------|--------------------------------------------------------------------------------------------------|
| `check` (default) | Reads the latest result of each test on the environment of the source branch org.                |
| `run`             | Starts the tests on that environment and waits for their results (`timeoutMinutes`, default 60). |

A test that failed, never ran on the environment, or is still running does not pass. A result older than `maxAgeDays` counts as never run.

| Job                                                                      | An external test that does not pass                                                             |
|--------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| Validation of a Pull Request                                             | Stops the job: the Pull Request cannot be merged.                                               |
| Validation of a draft Pull Request (draft flag, or "draft" in its title) | Warning only.                                                                                   |
| External test with `allowFailure: true`                                  | Warning only.                                                                                   |
| Deployment after the merge                                               | Warning only: the merge is done, blocking the deployment would leave the org behind its branch. |

With `stopImmediatelyIfFailure: true`, the external tests that come after one that does not pass are not evaluated.

### After a deployment

Post-deployment external tests start their tests once the post-deployment actions are done, after a real deployment only: never after a validation, nor after a failed deployment. They never wait and never block. Use a test tool that can start tests: TestZeus, or the generic command.

### Declare the test tools

The test tools of the project are declared once, in `externalTestProviders` of `config/.sfdx-hardis.yml`. The `provider` of an external test names one of them, by its `id`, or by its `provider` when it has no `id`. An external test whose tool is not declared there is refused.

```yaml
externalTestProviders:
  - provider: testzeus
  - provider: generic
    id: aer
    label: aer
    needsOrg: false
    runCommand: sf aer apex run test --install-aer --test-level RunLocalTests --result-format junit --output-dir aer-results; cp aer-results/test-result.xml "$SFDX_HARDIS_EXTERNAL_TEST_REPORT_FILE"

externalTestsPreDeploy:
  - id: e2e-tickets
    provider: testzeus
  - id: apex-aer
    provider: aer
```

Give a tool an `id` to declare several of the same kind: one generic command per tool it runs (`aer`, `playwright`).

Each entry holds the settings of its tool that are not secret, such as its URLs (see [Test tools](#test-tools)): write them here, where the whole team and every CI/CD job read them. A variable of the same setting still overrides it, for a one-off case. A branch config cannot change this list.

Secrets are never written in this file:

- in CI/CD, they are variables of the pipeline (`TESTZEUS_TOKEN`...);
- in VS Code, click the logo of the tool in the DevOps Pipeline header: the extension asks for them, keeps them in its secret storage, and gives them to the sfdx-hardis commands it runs.

A declared tool is:

- **checked before its external tests**: in a validation or a deployment job, each tool the external tests of the job use is checked once. When it does not accept its settings (a missing or expired token), its external tests stop with one message naming the CI/CD variables to set: blocking in a validation, a warning in a deployment.
- **unknown when it is not connected outside CI/CD**: in VS Code and in a terminal, the external tests of a tool that is not connected say **Unknown**, never failed nor blocking, with how to connect it: click its logo in the DevOps Pipeline header, or set its variables in a terminal.
- **checked on demand** by [hardis:project:connection:check](hardis/project/connection/check.md) (`--type external-tests`), which tests each declared tool with a real call. A project that declares none reports nothing.
- **shown in VS Code**: in the **External tests** tab of the Pipeline Settings with its connection status, as a logo in the DevOps Pipeline header (a spinner turns over it until its connection is known; click it to enter the secrets of the tool, or to disconnect it), and in the External tests tab of a Pull Request window when it is not connected.

![DevOps Pipeline header: the logo of each test tool, greyed when it is not connected, and a generic command with the name of the tool it runs](assets/images/external-test-tools-header.png)

### Where external tests are declared

External tests are declared at three levels, and they add up:

| Level        | File                                                                                                                                 |
|--------------|--------------------------------------------------------------------------------------------------------------------------------------|
| Project      | `config/.sfdx-hardis.yml`                                                                                                            |
| Branch       | `config/branches/.sfdx-hardis.<branch>.yml`: external tests for deployments to that branch                                           |
| Pull Request | `scripts/actions/.sfdx-hardis.<PR>.yml` (the file of the deployment actions of the Pull Request), or a YAML block of its description |

A deployment uses the external tests of the project, of its target branch, and of every Pull Request it carries. Each external test `id` must be unique across the three levels. `includeTargetBranches` and `excludeTargetBranches` limit an external test to some target branches, as for deployment actions.

```yaml
# config/.sfdx-hardis.yml
externalTestsPreDeploy:
  - id: e2e-tickets
    label: End to end tests of the tickets
    provider: testzeus
    mode: check
    scope: tickets
    maxAgeDays: 7
    excludeTargetBranches: [integration]
externalTestsPostDeploy:
  - id: e2e-after-deploy
    label: End to end tests of the tickets
    provider: testzeus
    scope: tickets
```

```yaml
# scripts/actions/.sfdx-hardis.123.yml
externalTestsPreDeploy:
  - id: pr-123-regression
    label: Regression suite impacted by this change
    provider: testzeus
    scope: suites
    suites: [quote_regression]
```

All properties are described in the [configuration reference](schema/sfdx-hardis-json-schema-parameters.html).

In VS Code, the project and branch external tests are edited in the **External tests** tab of the [Pipeline Settings](vscode-extension-pipeline-settings.md), and the external tests of a Pull Request in the **External tests** tab of its window.

![External tests tab of the Pipeline Settings](assets/images/external-tests-settings.png)

### Which tests are checked or run

| `scope`             | Tests                                                                                                                                                                                              |
|---------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `tickets` (default) | The tests linked to the tickets of the Pull Requests of the deployment, as sfdx-hardis finds them for the Pull Request comment and the release notes. `tickets` replaces them with a written list. |
| `suites`            | The test suites listed in `suites`.                                                                                                                                                                |

How each tool links a test to a ticket is described in [Test tools](#test-tools). A ticket without any linked test is reported in the comment; with `requireTestsPerTicket: true`, it makes the external test fail.

### Environment and test user

Each external test works on one environment of its test tool: the org of the source branch before a deployment, the org of the target branch after it.

- The environment is the `externalTestEnvironment` written in the branch config of that org, or the `environment` of the external test. By default, `<projectName>_<branch>` (for example `helios_uat`), so several projects can share one account of a test tool. With no `projectName` in the project config, the branch name. TestZeus names only hold lowercase letters, digits and underscores: the default name is written that way (`Helios-CRM` and `release/uat` give `helios_crm_release_uat`).
- `externalTestUsername` names the user the tests should run as. It is a plain value given to the tool, which keeps the credentials. It can be written in the project config, a branch config, a Pull Request config (for the external tests of that Pull Request) or an external test. By default, the `targetUsername` of the org.

```yaml
# config/branches/.sfdx-hardis.integration.yml
externalTestEnvironment: integration_env
externalTestUsername: qa.user@acme.com.integration
```

### Test tools

| `provider`     | Check | Run | Settings                                                                                                                       |
|----------------|-------|-----|--------------------------------------------------------------------------------------------------------------------------------|
| `testzeus`     | Yes   | Yes | `TESTZEUS_EMAIL` and `TESTZEUS_PASSWORD`, or `TESTZEUS_TOKEN`. In `externalTestProviders`: `baseUrl`, `appUrl`                 |
| `generic`      | Yes   | Yes | The commands of the external test                                                                                              |
| `xray`         | Yes   | No  | `XRAY_CLIENT_ID`, `XRAY_CLIENT_SECRET`, and `JIRA_HOST` for the links. In `externalTestProviders`: `region` (or `XRAY_REGION`) |
| `azure-devops` | Yes   | No  | The Azure DevOps token used for the Azure Boards tickets                                                                       |

#### TestZeus

[TestZeus](https://testzeus.com/) runs end to end tests against a Salesforce org.

- The tests of a ticket are the tests carrying a tag whose name or value is the ticket key (for example `PROJ-123`).
- A suite is a TestZeus test suite, by name or id.
- The environment is a TestZeus environment, by name or id, linked to the Salesforce connection of the org.
- To give `externalTestUsername` to a test suite, name its input in `parameters.usernameInput`.
- Sign in with `TESTZEUS_EMAIL` and `TESTZEUS_PASSWORD`, or with `TESTZEUS_TOKEN`, which wins when both are set. TestZeus gives no API token yet: its token is the one of a signed-in session, which expires. In CI/CD they are variables of the pipeline; in VS Code, click the TestZeus logo of the DevOps Pipeline header to enter them.
- `baseUrl` (API, default `https://pb.prod.testzeus.app`) and `appUrl` (application, for the links to the runs, default `https://prod.testzeus.app`) are settings of its declaration in `externalTestProviders`. `TESTZEUS_BASE_URL` and `TESTZEUS_APP_URL` override them.

TestZeus signs in to the org with its own managed package and certificate: no password and no session of the org leaves Salesforce. Once per org:

1. In TestZeus, **Integrations** > **Connect** > **Salesforce & Agentforce**: give the My Domain URL of the org and the username the tests run as. TestZeus then lists the steps to do in Salesforce:
    - trust its source IP addresses (Network Access, or the Login IP Ranges of the user);
    - install the TestZeus package, for admins only;
    - create a permission set, assign it to that user, and pre-authorize it on the TestZeus external client app;
    - on the policies of that app: refresh token valid until revoked, IP restrictions relaxed.
2. Choose **Verified, I have changed the settings**: the connection becomes **Active**.
3. In **Environments** > **New Environment** > **Browser**, name the environment `<projectName>_<branch>` in lowercase (for example `helios_uat`), or the `externalTestEnvironment` of the branch, and select that connection as **User Integration**.

#### Generic command

Any test tool with a command line. Its entry in `externalTestProviders` gives the commands, sfdx-hardis runs them in the CI job for each of its external tests:

- `checkCommand`: prints the latest results (mode `check`).
- `runCommand`: runs the tests (mode `run`), or starts them (post-deployment external tests).
- `needsOrg`: `false` when the tests run on the sources, without an org. See [Feature branches](#feature-branches).
- `label`: the name of the tool the commands run (`aer`): VS Code, the logs and the Pull Request comments show it instead of "Generic command".
- `id`: what its external tests name in their `provider`, so a project can declare one generic command per tool.

What changes from one external test to another (its suites, its tickets, its environment) reaches the commands in the variables below.

The command receives the pipeline variables (`SFDX_HARDIS_*`) and `SFDX_HARDIS_EXTERNAL_TEST_ID`, `SFDX_HARDIS_EXTERNAL_TEST_WHEN`, `SFDX_HARDIS_EXTERNAL_TEST_MODE`, `SFDX_HARDIS_EXTERNAL_TEST_TICKETS`, `SFDX_HARDIS_EXTERNAL_TEST_SUITES`, `SFDX_HARDIS_EXTERNAL_TEST_ENVIRONMENT`, `SFDX_HARDIS_EXTERNAL_TEST_BRANCH`, `SFDX_HARDIS_EXTERNAL_TEST_ORG_URL`, `SFDX_HARDIS_EXTERNAL_TEST_USERNAME`, `SFDX_HARDIS_EXTERNAL_TEST_MAX_AGE_DAYS` and `SFDX_HARDIS_EXTERNAL_TEST_REPORT_FILE`. sfdx-hardis reads its result, first found wins:

1. A [CTRF](https://ctrf.io/) JSON or JUnit XML report written to `$SFDX_HARDIS_EXTERNAL_TEST_REPORT_FILE`.
2. A JSON object on the last line of its output: `{ "status": "passed", "runs": [{ "id": "...", "url": "..." }], "tests": [{ "name": "...", "status": "passed", "ticket": "PROJ-123", "url": "..." }] }`.
3. Its exit code: 0 passed, anything else failed.

Example with [aer](https://aertest.com/), which runs Apex tests locally, without an org (it needs `AER_LICENSE_KEY` in the CI job, and the plugin `sf plugins install @octoberswimmer/aer-sf-plugin`):

```yaml
externalTestProviders:
  - provider: generic
    id: aer
    label: aer
    needsOrg: false
    runCommand: sf aer apex run test --install-aer --test-level RunLocalTests --result-format junit --output-dir aer-results; cp aer-results/test-result.xml "$SFDX_HARDIS_EXTERNAL_TEST_REPORT_FILE"

externalTestsPreDeploy:
  - id: apex-local
    label: Apex tests (aer)
    provider: aer
    mode: run
    scope: suites
    suites: [all]
```

#### Xray

Xray stores test results but does not run tests: pre-deployment external tests in mode `check` only.

- The tests of a ticket are the Xray tests covering that Jira issue.
- A suite is the key of a Test Plan or of a Test Set.
- The environment is an Xray Test Environment: only the runs of test executions carrying it count.

#### Azure DevOps Test Plans

Azure DevOps Test Plans stores test results: pre-deployment external tests in mode `check` only.

- The tests of a ticket are the test cases linked to its work item ("Tested By").
- A suite is written `<planId>/<suiteId>`.
- The environment is a test configuration name: only the test points of that configuration count.

### Feature branches

A feature branch Pull Request has no org where its change is deployed. Before its deployment:

- external tests in mode `check` do not apply;
- external tests in mode `run` only apply when their tests run on the sources (`parameters.needsOrg: false` of the generic command, such as aer).

### Skip an external test

| How                                                                     | Skips                                    |
|-------------------------------------------------------------------------|------------------------------------------|
| `SKIP_EXTERNAL_TESTS` in the Pull Request description                   | Every external test of its deployments   |
| `SKIP_EXTERNAL_TEST:<id>` in the Pull Request description               | That external test                       |
| CI/CD variable `SKIP_EXTERNAL_TESTS=true`                               | Every external test                      |
| CI/CD variable `SKIP_EXTERNAL_TESTS=<id1>,<id2>`                        | These external tests                     |
| CI/CD variable `SKIP_EXTERNAL_TESTS_<branch>` (`true` or a list of ids) | The same, for deployments to that branch |

A keyword inside an HTML comment or a code block of the description does not count. A promotion Pull Request does not inherit the keywords of the User Stories it carries.

### Where results show

- **Pull Request comment**: an "External tests" row in the table of checks, and the list of the external tests with their results, links to the runs and the tests that did not pass.

    ![Deployment comment with its external tests: a pre-deployment external test that did not pass only warns, the post-deployment tests are started](assets/images/external-tests-pr-comment-deployment.webp)

- **Deployment notification** (Slack, Microsoft Teams, email): the results of the external tests, with links. A pre-deployment external test that did not pass turns the notification into a warning.
- **VS Code**: the **External tests** tab of the Pull Request window shows the latest results and runs an external test on demand, and the DevOps Pipeline shows their status on the Pull Requests and the branches. Click the status of a branch to see its results in the **External tests** tab of its window.

    ![External tests tab of the Pull Request window: a blocking external test, the test that did not pass, and a Run button for each external test](assets/images/screenshot-pr-external-tests.jpg)

- **Commands**: [hardis:project:external-test:list](hardis/project/external-test/list.md), [hardis:project:external-test:check](hardis/project/external-test/check.md) and [hardis:project:external-test:run](hardis/project/external-test/run.md).

The External tests tab, the DevOps Pipeline status and `external-test:check` only read the latest results: they never start a test. An external test whose results only come from running its tests (a generic command with no `checkCommand`, like aer) shows as skipped there. Use **Run** to run it.

From the window of a branch, **Run** is offered for the pre-deployment external tests whose tests run on the sources, such as aer: the branch is their source. Check out the branch first, its sources are the working copy (`sf hardis:project:external-test:run --branch <branch> --id <id>`).

### Where results are kept

Each Pull Request with external tests gets an **External tests** comment, like the one of its [deployment actions](salesforce-devops-work-on-user-story-deployment-actions.md). It shows the latest result of each external test in each org: one row per external test and phase, one column per org.

Under the table, each result lists what the test tool ran and returned: its runs, then every test with its status, its suite or ticket, a link to its run, how long it took and when it finished. The tests that did not pass come first. A suite lists the tests it ran.

- **Who writes it**: the validation and deployment jobs, [hardis:project:external-test:check](hardis/project/external-test/check.md) and [hardis:project:external-test:run](hardis/project/external-test/run.md) on a Pull Request (the External tests tab of VS Code too), and the release notes.
- **Where a result goes**: an external test declared in a Pull Request is kept on that Pull Request. A project or branch external test is kept on the Pull Request of the job.
- **Started runs**: a deployment only starts its post-deployment tests. Their result says "started" until it is read again from the tool, by the check command, by the next validation from that org (for example the validation of the integration to uat Pull Request), or by the release notes. The final result then replaces it.
- **Size**: when the comment would be too long for the git provider, the passed tests of the oldest results are left out first. The counts and the tests that did not pass always stay.

The [release notes](hardis/doc/release-notes.md) read these comments: they show the latest result of each external test on the target org, with every test of its run, and an **External Test Results** tab in Excel. A release whose Pull Requests have no External tests comment shows "No results recorded".
