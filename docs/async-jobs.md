# Asynchronous jobs

By default, Hardis waits for a result, even when it submits a Salesforce job asynchronously under the hood. Keep this default for a single blocking CI gate. A local timeout or interruption can leave Salesforce working.

Use **--async** to return control after submission and start work on another org. Hardis leaves no worker behind. The caller schedules each **--resume** invocation. Preparation, network requests, individual actions and final reporting can still take time.

## Run two checks

```sh
sf hardis:project:deploy:start --target-org first --manifest manifest/package.xml --dry-run --async --json
sf hardis:project:deploy:validate --target-org second --manifest manifest/package.xml --async --json
sf hardis:project:deploy:start --target-org first --resume --json
sf hardis:project:deploy:validate --target-org second --resume --json
```

Read `result.deployId`, `result.deployStatus` and `result.done`. Exit zero while pending acknowledges a submission or a status check. Only accept a deployment as successful when `done` and `success` are both true and the command succeeds. A failed, canceled or partially successful deployment fails the command. A pending response leaves the job available for another check.

Preparation and pre-deployment actions still run before submission. Resume reads the exact job on the selected org. When Salesforce finishes, one caller owns the completion event, requested reports, coverage checks, post-deployment processing and PR comment. A failed deployment skips success actions. Only a successful deployment can send a deployment success notification. Hardis can request a final report for source tracking, JUnit or coverage. Use separate report directories for concurrent runs.

## Choose the operation

### Deployment start and validation

[Start](hardis/project/deploy/start.md) deploys unless you pass **--dry-run**. [Validate](hardis/project/deploy/validate.md) always validates. The default submits once, waits and returns the wrapper's outputstring. An expired wait exits with code 69 and gives a resume command. Explicit asynchronous results expose the fields above directly inside result. Update clients that read a nested submission response. A source-tracked start with nothing to deploy can finish successfully without an ID. An empty explicit selection still fails.

For foreground `--json`, check the command exit code first. On success, read the report from `result.outputstring.result` and its job ID from `result.outputstring.result.id`. The wrapper also keeps the serialized response in `result.outputstring.stdout`.

On a terminal Salesforce deployment failure, `result.outputstring` contains diagnostic text. Read `result.deployId`, `result.deployStatus`, `result.done` and `result.success` directly. When present, `result.details.componentFailures` is an array. Submission errors and expired waits may lack these fields. To read an ID across modes, use `result?.deployId ?? result?.outputstring?.result?.id` and handle a missing ID.

#### Collect reports in CI

With `--junit` or `--coverage-formatters`, Start and Validate default to `<reportDirectory>/<digest>/`. The project setting `reportDirectory` defaults to `hardis-report`. The directory name is the 64-character hexadecimal SHA-256 digest of `JSON.stringify([orgId.slice(0, 15), deployId])`, preserving case. The asynchronous JSON result omits the resolved path.

For predictable artifact paths, set `--results-dir` on submission. Give each concurrent job a unique directory. For example, in GitHub Actions with one validation per run attempt, submit once and schedule the resume command separately. Resume reuses the saved report options.

```sh
results="hardis-report/${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
sf hardis:project:deploy:validate --target-org second --metadata-dir package.zip --junit --results-dir "$results" --async --json

# Repeat this check while the job is pending.
sf hardis:project:deploy:validate --target-org second --resume --json
```

Collect `$results/junit/junit.xml` when tests ran. Requested coverage files go under `$results/coverage/`.

Check the command exit code even when `result.done` and `result.success` are both true. For a check-only job submitted with `--metadata-dir`, local report generation can fail on resume after Salesforce has finished. In that case the command exits with code 1 and `result.reportError` describes the local failure. `result.deployStatus` and `result.success` still describe the Salesforce outcome. Fail the CI step and investigate the report error using the existing deployment ID. Do not resubmit the job.

### Standalone Quick Deploy

Submit a successful validation with [Quick Deploy](hardis/project/deploy/quick.md). Save the new deployment ID from `result.outputstring.id`. Use that exact ID on resume, even if foreground polling stopped. Never resubmit the validation to recover a deployment.

```sh
sf hardis:project:deploy:quick --target-org first --job-id "$VALIDATION_ID" --async --json
sf hardis:project:deploy:quick --target-org first --resume --job-id "$DEPLOYMENT_ID" --json
```

Each resume checks once. Repeat while `result.outputstring.done` is false. Keep the same org, user, private state, project and CI context so Hardis can finish coverage, hooks and notifications.

If the project or CI context changes, including in a later CI run, use `--resume` without an ID to check status while keeping the reservation. Even a completed Salesforce report leaves the slot reserved. To release it after a verified terminal result, resume with the exact deployment ID in the changed context. Hardis skips completion actions and exits with an error even if Salesforce succeeded. Reconcile the skipped actions manually.

### Smart Deploy

[Smart Deploy](hardis/project/deploy/smart.md) waits for each job by default. Use **--check --async** for a single validation or **--async** for a deployment, including Quick Deploy. Agent and major branch check modes validate. Repeat those mode flags on resume. Omit manifest, delta and test selection overrides when resuming.

```sh
sf hardis:project:deploy:smart --target-org first --check --async --json
sf hardis:project:deploy:smart --target-org first --resume --job-id "$DEPLOY_ID" --json
```

Always keep the latest returned deployment ID. A real asynchronous deployment requires that ID on resume. Each successful intermediate step in an ordered metadata deployment submits the next package and returns a new ID. Preserve the same clean checkout, temporary files, manifests, configuration and branch overrides. An empty plan can finish immediately. A failed asynchronous Quick Deploy does not fall back to a full deployment.

Use the foreground workflow for data imports, timed steps, configured retries, split action phases, dummy Quick Actions or post actions that read pre-action outputs. Asynchronous real deployments exclude automatic package installation, separate flow deletion steps and deferred destructive changes. Ordered asynchronous plans require distinct metadata manifests without destructive changes. If an interrupted foreground real deployment or individual split step has a saved ID, resume can report its outcome but cannot replay the rest of the plan. Reconcile remaining actions manually.

[Cancel](hardis/project/deploy/cancel.md) requests cancellation of a tracked simulation only. In CI it checks the job owner. Supply **--org-id** and **--job-id** to disambiguate records. Outside recognized CI both are mandatory for an unowned record. The record and native CLI cache must be fresh and match the authenticated target and live check. Resume the original operation to observe the terminal result and release its reservation.

### Package installation

[Install](hardis/package/install.md) normally submits a request and waits for it. Use the native package install report command for a foreground timeout. Explicit **--async --package 04t... --approve** accepts one version and approves requested external sites. Resume on the same org to verify the installed version before saving configuration. An already installed version completes immediately. Finish each installation before starting the next.

### Scratch signup

[Create](hardis/scratch/create.md) normally waits for signup and continues setup. An ordinary pending signup with a saved ID can be checked with the same alias, definition, Dev Hub and options plus **--resume --job-id**. Recovery excludes pool and force-new requests. Explicit **--async** requires **--create-only --skip-hardis-hooks**, an unused alias and an explicit Dev Hub. Repeat those options with **--resume** instead of **--async**. Preserve the native CLI cache. An Active signup still needs authorization and settings deployment. Wait for successful completion before using the org.

### Org initialization

[Initialize](hardis/org/init.md) normally holds the org reservation through all selected steps. Foreground runs cannot be taken over with **--resume**. Explicit **--async** advances at most one step and checks at most one waitFor condition per call. Repeat **--resume** with the same target user and configuration. Allow time between calls for the configured interval. Deadlines continue between invocations. Package steps require pinned versions and AdminsOnly or AllUsers access. Each call can submit or observe one installation. Other actions run synchronously.

For package, signup and initialization jobs read **result.id**, **result.status** and **result.done**. A pending response can omit success or report false. Require a successful command and a completed, successful result before proceeding.

## State and concurrency

The submitting user owns the private state under `~/.sfdx-hardis/jobs`. Start, validate, standalone Quick Deploy, tracked Smart jobs, org initialization and explicit asynchronous package installations share a slot per org across aliases. Foreground Smart deployments can reserve individual steps. Scratch signups use a separate slot per Dev Hub and alias. A checkout lock protects Smart source rewrites through submission. If interrupted, inspect the checkout for unfinished rewrites and preserve the lock.

All writers need the same trusted filesystem with atomic rename, directory creation and hard links. Keep CI environment locks for other runners, different home directories, foreground package installations, gaps between steps and direct Salesforce CLI operations. Separate copies of the state cannot coordinate writers. The simulation cancellation file and the native CLI cache have different lifetimes and do not establish ownership of Hardis completion actions.

Resume with the original command, account, org, working directory, revision, branch and CI context. Keep local changes and deployment configuration unchanged. In GitHub Actions, GitLab CI and Azure Pipelines, clean checkouts on different paths can share the same private state within the same repository, run and ref at the same commit. Only restore state from a trusted producer. Never use a public artifact or a cache writable by an untrusted pull request. Resume can run project commands with the current user's permissions.

## Recover an interruption

**Hardis saved the job ID.** For operations that support resume, follow the instructions above for the original command. A trusted receipt is the job ID Hardis saved for the current reservation. Use `--resume` and include `--job-id` where required. Any ID you supply must match the receipt exactly. If the job is pending or a status query fails, Hardis keeps the reservation. Check the same job again after resolving any query error.

**Submission is uncertain and Hardis has no trusted receipt.** Stop and keep the reservation. Do not resubmit, supply a job ID or delete the lock. Even a matching candidate ID or a successful Salesforce report cannot establish which job belongs to this reservation. Returning to the submitting host cannot restore a missing receipt.

**Unconfirmed Smart Deploy step.** Count the initial deployment as step 1. Stop all runners for the target and keep the reservation. Match the reported step to the ordered manifests in the original run. Compare the submitting user, time, package and outcome in Salesforce Deployment Status with the run logs. A private candidate is only a hint. Its absence does not prove the step was never submitted. Record outstanding actions and escalate discrepancies to the administrator. Do not restart the plan or run completion hooks manually.

**Reconcile manually.** Compare the target org's records with the original command and CI logs. Check the submitting user, time, operation, mode and outcome. For deployments, inspect Deployment Status in the target org. Never assume the latest job is yours. Check which local and remote actions already ran and record any unresolved steps. These checks do not release the reservation or authorize Hardis to run completion actions.

An unknown owner, interrupted action or uncertain completion can also require manual reconciliation. Hardis does not automatically replay interrupted external commands. Reservations do not expire by age. Hardis can reclaim a preparation reservation only when it can verify that the owner stopped before submission.

## Extending the lifecycle

Use `AsyncJob` for commands with a single remote job. Use the first 15 characters of the resolved org ID as the shared resource for org writes. Choose a distinct operation identity and validate the provider's ID format. Pass only non-secret, serializable options. Preparation may update those options. Hardis snapshots them privately before calling the submit function once. The report callback must verify the remote identity and mode, return a normalized status, and perform no completion actions. The completion callback owns the final result. For a local sequence such as initialization, checkpoint step progress and deadlines separately and yield between checks instead of polling inside an action.
