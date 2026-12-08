import { Flags, SfCommand, optionalOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { AnyJson } from '@salesforce/ts-types';
import { Messages } from '@salesforce/core';
import c from 'chalk';
import { isCI, uxLog } from '../../../common/utils/index.js';
import { prompts } from '../../../common/utils/prompts.js';
import { WebSocketClient } from '../../../common/websocketClient.js';
import { listOrgSObjects } from '../../../common/utils/orgUtils.js';
import { t } from '../../../common/utils/i18n.js';
import type { CommandReport } from '../../../common/docBuilder/commandScreenshots.js';
import {
  collectDataCloudDictionaries,
  collectObjectDictionary,
  fetchDataCloudRelationships,
  fetchRecordTypes,
  fetchValidationRules,
  getDataCloudEntityType,
  hasLocalCustomizations,
  listDataCloudObjectNamesForPrompt,
  ObjectDataDictionary,
  writeDataDictionaryReports,
} from '../../../common/utils/dataDictionaryUtils.js';
import {
  collectSourceDataDictionary,
  listSourceObjectNames,
} from '../../../common/utils/dataDictionarySourceUtils.js';
import {
  buildDataDictionaryChangeLog,
  CHANGE_LOG_SHEET_NAME,
  CHANGE_LOG_SUMMARY_SHEET_NAME,
  DEFAULT_CHANGE_LOG_TAG_PATTERN,
  findLatestTagMatching,
  refExists,
  withGitWorktree,
} from '../../../common/utils/dataDictionaryDiffUtils.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages("sfdx-hardis", "org");

export default class HardisDocDataDictionary extends SfCommand<any> {
  public static description = `
## Command Behavior

**Generates an Excel (.xlsx) data dictionary for one or more Salesforce objects, read live from the target org or from the metadata files of the repository, including Data Cloud (Data 360) Data Model Objects and Data Lake Objects.**

This command describes the selected objects and exports their definitions into a single multi-sheet workbook, useful for documentation, audits, and onboarding.

The \`Index\` sheet lists every documented object with its field, validation rule and record type counts, and links to each object sheet.

![Data dictionary index sheet](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-data-dictionary-index.png)

Each object sheet details its fields (type, required, unique, reference target, picklist values, and more).

![Data dictionary object fields sheet](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/screenshot-data-dictionary-fields.png)

- **Target Org:** Use \`--target-org\` to pick the org connection context.
- **Source mode:** Use \`--source\` to read the objects from the \`*.object-meta.xml\`, \`*.field-meta.xml\`, \`*.validationRule-meta.xml\` and \`*.recordType-meta.xml\` files of the package directories, with no org and no authentication. Picklists pointing to a Global Value Set or a Standard Value Set of the repository are resolved, and the \`Name\` of a custom object is read from its \`nameField\`. Standard fields that were never retrieved into the repository are absent, which is the trade-off of this mode. Without \`--objects\`, every object of the repository is documented.
- **Change log:** In source mode, \`--base-ref\` compares the documented dictionary with the one of a past git ref (a tag, a branch or a commit) and adds the \`Change Log\` and \`Change Log Summary\` sheets. \`--auto-base\` picks the most recent tag matching \`--tag-pattern\` (\`v*.*.0\` by default) instead. \`--head-ref\` documents a ref instead of the working tree.
- **Release versioning:** Set \`releaseVersioningDataDictionary: true\` in the config to attach the workbook to the Release of every production version, with its change log since the previous version. See [Release versioning](https://sfdx-hardis.cloudity.com/salesforce-ci-cd-release-versioning/).
- **Object selection:** Provide one or more API names via \`--objects\` (comma-separated, e.g. \`Account,Contact,MyObject__c\`). If omitted in interactive mode, a prompt lists available objects.
- **Data Cloud objects:** Data Model Objects (\`__dlm\`) and Data Lake Objects (\`__dll\`) can be listed in \`--objects\` like any other object. Use \`--datacloud\` to document every Data Model Object and Data Lake Object the org lists. In interactive mode, the prompt also lists them when Data Cloud is enabled.
- **Customized objects only:** Use \`--customizedonly\` to exclude objects that have no local customizations. This drops standard objects without custom fields and managed package objects without local custom fields, while keeping local custom objects and any object that has at least one local custom field. In interactive mode, a prompt offers the same filter.
- **Workbook structure:** One \`Index\` sheet listing the objects, one fields sheet per object, plus consolidated \`Validation Rules\` and \`Record Types\` sheets. When Data Cloud objects are documented, the \`Index\` sheet also shows their object type, category and relationship count, and a \`Data Cloud Relationships\` sheet lists the relationships of the Data Model Objects (from and to object, field and object type, cardinality, status, origin), including relationships to CRM objects on either side.
- **Navigation:** The \`Index\` sheet links to each object, Validation Rules and Record Types sheet, and every other sheet has a "Back to Index" link below its data.
- **Fields detail:** API name, label, type, required, unique, external id, length/precision, reference target, picklist values, default value, formula, help text, description, and custom flag. Fields are sorted alphabetically by API name.
- **Data Cloud fields detail:** API name, label, type, data type, primary key, key qualifier, and custom flag.
- **Output:** The XLSX is generated alongside the intermediate CSV files in the report directory. Use \`--outputfile\` to force the consolidated report path.

<details markdown="1">
<summary>Technical explanations</summary>

- **Fields:** Retrieved with \`connection.describe(objectName)\`, then sorted alphabetically by API name. Field types are mapped to their Salesforce names (e.g. \`reference\` becomes \`Lookup\` or \`MasterDetail\`, \`int\`/\`double\` become \`Number\`), and formula / roll-up summary fields are tagged. Required is derived from \`nillable === false\`; picklist values are the active values, capped at 50 with an overflow note.
- **Validation Rules:** Retrieved via the Metadata API (\`metadata.list\` then \`metadata.read\` in batches of 10) to include the error condition formula, which is not exposed by describe.
- **Record Types:** Retrieved with a single SOQL query on \`RecordType\` filtered by \`SobjectType\`.
- **Data Cloud objects:** Data Model Objects and Data Lake Objects are not in \`EntityDefinition\`, and their describe shows relationships as generated reference fields and primary keys as optional. They are read from \`ssot/metadata\` instead, one call per object type, which returns the field types, primary keys and key qualifiers. This listing only contains the objects the org uses: a standard Data Model Object that nothing is mapped to is reported as not found.
- **Data Cloud relationships:** Retrieved for each documented Data Model Object with \`ssot/data-model-objects/<name>/relationships\`, which returns both directions with their status and includes relationships to CRM objects. That response also contains the standard relationships the org never activated (origin \`Standard\`, status \`INACTIVE\`): they are left out. A relationship listed by two documented objects appears once.
- **Reporting:** Each sheet is first written as a CSV, then consolidated into one XLSX via \`createXlsxFromCsvFiles\`, with explicit worksheet names.
- **Resilience:** Objects that cannot be described, Data Cloud objects the org does not list, and validation rule / record type / Data Cloud relationship retrieval failures are logged as warnings and skipped without aborting the run. On an org without Data Cloud, \`--datacloud\` only logs a warning.
- **Source mode:** The package directories come from \`sfdx-project.json\` (\`force-app\` when it cannot be read), and every \`objects\` folder below them is read. XML is parsed with \`fast-xml-parser\` and every value is kept as text, so a reformatted file produces no change in the change log. A field file that is not valid XML is a warning and is skipped. The columns are the same as in org mode, so a workbook of either mode reads the same way. Data Cloud objects have no source representation and are only available in org mode.
- **Change log:** The base ref is materialized in a temporary detached \`git worktree\`, parsed into the same model, then compared in memory: the diff is semantic, never textual. A field present on one side only is one \`ADDED\` or \`REMOVED\` row, a field whose attributes changed is one \`MODIFIED\` row per attribute, and a renamed field reads as a removal plus an addition. The \`Change Log Summary\` sheet counts the fields, not the rows: a field changed on three attributes counts once. With \`--customizedonly\`, an object is compared when it has local customizations on either side, with all its fields on both sides: the first custom field of a standard object is one \`ADDED\` row, not its whole field list. A shallow clone cannot reach an older tag, so the job needs the full history (\`GIT_DEPTH: 0\` on GitLab, \`fetch-depth: 0\` on GitHub Actions).
</details>

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:doc:data-dictionary --agent --objects Account,Contact
\`\`\`

In agent mode:
- The \`--objects\` flag or the \`--datacloud\` flag is **required** in org mode (no interactive prompt for object selection).
- In source mode (\`--source\`), \`--objects\` is optional: every object of the repository is documented when it is omitted.
- No other prompt is displayed; the workbook is generated directly.
- Pass \`--customizedonly\` to restrict the workbook to objects that have local customizations (the prompt is skipped).
`;

  public static reports: CommandReport[] = [
    {
      file: 'data-dictionary',
      title: 'Data dictionary',
      description: 'One Excel workbook with an index sheet (one row per object), one sheet per object listing its fields, and sheets for the validation rules, record types, Data Cloud relationships and, when a git ref is compared, the change log and its summary; each sheet is also written as a CSV file.',
    },
  ];

  public static examples = [
    '$ sf hardis:doc:data-dictionary',
    '$ sf hardis:doc:data-dictionary --objects Account,Contact',
    '$ sf hardis:doc:data-dictionary --target-org myOrgAlias --objects CustomObject__c',
    '$ sf hardis:doc:data-dictionary --customizedonly',
    '$ sf hardis:doc:data-dictionary --agent --objects Account,Contact --customizedonly',
    '$ sf hardis:doc:data-dictionary --objects Account,ssot__Individual__dlm,Crm_Contact__dll',
    '$ sf hardis:doc:data-dictionary --agent --datacloud',
    '$ sf hardis:doc:data-dictionary --source',
    '$ sf hardis:doc:data-dictionary --source --objects Contract__c,Installation__c',
    '$ sf hardis:doc:data-dictionary --source --base-ref v1.4.0 --head-ref v1.5.0',
    '$ sf hardis:doc:data-dictionary --source --auto-base',
    '$ sf hardis:doc:data-dictionary --agent --source --base-ref origin/main --head-ref origin/integration',
  ];

  public static flags: any = {
    'target-org': optionalOrgFlagWithDeprecations,
    source: Flags.boolean({
      char: 's',
      default: false,
      description:
        'Read the objects from the source-format metadata of the repository instead of an org. No org connection is needed, and standard fields that were never retrieved are absent',
    }),
    'base-ref': Flags.string({
      description:
        'Git ref (tag, branch or commit) the documented dictionary is compared with. Adds the Change Log and Change Log Summary sheets',
    }),
    'head-ref': Flags.string({
      description:
        'Git ref to document instead of the working tree, in source mode. Used as the compared version of the change log',
    }),
    'auto-base': Flags.boolean({
      default: false,
      description:
        'Use the most recent tag matching --tag-pattern as the base ref of the change log, instead of passing --base-ref',
    }),
    'tag-pattern': Flags.string({
      default: DEFAULT_CHANGE_LOG_TAG_PATTERN,
      description: 'Tag pattern --auto-base looks for (glob, e.g. v*.*.0 to only match release tags)',
    }),
    objects: Flags.string({
      char: 'o',
      description: 'Comma-separated API names of the objects to document (e.g. Account,Contact,CustomObject__c). If omitted, an interactive prompt lists available objects.',
      required: false,
    }),
    outputfile: Flags.string({
      char: 'f',
      description: 'Force the path and name of the consolidated output report file (the XLSX is generated alongside)',
      required: false,
    }),
    datacloud: Flags.boolean({
      default: false,
      description:
        'Also document every Data Cloud (Data 360) Data Model Object (__dlm) and Data Lake Object (__dll) listed by the org, with a Data Cloud Relationships sheet',
    }),
    customizedonly: Flags.boolean({
      default: false,
      description:
        'Exclude objects that have no local customizations (standard objects without custom fields and managed package objects without local custom fields). Local custom objects and objects with at least one local custom field are kept.',
    }),
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    websocket: Flags.string({
      description: messages.getMessage("websocket"),
    }),
    skipauth: Flags.boolean({
      description: "Skip authentication check when a default username is required",
    }),
  };

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(HardisDocDataDictionary);
    const agentMode = flags.agent === true;
    const outputFile = flags.outputfile || null;
    let customizedOnly = flags.customizedonly === true;
    const includeAllDataCloud = flags.datacloud === true;

    let objectNames: string[] = (flags.objects || '')
      .split(',')
      .map((name: string) => name.trim())
      .filter((name: string) => name.length > 0);

    if (flags.source === true) {
      return await this.runSourceMode(flags, objectNames, customizedOnly, agentMode, outputFile);
    }

    // The change log compares two states of the repository: both sides must be read from the source
    if (flags['base-ref'] || flags['head-ref'] || flags['auto-base'] === true) {
      const outputString = t('dataDictionaryChangeLogNeedsSource');
      uxLog("error", this, c.red(outputString));
      return { outputString, cancelled: true };
    }

    if (!flags['target-org']) {
      const outputString = t('dataDictionaryTargetOrgOrSourceRequired');
      uxLog("error", this, c.red(outputString));
      return { outputString, cancelled: true };
    }
    const conn = flags['target-org'].getConnection();

    if (objectNames.length === 0 && !includeAllDataCloud) {
      if (!isCI && !agentMode) {
        const availableSObjects = await listOrgSObjects(conn);
        const sObjectApiNames = (availableSObjects?.records || [])
          .map((record: any) => record?.QualifiedApiName)
          .filter((apiName: any) => typeof apiName === 'string' && apiName.length > 0)
          .filter((apiName: string) => !apiName.endsWith('__Share') && !apiName.endsWith('__ChangeEvent'))
          .sort();
        // Data Cloud objects are not in EntityDefinition: list them from Data Cloud when it is enabled.
        sObjectApiNames.push(...(await listDataCloudObjectNamesForPrompt(conn, this)).sort());

        const promptObjectsRes = await prompts({
          type: 'multiselect',
          name: 'value',
          message: t('selectTheSobjectsToAnalyze'),
          description: t('excludeObjectsYouDontWantToAnalyze'),
          choices: sObjectApiNames.map((apiName: string) => ({ title: apiName, value: apiName })),
        });
        objectNames = promptObjectsRes.value || [];
        if (objectNames.length === 0) {
          uxLog("action", this, c.cyan(t('noObjectsSelectedAborting')));
          return { outputString: 'No objects selected; aborting.', cancelled: true };
        }
        uxLog("log", this, t('sObjectsSelectedForAnalysis', { count: objectNames.length }));
      } else {
        const outputString = t('objectsFlagRequiredInAgentMode');
        uxLog("error", this, c.red(outputString));
        return { outputString, cancelled: true };
      }
    }

    objectNames = Array.from(new Set(objectNames)).sort();

    // Offer the "customized objects only" filter interactively when it was not requested via the flag.
    if (!customizedOnly && !isCI && !agentMode) {
      const customizedPromptRes = await prompts({
        type: 'confirm',
        name: 'value',
        initial: false,
        message: t('excludeUncustomizedObjects'),
        description: t('excludeUncustomizedObjectsDesc'),
      });
      customizedOnly = customizedPromptRes.value === true;
    }

    // Data Cloud objects (__dlm, __dll) are documented from the Data Cloud metadata, not from describe.
    const sObjectNames = objectNames.filter((name) => getDataCloudEntityType(name) === null);
    const dataCloudNames = objectNames.filter((name) => getDataCloudEntityType(name) !== null);

    const objectDicts: ObjectDataDictionary[] = [];
    if (sObjectNames.length > 0) {
      uxLog("action", this, c.cyan(t('describingObjects', { count: sObjectNames.length })));
      WebSocketClient.sendProgressStartMessage(t('describingObjects', { count: sObjectNames.length }));
      let counter = 0;
      for (const objectName of sObjectNames) {
        const dict = await collectObjectDictionary(conn, objectName, this);
        if (dict) {
          objectDicts.push(dict);
        }
        WebSocketClient.sendProgressStepMessage(++counter, sObjectNames.length);
      }
      WebSocketClient.sendProgressEndMessage(sObjectNames.length);
    }
    if (dataCloudNames.length > 0 || includeAllDataCloud) {
      uxLog("action", this, c.cyan(t('collectingDataCloudObjects')));
      const dataCloudDicts = await collectDataCloudDictionaries(conn, dataCloudNames, includeAllDataCloud, this);
      uxLog("log", this, t('dataCloudObjectsCollected', { count: dataCloudDicts.length }));
      objectDicts.push(...dataCloudDicts);
    }

    if (objectDicts.length === 0) {
      uxLog("warning", this, c.yellow(t('noObjectsSelectedAborting')));
      return { outputString: 'No objects could be described; aborting.', cancelled: true };
    }

    let dictsToReport = objectDicts;
    if (customizedOnly) {
      dictsToReport = objectDicts.filter((dict) => hasLocalCustomizations(dict));
      const excludedCount = objectDicts.length - dictsToReport.length;
      if (excludedCount > 0) {
        uxLog("log", this, t('excludedUncustomizedObjects', { count: excludedCount }));
      }
      if (dictsToReport.length === 0) {
        uxLog("warning", this, c.yellow(t('noObjectsWithLocalCustomizations')));
        return { outputString: 'No objects with local customizations found; aborting.', cancelled: true };
      }
    }

    const describedObjectNames = dictsToReport.map((dict) => dict.apiName);
    const describedSObjectNames = dictsToReport.filter((dict) => !dict.objectType).map((dict) => dict.apiName);
    const describedDmoNames = dictsToReport
      .filter((dict) => getDataCloudEntityType(dict.apiName) === 'DataModelObject')
      .map((dict) => dict.apiName);
    const validationRules = await fetchValidationRules(conn, describedSObjectNames, this);
    const recordTypes = await fetchRecordTypes(conn, describedSObjectNames, this);
    const dataCloudRelationships = await fetchDataCloudRelationships(conn, describedDmoNames, this);

    uxLog("action", this, c.cyan(t('generatingDataDictionaryForObjects', { count: dictsToReport.length })));
    const reportFiles = await writeDataDictionaryReports(
      this,
      dictsToReport,
      validationRules,
      recordTypes,
      outputFile,
      dataCloudRelationships
    );

    uxLog("success", this, c.green(t('dataDictionaryGeneratedForObjects', { count: dictsToReport.length })));

    return {
      outputString: `Data dictionary generated for ${dictsToReport.length} objects.`,
      reportFiles,
      objects: describedObjectNames,
    };
  }

  /**
   * Source mode: the objects are read from the metadata files of the repository, with no org and no
   * authentication, and an optional change log against a past git ref.
   */
  private async runSourceMode(
    flags: any,
    objectNames: string[],
    customizedOnly: boolean,
    agentMode: boolean,
    outputFile: string | null
  ): Promise<AnyJson> {
    const projectRoot = process.cwd();
    const headRef: string | null = flags['head-ref'] || null;

    if (objectNames.length === 0 && !isCI && !agentMode) {
      const availableObjects = await listSourceObjectNames(projectRoot);
      if (availableObjects.length === 0) {
        const outputString = t('dataDictionaryNoSourceObjectsFound');
        uxLog("error", this, c.red(outputString));
        return { outputString, cancelled: true };
      }
      const promptObjectsRes = await prompts({
        type: 'multiselect',
        name: 'value',
        message: t('selectTheSobjectsToAnalyze'),
        description: t('excludeObjectsYouDontWantToAnalyze'),
        choices: availableObjects.map((apiName: string) => ({ title: apiName, value: apiName })),
      });
      objectNames = promptObjectsRes.value || [];
    }
    objectNames = Array.from(new Set(objectNames)).sort();

    // Ask the filter only when objects were picked interactively, as the org mode does
    if (!customizedOnly && !isCI && !agentMode) {
      const customizedPromptRes = await prompts({
        type: 'confirm',
        name: 'value',
        initial: false,
        message: t('excludeUncustomizedObjects'),
        description: t('excludeUncustomizedObjectsDesc'),
      });
      customizedOnly = customizedPromptRes.value === true;
    }

    uxLog("action", this, c.cyan(t('readingSourceMetadata')));
    const collectOptions = { projectRoot, objectsFilter: objectNames.length > 0 ? objectNames : null };
    let headRefLabel = t('dataDictionaryWorkingTree');
    let sourceResult: Awaited<ReturnType<typeof collectSourceDataDictionary>>;
    if (headRef && (await refExists(headRef))) {
      headRefLabel = headRef;
      sourceResult = await withGitWorktree(headRef, (worktreeDir) =>
        collectSourceDataDictionary({ ...collectOptions, projectRoot: worktreeDir }, this)
      );
    } else {
      if (headRef) {
        uxLog("warning", this, c.yellow(t('dataDictionaryHeadRefNotFound', { ref: headRef })));
      }
      sourceResult = await collectSourceDataDictionary(collectOptions, this);
    }

    let dictsToReport: ObjectDataDictionary[] = sourceResult.objectDicts;
    if (customizedOnly) {
      dictsToReport = dictsToReport.filter((dict) => hasLocalCustomizations(dict));
      const excludedCount = sourceResult.objectDicts.length - dictsToReport.length;
      if (excludedCount > 0) {
        uxLog("log", this, t('excludedUncustomizedObjects', { count: excludedCount }));
      }
    }
    if (dictsToReport.length === 0) {
      const outputString = t('dataDictionaryNoSourceObjectsFound');
      uxLog("warning", this, c.yellow(outputString));
      return { outputString, cancelled: true };
    }

    const reportedObjectNames = new Set(dictsToReport.map((dict) => dict.apiName));
    const validationRules = sourceResult.validationRules.filter((row) => reportedObjectNames.has(row['Object']));
    const recordTypes = sourceResult.recordTypes.filter((row) => reportedObjectNames.has(row['Object']));

    // Change log against a past ref, when one was given or auto-detected
    let baseRef: string | null = flags['base-ref'] || null;
    if (!baseRef && flags['auto-base'] === true) {
      baseRef = await findLatestTagMatching(flags['tag-pattern'] || DEFAULT_CHANGE_LOG_TAG_PATTERN);
      if (!baseRef) {
        uxLog("warning", this, c.yellow(t('dataDictionaryNoTagMatchesPattern', { pattern: flags['tag-pattern'] })));
      }
    }
    let changeLogSheets: any = null;
    if (baseRef) {
      uxLog("action", this, c.cyan(t('dataDictionaryBuildingChangeLog', { base: baseRef, head: headRefLabel })));
      const changeLog = await buildDataDictionaryChangeLog(
        {
          projectRoot,
          baseRef,
          headRefLabel,
          // Every object read, not only the reported ones: the change log applies the
          // customized-only filter to both sides the same way
          headObjectDicts: sourceResult.objectDicts,
          objectsFilter: objectNames.length > 0 ? objectNames : null,
          customizedOnly,
        },
        this
      );
      if (changeLog) {
        changeLogSheets = {
          rows: changeLog.rows,
          summaryRows: changeLog.summaryRows,
          sheetName: CHANGE_LOG_SHEET_NAME,
          summarySheetName: CHANGE_LOG_SUMMARY_SHEET_NAME,
        };
        uxLog("log", this, t('dataDictionaryChangeLogBuilt', { count: changeLog.rows.length }));
      }
    }

    uxLog("action", this, c.cyan(t('generatingDataDictionaryForObjects', { count: dictsToReport.length })));
    const reportFiles = await writeDataDictionaryReports(
      this,
      dictsToReport,
      validationRules,
      recordTypes,
      outputFile,
      [],
      changeLogSheets
    );

    uxLog("success", this, c.green(t('dataDictionaryGeneratedForObjects', { count: dictsToReport.length })));

    return {
      outputString: `Data dictionary generated for ${dictsToReport.length} objects.`,
      reportFiles,
      objects: dictsToReport.map((dict) => dict.apiName),
      changeCount: changeLogSheets ? changeLogSheets.rows.length : 0,
      baseRef: baseRef || null,
      headRef: headRefLabel,
    };
  }
}
