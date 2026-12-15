import { ActionsProvider, ActionResult, PrePostCommand, buildActionOutput, ActionParameterDescription } from './actionsProvider.js';
import { uxLog } from '../utils/index.js';
import c from 'chalk';
import { normalizeIdentityPath } from '../utils/deploymentActionIdentityUtils.js';
import { importData, resolveDataWorkspacePath } from '../utils/dataUtils.js';

export class DataAction extends ActionsProvider {
  public getLabel(): string {
    return 'DataAction';
  }

  public getParameterDescriptions(): ActionParameterDescription[] {
    return [
      { name: 'sfdmuProject', path: 'parameters.sfdmuProject', flag: 'sfdmu-project', type: 'string', required: true, description: 'Name or path of the SFDMU workspace to import (scripts/data/<name>)' },
      { name: 'failOnWarning', path: 'parameters.failOnWarning', type: 'boolean', required: false, description: 'Run SFDMU with --failonwarning so the step stops at the first SFDMU warning. When unset, the dataFailOnWarning project key applies' },
    ];
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async checkParameters(cmd: PrePostCommand): Promise<ActionResult | null> {
    const sfdmuProject = (cmd.parameters?.sfdmuProject as string) || '';
    if (!sfdmuProject) {
      uxLog('error', this, c.red(`[DeploymentActions] No sfdmuProject parameter provided for action ${cmd.label}`));
      return { statusCode: 'failed', skippedReason: 'No sfdmuProject parameter provided' };
    }
    const sfdmuProjectPath = await resolveDataWorkspacePath(sfdmuProject);
    if (!sfdmuProjectPath) {
      uxLog('error', this, c.red(`[DeploymentActions] Data workspace ${sfdmuProject} does not exist for action ${cmd.label}`));
      return { statusCode: 'failed', skippedReason: `Data workspace ${sfdmuProject} does not exist` };
    }
    return null;
  }

  // The workspace path is relative to scripts/data, written by hand with either slash
  public getIdentityParameters(cmd: PrePostCommand): Record<string, any> | null {
    return { sfdmuProject: normalizeIdentityPath(cmd.parameters?.sfdmuProject) };
  }

  public async run(cmd: PrePostCommand): Promise<ActionResult> {
    const validity = await this.checkValidityIssues(cmd);
    if (validity) return validity;
    const sfdmuProject = (cmd.parameters?.sfdmuProject as string) || '';
    const sfdmuProjectPath = await resolveDataWorkspacePath(sfdmuProject);
    const importOptions: any = {}
    if (this.customUsernameToUse) {
      importOptions.targetUsername = this.customUsernameToUse;
    }
    importOptions.failOnWarning = cmd.parameters?.failOnWarning;
    try {
      const res = await importData(sfdmuProjectPath!, null, importOptions);
      return { statusCode: 'success', output: buildActionOutput(res) };
    } catch (error) {
      uxLog('error', this, c.red(`[DeploymentActions] Error during data import for action ${cmd.label}: ${error}`));
      return { statusCode: 'failed', output: `Error during data import: ${error}` };
    }
  }
}
