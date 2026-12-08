/**
 * Scope of the deployment actions a job runs, so a CI pipeline can split one deployment into
 * several jobs: pre-deployment actions, deployment, post-deployment actions.
 *
 * `sf hardis:project:deploy:smart` sets it from its flags, and
 * `executePrePostCommands` reads it when it runs a phase.
 *
 * Kept on globalThis, not in a module variable, for the same reason as the major branch check
 * mode: a plugin runs sfdx-hardis code from its own node_modules copy, whose module variables are
 * not the ones of the running sfdx-hardis.
 */
import { SfError } from '@salesforce/core';
import { CONSTANTS, getConfig } from '../../config/index.js';
import { ActionWhen, ActionsProvider, PrePostCommand } from '../actionsProvider/actionsProvider.js';
import { t } from './i18n.js';

export type ActionsPhaseScope =
  // Every action of the phase: what a job that deploys on its own does
  | 'all'
  // No action of the phase at all
  | 'none'
  // Only the actions that change the content of this deployment (remove-packagexml-items): what
  // the deployment job of a split pipeline runs, since those cannot run anywhere else
  | 'deployment-bound-only'
  // Every action except those: what the separate pre-deployment actions job runs
  | 'outside-deployment-only';

declare global {
  // eslint-disable-next-line no-var
  var sfdxHardisActionsPhaseScopes: { 'pre-deploy'?: ActionsPhaseScope; 'post-deploy'?: ActionsPhaseScope } | undefined;
}

/**
 * Splitting a deployment into several jobs is not recommended and not officially supported, so the
 * flags that do it only work once the project opted in with `enableSplitDeploymentJobs: true`.
 * Read from the project config only: the decision belongs to the whole project, and the check runs
 * before --target-branch selects the branch config.
 */
export async function assertSplitDeploymentJobsAllowed(usedFlags: string[]): Promise<void> {
  if (usedFlags.length === 0) {
    return;
  }
  const projectConfig = await getConfig('project');
  if (projectConfig?.enableSplitDeploymentJobs === true) {
    return;
  }
  throw new SfError(
    t('splitDeploymentJobsNotEnabled', {
      flags: usedFlags.map((flag) => `--${flag}`).join(', '),
      docUrl: `${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-config-danger-zone/#split-deployment-jobs`,
    }),
  );
}

export function setActionsPhaseScope(phase: ActionWhen, scope: ActionsPhaseScope): void {
  globalThis.sfdxHardisActionsPhaseScopes = globalThis.sfdxHardisActionsPhaseScopes || {};
  globalThis.sfdxHardisActionsPhaseScopes[phase] = scope;
}

export function getActionsPhaseScope(phase: ActionWhen): ActionsPhaseScope {
  return globalThis.sfdxHardisActionsPhaseScopes?.[phase] || 'all';
}

/**
 * Whether this job is one of several that share a deployment: at least one phase was given a
 * scope other than the default. Such a job does not hold what the actions of the other jobs
 * returned, so it replays the outputs they persisted.
 */
export function isSplitDeploymentJob(): boolean {
  const scopes = globalThis.sfdxHardisActionsPhaseScopes;
  return !!scopes && Object.values(scopes).some((scope) => scope !== undefined && scope !== 'all');
}

/**
 * Split the actions of a phase between the ones this job runs and the ones it leaves to another
 * job of the pipeline. With the default scope, every action is kept.
 */
export async function splitActionsForPhaseScope(
  commands: PrePostCommand[],
  scope: ActionsPhaseScope,
): Promise<{ kept: PrePostCommand[]; leftOut: PrePostCommand[] }> {
  if (scope === 'all') {
    return { kept: commands, leftOut: [] };
  }
  if (scope === 'none') {
    return { kept: [], leftOut: commands };
  }
  const kept: PrePostCommand[] = [];
  const leftOut: PrePostCommand[] = [];
  for (const cmd of commands) {
    const deploymentBound = await isDeploymentBoundAction(cmd);
    const keep = scope === 'deployment-bound-only' ? deploymentBound : !deploymentBound;
    (keep ? kept : leftOut).push(cmd);
  }
  return { kept, leftOut };
}

/** For tests only: a process running several commands must not carry the scopes from one to the next */
export function resetActionsPhaseScopes(): void {
  globalThis.sfdxHardisActionsPhaseScopes = undefined;
}

async function isDeploymentBoundAction(cmd: PrePostCommand): Promise<boolean> {
  const provider = await ActionsProvider.buildActionInstance(cmd, { quiet: true });
  return provider?.requiresDeploymentContext() === true;
}
