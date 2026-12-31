/* jscpd:ignore-start */
import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import { glob } from '../../../../common/utils/globUtils.js';
import * as path from 'path';
import { uxLog } from '../../../../common/utils/index.js';
import { minimizeProfile } from '../../../../common/utils/profileUtils.js';
import { getConfig } from '../../../../config/index.js';
import { GLOB_IGNORE_PATTERNS } from '../../../../common/utils/projectUtils.js';
import { t } from '../../../../common/utils/i18n.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class CleanMinimizeProfiles extends SfCommand<any> {
  public static title = 'Clean profiles of Permission Set attributes';

  public static description = `
## Command Behavior

**Removes all profile attributes that exist on Permission Sets**

It is a bad practice to define on Profiles elements that can be defined on Permission Sets.

Salesforce will deprecate such capability in Spring 26.

Don't wait for that, and use minimizeProfiles cleaning to automatically remove from Profiles any permission that exists on a Permission Set!

The following XML tags are removed automatically:

- classAccesses
- customMetadataTypeAccesses
- externalDataSourceAccesses
- fieldPermissions
- objectPermissions
- pageAccesses
- userPermissions (except on Admin Profile)

You can override this list by defining a property \`minimizeProfilesNodesToRemove\` in your \`.sfdx-hardis.yml\` config file.

You can also skip profiles using property \`skipMinimizeProfiles\`.

Example:

\`\`\`yaml
skipMinimizeProfiles:
  - MyClient Customer Community Login User
  - MyClientPortail Profile
\`\`\`

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:clean:minimizeprofiles --agent
\`\`\`

In agent mode, all interactive prompts are skipped and default values are used.

`;

  public static examples = ['$ sf hardis:project:clean:minimizeprofiles',
    '$ sf hardis:project:clean:minimizeprofiles --agent',];

  public static flags: any = {
    folder: Flags.string({
      char: 'f',
      default: 'force-app',
      description: 'Root folder',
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

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;

  protected folder: string;
  protected debugMode = false;

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(CleanMinimizeProfiles);
    this.folder = flags.folder || './force-app';
    this.debugMode = flags.debug || false;

    // Delete standard files when necessary
    uxLog("action", this, c.cyan(t('removingProfileAttributesOnPermissionSets')));
    /* jscpd:ignore-end */
    const rootFolder = path.resolve(this.folder);
    const findManagedPattern = rootFolder + `/**/*.profile-meta.xml`;
    const matchingProfileFiles = await glob(findManagedPattern, { cwd: process.cwd(), ignore: GLOB_IGNORE_PATTERNS });
    const config = await getConfig('branch');
    const skipMinimizeProfiles = config.skipMinimizeProfiles || [];
    let counter = 0;
    for (const profileFile of matchingProfileFiles) {
      const profileName = path.basename(profileFile).replace('.profile-meta.xml', '');
      if (skipMinimizeProfiles.includes(profileName)) {
        uxLog("log", this, c.grey(t('skippedAsFoundInSkipminimizeprofilesProperty', { profileName })));
        continue;
      }
      const res = await minimizeProfile(profileFile);
      if (res.updated === true) {
        counter++;
      }
    }

    // Summary
    if (counter > 0) {
      uxLog("warning", this, c.yellow(t('pleaseMakeSureTheAttributesRemovedFrom')));
      globalThis.displayProfilesWarning = true;
    }
    const msg = `Cleaned ${c.green(c.bold(counter))} profiles from attributes existing on Permission Sets`;
    uxLog("action", this, c.cyan(msg));
    // Return an object to be displayed with --json
    return { outputString: msg };
  }
}
