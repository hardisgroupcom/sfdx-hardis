/* jscpd:ignore-start */
import c from 'chalk';
import { SfCommand, Flags, requiredHubFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import { listPoolOrgs, removePoolOrgs } from '../../../../common/utils/poolUtils.js';
import { getConfig } from '../../../../config/index.js';
import { execCommand, uxLog } from '../../../../common/utils/index.js';
import { authenticateWithSfdxUrlStore } from '../../../../common/utils/orgUtils.js';
import { t } from '../../../../common/utils/i18n.js';
import { stringifyWithoutCredentials } from '../../../../common/utils/secretMaskingUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class ScratchPoolReset extends SfCommand<any> {
  public static title = 'Reset scratch org pool';

  public static description = `
## Command Behavior

**Resets the scratch org pool by deleting all existing scratch orgs within it.**

This command provides a way to clear out the entire scratch org pool, effectively starting fresh. This can be useful for:

- **Troubleshooting:** If the pool becomes corrupted or contains problematic scratch orgs.
- **Major Changes:** When there are significant changes to the scratch org definition or initialization process that require all existing orgs to be recreated.
- **Cleanup:** Periodically cleaning up the pool to ensure only the latest and most relevant scratch orgs are available.

Key functionalities:

- **Full Pool Deletion:** Identifies all scratch orgs currently in the pool and initiates their deletion.
- **Dev Hub Integration:** Works with your configured Dev Hub to manage the scratch orgs within the pool.

<details markdown="1">
<summary>Technical explanations</summary>

The command's technical implementation involves:

- **Configuration Loading:** It retrieves the \`poolConfig\` from the project's .sfdx-hardis.yml file to ensure a pool is configured.
- **Pool Storage Interaction:** It uses \`listPoolOrgs\` to retrieve the current list of scratch orgs in the pool and \`removePoolOrgs\` to remove them from the storage. With the \`gitProvider\` storage, the encryption key of the pool is required.
- **Scratch Org Deletion:** It iterates through each scratch org in the retrieved list. For each org, it authenticates to it using \`authenticateWithSfdxUrlStore\` and then executes \`sf org delete scratch\` via \`execCommand\`.
- **Logging:** Provides clear messages about the deletion process and the status of each scratch org.
</details>

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:scratch:pool:reset --agent
\`\`\`

In agent mode, all interactive prompts are skipped and default values are used.

`;

  public static examples = ['$ sf hardis:scratch:pool:reset',
    '$ sf hardis:scratch:pool:reset --agent',];

  // public static args = [{name: 'file'}];

  public static flags: any = {
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    debug: Flags.boolean({
      char: 'd',
      default: false,
      description: messages.getMessage('debugMode'),
    }),
    websocket: Flags.string({
      description: messages.getMessage('websocket'),
    }),
    skipauth: Flags.boolean({
      description: 'Skip authentication check when a default username is required',
    }),
    'target-dev-hub': requiredHubFlagWithDeprecations,
  };

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;

  /* jscpd:ignore-end */
  private debugMode = false;

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(ScratchPoolReset);
    this.debugMode = flags.debug || false;

    // Check pool configuration is defined on project
    const config = await getConfig('project');
    if (config.poolConfig == null) {
      uxLog(
        "warning",
        this,
        c.yellow(t('configFileMustContainPoolConfigProperty')) +
        '\n' +
        c.grey(stringifyWithoutCredentials(config))
      );
      return { outputString: 'Configuration file must contain a poolConfig property' };
    }
    uxLog("action", this, c.cyan(t('resetingScratchOrgPoolOnOrg', { flags: c.green(flags['target-dev-hub'].getUsername()) })));
    uxLog("log", this, c.grey(t('poolConfig') + JSON.stringify(config.poolConfig)));

    // Get the scratch orgs of the pool
    const poolOptions = {
      devHubConn: flags['target-dev-hub'].getConnection(),
      devHubUsername: flags['target-dev-hub'].getUsername(),
    };
    const scratchOrgsToDelete = await listPoolOrgs(poolOptions);

    // Delete existing scratch orgs
    /* jscpd:ignore-start */
    await removePoolOrgs(scratchOrgsToDelete, poolOptions);
    for (const scratchOrgToDelete of scratchOrgsToDelete) {
      // Authenticate to scratch org to delete
      await authenticateWithSfdxUrlStore(scratchOrgToDelete);
      // Delete scratch org
      const deleteCommand = `sf org delete scratch --no-prompt --target-org ${scratchOrgToDelete.scratchOrgUsername}`;
      await execCommand(deleteCommand, this, { fail: false, debug: this.debugMode, output: true });
      uxLog(
        "action",
        this,
        c.cyan(
          t('scratchOrgHasBeenDeleted', { username: c.green(scratchOrgToDelete.scratchOrgUsername), instanceUrl: scratchOrgToDelete?.authFileJson?.result?.instanceUrl })
        )
      );
    }
    /* jscpd:ignore-end */

    return { outputString: 'Reset scratch orgs pool' };
  }
}
