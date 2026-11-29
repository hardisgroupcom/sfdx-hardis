/* jscpd:ignore-start */
import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import { uxLog } from '../../../../common/utils/index.js';
import { t } from '../../../../common/utils/i18n.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class SkillsImport extends SfCommand<any> {
  public static title = 'Import Skills';

  public static description = `
## DEPRECATED

**This command is deprecated: it no longer imports anything and always fails.**

Cloudity Agentic Factory, the ready-to-use skills and agents for Salesforce delivery, is now distributed as private plugins of your coding agent. [Contact Cloudity](https://cloudity.com/contact-us/) to get it.

## Command Behavior

**Fails with a message saying that Cloudity Agentic Factory is now distributed as private plugins of your coding agent.**

The command used to clone a git repository holding Claude Code skills, agents and rules, and copy them into the \`.claude/\` folder of the project. Its flags are still accepted, so existing scripts get the message instead of an unknown flag error.

<details markdown="1">
<summary>Technical explanations</summary>

- Logs the deprecation message as an error and sets the exit code to 1.
- Reads no configuration and writes nothing: the \`skillsRepo\` and \`skillsRepoAddOns\` config properties are no longer used.
</details>

### Agent Mode

\`--agent\` is accepted and changes nothing: the command fails the same way, without any prompt.
`;

  public static examples = ['$ sf hardis:project:skills:import', '$ sf hardis:project:skills:import --agent'];

  public static flags: any = {
    repo: Flags.string({
      char: 'r',
      description: 'Deprecated, no longer used',
    }),
    addon: Flags.boolean({
      default: false,
      description: 'Deprecated, no longer used',
    }),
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
  };

  public static requiresProject = false;

  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    await this.parse(SkillsImport);
    uxLog("error", this, c.red(t('skillsImportDeprecatedAgenticFactory')));
    process.exitCode = 1;
    return { outputString: 'This command is deprecated. Cloudity Agentic Factory is now distributed as private plugins of your coding agent.' };
  }
}
