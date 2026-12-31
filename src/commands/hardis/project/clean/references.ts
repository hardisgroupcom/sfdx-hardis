/* jscpd:ignore-start */
import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import fs from '../../../../common/utils/fsUtils.js';
import * as path from 'path';
import { glob } from '../../../../common/utils/globUtils.js';
import { createTempDir, isCI, removeObjectPropertyLists, uxLog } from '../../../../common/utils/index.js';
import { prompts } from '../../../../common/utils/prompts.js';
import {
  parsePackageXmlFile,
  parseXmlFile,
  writePackageXmlFile,
  writeXmlFile,
} from '../../../../common/utils/xmlUtils.js';
import { getConfig, setConfig } from '../../../../config/index.js';
import { PACKAGE_ROOT_DIR } from '../../../../settings.js';
import { FilterXmlContent } from './filter-xml-content.js';
import LintAccess from '../../lint/access.js';
import CleanEmptyItems from './emptyitems.js';
import CleanFlowPositions from './flowpositions.js';
import CleanListViews from './listviews.js';
import CleanMinimizeProfiles from './minimizeprofiles.js';
import CleanSensitiveMetadatas from './sensitive-metadatas.js';
import CleanSystemDebug from './systemdebug.js';
import { GLOB_IGNORE_PATTERNS } from '../../../../common/utils/projectUtils.js';
import { t } from '../../../../common/utils/i18n.js';

// Every cleaning type that can be requested with --type, on top of "all". Holds one entry per entry of
// allCleaningTypes below, which carries the label and the command class of each: a test checks both lists
// stay in sync, as several cleaning types used to be missing here and were not selectable at all
const CLEANING_TYPES = [
  'autoAddAgentsDeploymentActions',
  'caseentitlement',
  'checkPermissions',
  'dashboards',
  'datadotcom',
  'destructivechanges',
  'emptyItems',
  'entitlement',
  'flowPositions',
  'listViewsMine',
  'localfields',
  'minimizeProfiles',
  'productrequest',
  'replacementRules',
  'sensitiveMetadatas',
  'systemDebug',
  'v60',
];

// A cleaning sub-command, called in the current process. Only its static run() is needed here, and the
// union of the concrete command classes is not assignable to a single one of them, hence this narrow type
type CleaningCommandClass = { run: (argv: string[], config: any) => Promise<any> };

type CleaningType = {
  value: string;
  title: string;
  commandClass?: CleaningCommandClass;
  // The command class loaded only when the cleaning runs, for a cleaning few projects use
  loadCommandClass?: () => Promise<CleaningCommandClass>;
  // Set when the sub-command accepts --flows, so the cleaning can be restricted to a subset of Flows
  scopedByFlows?: boolean;
  // Set when the sub-command accepts --delta-from, so it never deletes a file the next git delta would see as deleted
  scopedByDeltaFrom?: boolean;
};

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class CleanReferences extends SfCommand<any> {
  public static title = 'Clean references in dx sources';

  public static description = `
## Command Behavior

**Removes unwanted references and cleans up metadata within your Salesforce DX project sources.**

This command provides a powerful way to maintain a clean and efficient Salesforce codebase by eliminating unnecessary or problematic metadata. It supports various cleaning types, from removing hardcoded user references in dashboards to minimizing profile attributes.

Key functionalities include:

- **Configurable Cleaning Types:** You can specify a particular cleaning type (e.g., 
- **JSON/XML Configuration:** Cleaning operations can be driven by a JSON configuration file or a 
- **Interactive Selection:** If no cleaning type is specified, the command interactively prompts you to select which references to clean.
- **Persistent Configuration:** You can choose to save your cleaning selections in your project's configuration (\`.sfdx-hardis.yml\`) so they are automatically applied during future Work Save operations.
- **File Deletion:** Beyond just cleaning XML content, it can also delete related files (e.g., custom field files and their translations when a custom field is marked for deletion).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:clean:references --agent --type all
\`\`\`

In agent mode:

- The interactive prompt to select cleaning types is skipped. You must provide \`--type\` or \`--config\`, otherwise the configured \`autoCleanTypes\` are used.
- The prompt to save cleaning selections to permanent configuration is skipped.

<details markdown="1">
<summary>Technical explanations</summary>

The command's technical implementation involves several steps:

- **Configuration Loading:** It reads the project's configuration to determine default cleaning types and user preferences.
- **Cleaning Type Processing:** For each selected cleaning type, it either executes a dedicated sub-command (e.g., 
- **Delta scope:** \`--delta-from\` is passed on to the cleanings that depend on the git delta: \`hardis:work:save\` sends the commit its git delta starts from. \`emptyItems\` never deletes a file that already exists there (the next delta would turn that deletion into a destructive change), and \`autoAddAgentsDeploymentActions\` only handles the agents changed since that commit.
- **Replacement rules:** \`replacementRules\` runs [hardis:project:replacement:apply](https://sfdx-hardis.cloudity.com/hardis/project/replacement/apply/) without \`--commit\`: the caller commits the changed files with the other cleanings.
- **XML Filtering:** For template-based cleanings, it constructs a temporary JSON configuration file based on predefined templates or user-provided 
- **Package.xml Cleanup:** It iterates through 
- **Object Property Removal:** The 
</details>
`;

  public static examples = [
    '$ sf hardis:project:clean:references',
    '$ sf hardis:project:clean:references --type all',
    '$ sf hardis:project:clean:references --config ./cleaning/myconfig.json',
    '$ sf hardis:project:clean:references --config ./somefolder/myDestructivePackage.xml',
    '$ sf hardis:project:clean:references --agent --type all',
  ];

  // public static args = [{name: 'file'}];

  public static flags: any = {
    type: Flags.string({
      char: 't',
      description: 'Cleaning type',
      options: ['all', ...CLEANING_TYPES],
    }),
    config: Flags.string({
      char: 'c',
      description: 'Path to a JSON config file or a destructiveChanges.xml file',
    }),
    flows: Flags.string({
      description: 'Comma-separated list of Flow API names, to restrict Flow cleanings to those Flows',
    }),
    'delta-from': Flags.string({
      description: 'Git commit the next delta starts from, passed to the cleanings that delete files so they keep the files that already exist there',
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
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
  };

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;
  /* jscpd:ignore-end */

  protected debugMode = false;
  protected cleaningTypes: any[] = [];
  protected allCleaningTypes: CleaningType[] = [
    {
      value: 'autoAddAgentsDeploymentActions',
      title: t('cleaningTypeAutoAddAgentsDeploymentActions'),
      loadCommandClass: async () => (await import('./agents-deployment-actions.js')).default,
      scopedByDeltaFrom: true,
    },
    {
      value: 'checkPermissions',
      title: t('cleaningTypeCheckPermissions'),
      commandClass: LintAccess,
    },
    {
      value: 'dashboards',
      title: t('cleaningTypeDashboards'),
    },
    {
      value: 'destructivechanges',
      title: t('cleaningTypeDestructiveChanges'),
    },
    {
      value: 'flowPositions',
      title: t('cleaningTypeFlowPositions'),
      commandClass: CleanFlowPositions,
      scopedByFlows: true,
    },
    {
      value: 'emptyItems',
      title: t('cleaningTypeEmptyItems'),
      commandClass: CleanEmptyItems,
      scopedByDeltaFrom: true,
    },
    {
      value: 'sensitiveMetadatas',
      title: t('cleaningTypeSensitiveMetadatas'),
      commandClass: CleanSensitiveMetadatas,
    },
    {
      value: 'listViewsMine',
      title: t('cleaningTypeListViewsMine'),
      commandClass: CleanListViews,
    },
    {
      value: 'minimizeProfiles',
      title: t('cleaningTypeMinimizeProfiles'),
      commandClass: CleanMinimizeProfiles,
    },
    {
      value: 'caseentitlement',
      title: t('cleaningTypeCaseEntitlement'),
    },
    {
      value: 'datadotcom',
      title: t('cleaningTypeDataDotCom'),
    },
    {
      value: 'entitlement',
      title: t('cleaningTypeEntitlement'),
    },
    {
      value: 'localfields',
      title: t('cleaningTypeLocalFields'),
    },
    {
      value: 'productrequest',
      title: t('cleaningTypeProductRequest'),
    },
    {
      // The replacement rules whose result is the same for every org, written for good. The whole
      // project: a fix applies to every file, not only to the ones of the User Story
      value: 'replacementRules',
      title: t('cleaningTypeReplacementRules'),
      loadCommandClass: async () => (await import('../replacement/apply.js')).default,
    },
    {
      value: 'systemDebug',
      title: t('cleaningTypeSystemDebug'),
      commandClass: CleanSystemDebug,
    },
    {
      value: 'v60',
      title: t('cleaningTypeV60'),
    },
  ];

  protected configFile: string | null;
  // List of Flow API names to restrict Flow cleanings to. null when the caller did not send any scope
  protected flowNames: string[] | null = null;
  // Git commit the next delta starts from. null when the caller did not send it
  protected deltaFrom: string | null = null;
  protected deleteItems: any = {};

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(CleanReferences);
    const agentMode = flags.agent === true;
    this.debugMode = flags.debug || false;
    this.cleaningTypes = flags.type ? [flags.type] : [];
    this.configFile = flags.config || null;
    this.flowNames = flags.flows === undefined ? null : flags.flows.split(',').map((flowName: string) => flowName.trim()).filter((flowName: string) => flowName !== '');
    this.deltaFrom = flags['delta-from'] || null;
    const config = await getConfig('project');

    // Config file sent by user
    if (this.configFile != null) {
      this.cleaningTypes = [this.configFile.trim()];
    } else {
      // Read list of cleanings to perform in references
      if (this.cleaningTypes.length > 0 && this.cleaningTypes[0] === 'all') {
        this.cleaningTypes = config.autoCleanTypes || [];
      }

      // Prompt user cleanings to perform
      if (!isCI && !agentMode && this.cleaningTypes.length === 0) {
        const typesResponse = await prompts({
          type: 'multiselect',
          name: 'value',
          message: c.cyanBright(t('whatReferencesDoYouWantToClean')),
          description: t('selectWhichTypesOfReferenceCleaning'),
          choices: this.allCleaningTypes,
        });
        this.cleaningTypes = typesResponse.value;
      }
    }

    // Prompt user to save choice in configuration
    const autoCleanTypes = config.autoCleanTypes || [];
    const toAdd = this.cleaningTypes.filter((type) => !autoCleanTypes.includes(type));
    if (toAdd.length > 0 && !isCI && !agentMode && flags.type !== 'all') {
      const saveResponse = await prompts({
        type: 'confirm',
        name: 'value',
        default: true,
        message: c.cyanBright(t('doYouWantToSaveCleaningAction')),
        description: t('chooseSaveCleaningTypesFutureWorkSaves'),
      });
      if (saveResponse.value === true) {
        autoCleanTypes.push(...this.cleaningTypes);
        await setConfig('project', {
          autoCleanTypes: [...new Set(autoCleanTypes)],
        });
      }
    }

    // Process cleaning
    for (const cleaningType of this.cleaningTypes) {
      const cleaningTypeObj = this.allCleaningTypes.filter(
        (cleaningTypeObj) => cleaningTypeObj.value === cleaningType
      )[0];
      const commandClass = cleaningTypeObj?.commandClass || (cleaningTypeObj?.loadCommandClass ? await cleaningTypeObj.loadCommandClass() : null);
      if (commandClass) {
        // Command based cleaning. The command is called in the current process, not as a `sf` child
        // process: booting the Salesforce CLI again costs seconds, the cleaning itself milliseconds
        const commandArgs: string[] = [];
        if (this.argv.indexOf('--websocket') > -1) {
          commandArgs.push('--websocket', this.argv[this.argv.indexOf('--websocket') + 1]);
        }
        // Restrict the cleaning to the Flows of the current User Story when the sub-command supports it
        if (this.flowNames !== null && cleaningTypeObj.scopedByFlows) {
          if (this.flowNames.length === 0) {
            uxLog("log", this, c.grey(t('skipCleaningNoChangedFlow', { cleaningType: c.bold(cleaningType) })));
            continue;
          }
          commandArgs.push('--flows', this.flowNames.join(','));
        }
        if (this.deltaFrom !== null && cleaningTypeObj.scopedByDeltaFrom) {
          commandArgs.push('--delta-from', this.deltaFrom);
        }
        uxLog("action", this, c.cyan(t('runCleaningCommand', { cleaningType: c.bold(cleaningType), cleaningTypeObj: cleaningTypeObj.title })));
        await commandClass.run(commandArgs, this.config);
      } else {
        // Template based cleaning
        uxLog("action", this, c.cyan(t('applyCleaningOfReferencesTo', { cleaningType: c.bold(cleaningType), cleaningTypeObj: cleaningTypeObj.title })));
        const filterConfigFile = await this.getFilterConfigFile(cleaningType);
        const packageDirectories = this.project?.getPackageDirectories() || [];
        for (const packageDirectory of packageDirectories) {
          await FilterXmlContent.run(
            ['-c', filterConfigFile, '--inputfolder', packageDirectory.path, '--outputfolder', packageDirectory.path],
            this.config
          );
        }
      }
    }

    // Clean package.xml file from deleted items
    uxLog("log", this, c.grey(`Cleaning package.xml & files from deleted items...`));
    const patternPackageXml = '**/manifest/**/package*.xml';
    const packageXmlFiles = await glob(patternPackageXml, {
      cwd: process.cwd(),
      ignore: GLOB_IGNORE_PATTERNS
    });
    for (const packageXmlFile of packageXmlFiles) {
      const packageXmlContent = await parsePackageXmlFile(packageXmlFile);
      const packageXmlContentStr = JSON.stringify(packageXmlContent);
      const newPackageXmlContent = removeObjectPropertyLists(packageXmlContent, this.deleteItems);
      if (packageXmlContentStr !== JSON.stringify(newPackageXmlContent)) {
        await writePackageXmlFile(packageXmlFile, newPackageXmlContent);
        uxLog("log", this, c.grey('-- cleaned elements from ' + packageXmlFile));
      }
    }

    // Delete files when necessary (in parallel)
    uxLog("log", this, c.grey(`Removing obsolete files...`));
    await Promise.all(
      Object.keys(this.deleteItems).map(async (type) => {
        await this.manageDeleteRelatedFiles(type);
      })
    );

    uxLog("success", this, c.green(t('cleaningComplete')));
    // Return an object to be displayed with --json
    return { outputString: 'Cleaned references from sfdx project' };
  }

  private async getFilterConfigFile(cleaningType) {
    const templateFile = path.join(path.join(PACKAGE_ROOT_DIR, 'defaults/clean', 'template.txt'));
    // Read and complete cleaning template
    let templateContent = await fs.readFile(templateFile, 'utf8');
    if (cleaningType === 'destructivechanges' || cleaningType.endsWith('.xml')) {
      // destructive changes file
      const destructiveChangesFile = cleaningType.endsWith('.xml') ? cleaningType : './manifest/destructiveChanges.xml';
      const destructiveChanges = await parseXmlFile(destructiveChangesFile);
      for (const type of destructiveChanges.Package.types || []) {
        const members = type.members;
        templateContent = templateContent.replace(
          new RegExp(`{{ ${type.name[0]} }}`, 'g'),
          JSON.stringify(members, null, 2)
        );
        this.deleteItems[type.name[0]] = (this.deleteItems[type.name[0]] || []).concat(members);
      }
    } else {
      // Predefined destructive items file
      const filterConfigFileConfigPath = cleaningType.endsWith('.json')
        ? cleaningType
        : path.join(path.join(PACKAGE_ROOT_DIR, 'defaults/clean', cleaningType + '.json'));
      const filterConfigFileConfig = JSON.parse(await fs.readFile(filterConfigFileConfigPath, 'utf8'));
      for (const type of Object.keys(filterConfigFileConfig.items)) {
        templateContent = templateContent.replace(
          new RegExp(`{{ ${type} }}`, 'g'),
          JSON.stringify(filterConfigFileConfig.items[type], null, 2)
        );
        this.deleteItems[type] = (this.deleteItems[type] || []).concat(filterConfigFileConfig.items[type]);
      }
    }
    // Create temporary file
    templateContent = templateContent.replace(/{{ .* }}/gm, '[]');
    const tmpCleanFileName =
      cleaningType.endsWith('.xml') || cleaningType.endsWith('.json') ? path.basename(cleaningType) : cleaningType;
    const filterConfigFile = path.join(await createTempDir(), `clean_${tmpCleanFileName}.json`);
    await fs.writeFile(filterConfigFile, templateContent);
    return filterConfigFile;
  }

  private async manageDeleteRelatedFiles(type) {
    // Custom fields
    if (type === 'CustomField') {
      for (const field of this.deleteItems[type] || []) {
        await this.manageDeleteCustomFieldRelatedFiles(field);
      }
    }
  }

  private async manageDeleteCustomFieldRelatedFiles(field: string) {
    // Remove custom field and customTranslation
    const [obj, fld] = field.split('.');
    const patternField = `**/objects/${obj}/fields/${fld}.field-meta.xml`;
    const patternTranslation = `**/objectTranslations/${obj}-*/${fld}.fieldTranslation-meta.xml`;
    for (const pattern of [patternField, patternTranslation]) {
      const matchFiles = await glob(pattern, { cwd: process.cwd(), ignore: GLOB_IGNORE_PATTERNS });
      for (const removeFile of matchFiles) {
        await fs.remove(removeFile);
        uxLog("log", this, c.grey(t('removedFile', { removeFile })));
      }
    }
    // Remove field in recordTypes
    const patternRecordType = `**/objects/${obj}/recordTypes/*.recordType-meta.xml`;
    const matchFilesPattern = await glob(patternRecordType, {
      cwd: process.cwd(),
      ignore: GLOB_IGNORE_PATTERNS
    });
    for (const recordTypeFile of matchFilesPattern) {
      const recordType = await parseXmlFile(recordTypeFile);
      if (recordType?.RecordType.picklistValues) {
        const updatedPicklistValues = recordType.RecordType.picklistValues.filter((picklistValue) => {
          return picklistValue?.picklist[0] !== fld;
        });
        if (updatedPicklistValues.length !== recordType.RecordType.picklistValues.length) {
          recordType.RecordType.picklistValues = updatedPicklistValues;
          await writeXmlFile(recordTypeFile, recordType);
          uxLog("log", this, c.grey(t('cleanedFileFrom', { recordTypeFile, obj, fld })));
        }
      }
    }
  }
}