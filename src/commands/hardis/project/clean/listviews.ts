/* jscpd:ignore-start */
import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import { glob } from '../../../../common/utils/globUtils.js';
import * as path from 'path';
import { uxLog } from '../../../../common/utils/index.js';
import { parseXmlFile, writeXmlFile } from '../../../../common/utils/xmlUtils.js';
import { getConfig, setConfig } from '../../../../config/index.js';
import { GLOB_IGNORE_PATTERNS } from '../../../../common/utils/projectUtils.js';
import { t } from '../../../../common/utils/i18n.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class CleanListViews extends SfCommand<any> {
  public static title = 'Replace Mine by Everything in ListViews';

  public static description = `Replace Mine by Everything in ListView, and log the replacements in sfdx-hardis.yml

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:clean:listviews --agent
\`\`\`

In agent mode, all interactive prompts are skipped and default values are used.
`;

  public static examples = ['$ sf hardis:project:clean:listviews',
    '$ sf hardis:project:clean:listviews --agent',];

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
    const { flags } = await this.parse(CleanListViews);
    this.folder = flags.folder || './force-app';
    this.debugMode = flags.debug || false;

    // Delete standard files when necessary
    uxLog("action", this, c.cyan(t('replacingMineByEverythingInListViews')));
    /* jscpd:ignore-end */
    const rootFolder = path.resolve(this.folder);
    const findManagedPattern = rootFolder + `/**/*.listView-meta.xml`;
    const matchingListViews = await glob(findManagedPattern, { cwd: process.cwd(), ignore: GLOB_IGNORE_PATTERNS });
    let counter = 0;
    const config = await getConfig('project');
    let listViewsMine = config.listViewsToSetToMine || [];
    for (const listViewfile of matchingListViews) {
      const listViewXml = await parseXmlFile(listViewfile);
      if (listViewXml.ListView?.filterScope[0] === 'Mine') {
        listViewXml.ListView.filterScope[0] = 'Everything';
        // The file, not the parsed XML, which printed as [object Object]
        uxLog("log", this, c.grey(t('replacedMineByEverythingInListview', { listViewXml: path.relative(process.cwd(), listViewfile).replace(/\\/g, '/') })));
        await writeXmlFile(listViewfile, listViewXml);
        listViewsMine.push(path.relative(process.cwd(), listViewfile).replace(/\\/g, '/'));
        counter++;
      }
    }
    listViewsMine = [...new Set(listViewsMine)]; // Make unique
    // An empty list is not worth a line in the project configuration, and the
    // deployment reads this key to decide whether it has list views to restore
    if (listViewsMine.length > 0) {
      await setConfig('project', { listViewsToSetToMine: listViewsMine });
    }

    // Summary
    const msg = `Replaced ${c.green(c.bold(counter))} Mine by Everything in ListViews`;
    uxLog("action", this, c.cyan(msg));
    // Return an object to be displayed with --json
    return { outputString: msg };
  }
}
