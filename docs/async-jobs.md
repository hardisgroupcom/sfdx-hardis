# Salesforce jobs and recovery

Run one Hardis process per target org. Smart Deploy, Start, Validate and Quick Deploy still wait by default. A caller that runs these commands sequentially still waits for each one. In parallel processes, temporary Smart replacement rules and Quick Actions are restored after submission, before the remote wait. Split deployments and their actions run in order. Use separate report directories and isolate checkouts when plugins, preparation scripts or other tools also modify project files.

Hardis prints the deployment ID and target. After a timeout or disconnection, check that exact job without repeating the deployment.

```sh
sf project deploy report --job-id "$DEPLOYMENT_ID" --target-org "$USERNAME"
```

For Quick Deploy, use the new deployment ID, not the validation ID. For a real source-tracked deployment, use `sf project deploy resume --job-id "$DEPLOYMENT_ID"` with the original CLI cache after verifying the cached target. A report or resume does not run Hardis actions. Check the Salesforce outcome, source tracking, reports and outstanding actions before continuing. Never repeat a submission just because the local wait ended.

Start, Validate and Quick Deploy still accept `--async`. The returned `result.outputstring.result.id` identifies a submitted job. Submission alone does not imply success. These calls skip completion events, post-actions and notifications. The next deployment can reuse the org once Salesforce confirms the submitted job has finished.

## Interrupted commands

Foreground commands reserve the resolved org ID under `~/.sfdx-hardis/deployments` through post-actions. A stopped owner can leave a directory with a job ID or a submission marker. When the job is unknown, compare the target, time, user and operation with Deployment Status before doing anything else. Keep the reservation until an administrator verifies the owner has stopped, the remote job has ended and any partial actions have been reconciled. Only then remove that specific reservation. If `.cache/sfdx-hardis/packaging` remains, check the host and process in `owner.json`. Verify that the owner and its packaging children have stopped before clearing the lock. Preserve all temporary backups. The next deployment restores outstanding files under the checkout lock and stops if restoration is incomplete. Use CI environment locks across runners with separate home directories.

For an interrupted scratch signup use the printed `sf org resume scratch --job-id` command with the original Dev Hub cache. For an interrupted package installation use `sf package install report --request-id` with the original target org. Check the resulting scratch username or installed version before continuing initialization.
