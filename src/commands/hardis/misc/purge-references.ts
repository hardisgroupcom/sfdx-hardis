/* jscpd:ignore-start */
import { SfCommand, Flags, requiredOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import fs from '../../../common/utils/fsUtils.js';
import { createSpinner, Spinner } from '../../../common/utils/spinner.js';
import * as path from 'path';

import { execCommand, isCI, uxLog } from '../../../common/utils/index.js';
import { prompts } from '../../../common/utils/prompts.js';
import { MetadataUtils } from '../../../common/metadata-utils/index.js';
import { glob } from '../../../common/utils/globUtils.js';
import { PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS } from '../../../common/utils/projectUtils.js';
import { applyAllReplacementsDefinitions } from '../../../common/utils/xmlUtils.js';
import { t } from '../../../common/utils/i18n.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class PurgeRef extends SfCommand<any> {
  public static title = 'Purge References';

  public static description = `
## Command Behavior

**Purges references to specified strings within your Salesforce metadata files before deployment.**

This command is a powerful, yet dangerous, tool designed to modify your local Salesforce metadata by removing or altering references to specific strings. It's primarily intended for advanced use cases, such as refactoring a custom field's API name (e.g., changing a Master-Detail relationship to a Lookup) where direct string replacement across many files is necessary.

**USE WITH EXTREME CAUTION AND CAREFULLY READ ALL MESSAGES!** Incorrect usage can lead to data loss or metadata corruption.

Key functionalities:

- **Reference String Input:** You can provide a comma-separated list of strings (e.g., \`Affaire__c,MyField__c\`) that you want to find and modify within your metadata.
- **Automatic Related Field Inclusion:** If a custom field API name (ending with \`__c\`) is provided, it automatically includes its relationship name (ending with \`__r\`) in the list of references to purge, ensuring comprehensive cleanup.
- **Source Synchronization Check:** Prompts you to confirm if your local sources are up-to-date with the target org, offering to retrieve metadata if needed.
- **Targeted File Scan:** Scans \`.cls\`, \`.trigger\`, and \`.xml\` files within your SFDX project to identify occurrences of the specified reference strings.
- **Configurable Replacements:** Applies predefined replacement rules based on file type (e.g., Apex classes, XML files) to modify the content where references are found.

<details markdown="1">
<summary>Technical explanations</summary>

The command's technical implementation involves:

- **Interactive Input:** Uses \`prompts\` to get the list of reference strings from the user if not provided via flags.
- **Metadata Retrieval:** If the user indicates that local sources are not up-to-date, it executes \`sf project retrieve start\` to fetch the latest metadata from the target org.
- **File System Scan:** It uses \`glob\` to efficiently find all relevant source files (\`.cls\`, \`.trigger\`, \`.xml\`) within the project's package directories.
- **Content Matching:** Reads the content of each source file and checks for the presence of any of the specified reference strings.

The core utility function for replacements is called \`applyAllReplacementsDefinitions\`. It is responsible for iterating through the identified files and applying the defined replacement rules. These rules are structured to target specific patterns (for example, \`,{{REF}},\` or \`{{REF}}[ |=].+\` in Apex code) and replace them with a desired string (often an empty string or a modified version).

- **Regular Expressions:** The replacement rules heavily rely on regular expressions (\`regex\`) to precisely match and modify the content.
- **User Feedback:** Provides real-time feedback using \`ora\` for spinners and \`uxLog\` for logging messages about the progress and results of the operation.
</details>

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:misc:purge-references --references "Affaire__c,MyField__c" --agent
\`\`\`

In agent mode:
- The \`--references\` flag is **required** (no interactive prompt for reference strings).
- The source retrieval confirmation prompt is skipped (sources are assumed up-to-date).
`;

  public static examples = [
    '$ sf hardis:misc:purge-references',
    '$ sf hardis:misc:purge-references --references "Affaire__c,MyField__c" --agent',
  ];

  public static flags: any = {
    references: Flags.string({
      char: 'r',
      description: 'Comma-separated list of references to find in metadatas',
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
    'target-org': requiredOrgFlagWithDeprecations,
  };

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;

  /* jscpd:ignore-end */
  // The only glob using it is scoped to a package directory, where the repository root folders never sit
  private ignorePatterns: string[] = PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS;
  protected referenceStrings: string[] = [];
  protected referenceStringsLabel: string;
  protected allMatchingSourceFiles: string[] = [];
  protected spinnerCustom: Spinner;

  public async run(): Promise<AnyJson> {
    uxLog("warning", this, c.yellow(c.bold(PurgeRef.description)));
    const { flags } = await this.parse(PurgeRef);
    const agentMode = flags.agent === true;
    // Collect input parameters
    this.referenceStrings = (flags?.references || '').split(',');
    if (this.referenceStrings.length == 1 && this.referenceStrings[0] === '') {
      if (!isCI && !agentMode) {
        const refPromptResult = await prompts({
          type: 'text',
          message: t('pleaseInputCommaSeparatedListOfStrings'),
          description: t('enterReferencesDescription'),
          placeholder: t('exAffaireCustomObject'),
        });
        this.referenceStrings = refPromptResult.value.split(',');
      }
    }
    if (this.referenceStrings.length == 1 && this.referenceStrings[0] === '') {
      throw new SfError(t('purgeReferencesReferencesFlagRequiredInAgentMode'));
    }
    for (const refString of this.referenceStrings) {
      if (refString.endsWith('__c') && !this.referenceStrings.includes(refString.replace('__c', '__r'))) {
        this.referenceStrings.push(refString.replace('__c', '__r'));
      }
    }
    this.referenceStringsLabel = this.referenceStrings.join(',');

    // Retrieve metadatas if necessary
    if (!isCI && !agentMode) {
      const retrieveNeedRes = await prompts({
        type: 'select',
        message: t('localSourcesUpToDatePrompt'),
        description: t('localSourcesSyncDescription'),
        placeholder: t('selectAnOption'),
        choices: [
          { value: true, title: t('localSourcesUpToDate') },
          { value: false, title: t('needToRetrieveMetadatas') },
        ],
      });
      if (retrieveNeedRes.value === false) {
        const metadatas = await MetadataUtils.promptMetadataTypes();
        const metadataArg = metadatas.map((metadataType: any) => metadataType.xmlName).join(' ');
        uxLog("action", this, c.cyan(t('retrievingMetadatasFromOrg')));
        await execCommand(`sf project retrieve start --ignore-conflicts --metadata ${metadataArg}`, this, { fail: true });
      }
    }

    // Find sources that contain references
    this.spinnerCustom = createSpinner({
      text: `Browsing sources to find references to ${this.referenceStringsLabel}...`,
    }).start();
    const packageDirectories = this.project?.getPackageDirectories() || [];
    this.allMatchingSourceFiles = [];
    for (const packageDirectory of packageDirectories) {
      const sourceFiles = await glob('*/**/*.{cls,trigger,xml}', {
        ignore: this.ignorePatterns,
        cwd: packageDirectory.fullPath,
      });
      const matchingSourceFiles = sourceFiles
        .filter((sourceFile) => {
          sourceFile = path.join(packageDirectory.path, sourceFile);
          const fileContent = fs.readFileSync(sourceFile, 'utf8');
          return this.referenceStrings.some((refString) => fileContent.includes(refString));
        })
        .map((sourceFile) => path.join(packageDirectory.path, sourceFile));
      this.allMatchingSourceFiles.push(...matchingSourceFiles);
    }
    this.spinnerCustom.succeed(`Found ${this.allMatchingSourceFiles.length} sources with references`);
    this.allMatchingSourceFiles.sort();
    uxLog("other", this, 'Matching files:\n' + c.grey(this.allMatchingSourceFiles.join('\n')));

    // Handling Apex classes
    await applyAllReplacementsDefinitions(
      this.allMatchingSourceFiles,
      this.referenceStrings,
      this.getAllReplacements()
    );

    return { message: t('commandCompleted') };
  }

  private getAllReplacements() {
    return [
      // Apex
      {
        extensions: ['.cls', '.trigger'],
        label: 'Apex',
        type: 'code',
        replaceMode: ['line'],
        refRegexes: [
          // , REF ,
          { regex: `,{{REF}},`, replace: ',' },
          { regex: `, {{REF}},`, replace: ',' },
          { regex: `,{{REF}} ,`, replace: ',' },
          { regex: `, {{REF}} ,`, replace: ',' },
          // , REF = xxx ,
          { regex: `,{{REF}}[ |=].+\\,`, replace: ',' },
          { regex: `, {{REF}}[ |=].+\\,`, replace: ',' },
          { regex: `,{{REF}}[ |=].+\\, `, replace: ',' },
          { regex: `, {{REF}}[ |=].+\\ ,`, replace: ',' },
          // , REF = xxx )
          { regex: `,{{REF}}[ |=].+\\)`, replace: ')' },
          { regex: `, {{REF}}[ |=].+\\)`, replace: ')' },
          // REF = xxx ,
          { regex: `{{REF}}[ |=].+\\)`, replace: ')' },
        ],
      },
    ];
  }
}
