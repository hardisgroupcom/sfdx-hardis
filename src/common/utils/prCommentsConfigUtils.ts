/**
 * Reporting Pull Request comments of sfdx-hardis: the validation and deployment results comments,
 * their Flow diff comments and the comments posted by the installed sf plugins.
 *
 * A project turns them off with `disablePullRequestComments`, or with the
 * SFDX_HARDIS_DISABLE_PULL_REQUEST_COMMENTS env variable, which wins over the config property so a
 * single CI job can be changed without committing a config change.
 *
 * Two reasons to turn them off: Pull Requests that are easier to read without them, and a CI
 * pipeline that splits the deployment into several jobs (pre-deployment actions, deployment,
 * post-deployment actions). Each job builds the results comment from what it did alone, so the
 * last one to run would overwrite the comment of the previous ones with its own partial content.
 *
 * The "Deployment Actions" and "Backpromotes" comments are **not** reporting comments: they store
 * the state of the deployment actions (runOnlyOnceByOrg, manual action checkboxes, retries of a
 * failed action), so they are never turned off by this property.
 */
import { getConfig, getEnvVar } from '../../config/index.js';

export async function arePullRequestCommentsDisabled(): Promise<boolean> {
  const envVarValue = (getEnvVar('SFDX_HARDIS_DISABLE_PULL_REQUEST_COMMENTS') || '').toLowerCase();
  if (['true', '1'].includes(envVarValue)) {
    return true;
  }
  if (['false', '0'].includes(envVarValue)) {
    return false;
  }
  const branchConfig = await getConfig('branch');
  return branchConfig?.disablePullRequestComments === true;
}
