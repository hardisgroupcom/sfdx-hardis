/* jscpd:ignore-start */
import { SfCommand, Flags, requiredOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import fs from '../../../../common/utils/fsUtils.js';
import * as path from 'path';
import { buildOrgManifest, ORG_MANIFEST_IGNORED_TYPES } from '../../../../common/utils/deployUtils.js';
import { execSfdxJson, filterPackageXml, isCI, uxLog } from '../../../../common/utils/index.js';
import { MetadataUtils } from '../../../../common/metadata-utils/index.js';
import { CONSTANTS, getApiVersion, getConfig, getEnvVar } from '../../../../config/index.js';
import { NotifProvider, NotifSeverity } from '../../../../common/notifProvider/index.js';
import { MessageAttachment } from '@slack/web-api';
import { getNotificationButtons, getOrgMarkdown, getSeverityIcon } from '../../../../common/utils/notifUtils.js';
import { generateCsvFile, generateReportPath } from '../../../../common/utils/filesUtils.js';
import { countPackageXmlItems, isManagedPackageMember, parsePackageXmlFile, writePackageXmlFile } from '../../../../common/utils/xmlUtils.js';
import Project2Markdown from '../../doc/project2markdown.js';
import MkDocsToSalesforce from '../../doc/mkdocs-to-salesforce.js';
import MkDocsToCloudflare from '../../doc/mkdocs-to-cf.js';
import MkDocsToConfluence from '../../doc/mkdocs-to-confluence.js';
import { setConnectionVariables } from '../../../../common/utils/orgUtils.js';
import { makeFileNameGitCompliant } from '../../../../common/utils/gitUtils.js';
import { updateSfdxProjectApiVersion } from '../../../../common/utils/projectUtils.js';
import { reinitI18n, t } from '../../../../common/utils/i18n.js';
import { prompts } from '../../../../common/utils/prompts.js';
import { writeMonitoringAgentsMd } from '../../../../common/monitoring/monitoringAgentsMd.js';
import { getMonitoringFetchDepthLinksMarkdown } from '../../../../common/monitoring/monitoringTemplateLinks.js';
import { ensureMonitoringMegaLinterConfig, MEGALINTER_CONFIG_FILE } from '../../../../common/monitoring/monitoringMegaLinterConfig.js';
import { runBackupPostRetrieveCommands } from '../../../../common/monitoring/monitoringBackupCommands.js';
import { updateMonitoringGitlabCi } from '../../../../common/monitoring/monitoringGitlabCi.js';
import { collectProfileNames, readBackupProfiles } from '../../../../common/monitoring/monitoringBackupProfiles.js';
import {
  applyBackupDeletions,
  backupChangeType,
  BackupDeletionsSkipReason,
  isBackupDeletionsDisabled,
  RetrievedFilesCollector,
  retrieveFailureMessage,
  retrieveJsonErrorMessage,
} from '../../../../common/monitoring/monitoringBackupDeletions.js';
import {
  BACKUP_TRUNCATED_ITEMS_FILE,
  BACKUP_TRUNCATION_DOC_URL,
  countDroppedItems,
  describeDroppedTypes,
  isRetrieveFileLimitError,
  PackageXmlContent,
  removeTruncatedItemsManifest,
  retrieveWithTruncation,
  writeTruncatedItemsManifest,
} from '../../../../common/monitoring/monitoringBackupTruncation.js';
import { BACKUP_NOT_LISTED_DOC_URL, checkTypesNotListed } from '../../../../common/monitoring/monitoringBackupMissingTypes.js';
import type { CommandReport } from '../../../../common/docBuilder/commandScreenshots.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

// The message of a failed CLI call starts with "Command failed: <full command line>" (which can
// hold a username), then its output: the cause is at the end, so keep the end
export function backupErrorMessage(error: any, maxLength = 2000): string {
  let message = String(error?.message || error || 'Unknown error');
  if (message.startsWith('Command failed:')) {
    const firstLineEnd = message.indexOf('\n');
    message = firstLineEnd > -1 ? message.slice(firstLineEnd + 1) : 'Command failed';
  }
  message = message.trim() || 'Command failed';
  return message.length > maxLength ? '... ' + message.slice(message.length - maxLength) : message;
}

export default class MonitorBackup extends SfCommand<any> {
  public static title = 'Backup DX sources';

  public static reports: CommandReport[] = [
    {
      file: 'backup-updated-files',
      title: 'Updated metadata',
      description: 'One row per file added, modified, renamed or deleted since the previous backup, with its change type and a readable metadata name.',
    },
  ];

  public static description = `Retrieve sfdx sources in the context of a monitoring backup

The command exists in 2 modes: filtered(default & recommended) and full.

## Filtered mode (default, better performances)

Automatically skips metadatas from installed packages with namespace.

You can remove more metadata types from backup, especially in case you have too many metadatas and that provokes a crash, using:

- Manual update of \`manifest/package-skip-items.xml\` config file (then commit & push in the same branch)

  - Works with full wildcard (\`<members>*</members>\`) , named metadata (\`<members>Account.Name</members>\`) or partial wildcards names (\`<members>pi__*</members>\` , \`<members>*__dlm</members>\` , or \`<members>prefix*suffix</members>\`)

- Environment variable MONITORING_BACKUP_SKIP_METADATA_TYPES (example: \`MONITORING_BACKUP_SKIP_METADATA_TYPES=CustomLabel,StaticResource,Translation\`): that will be applied to all monitoring branches.

## Data Cloud objects backup

When the org contains Data Cloud objects (\`__dlm\` and \`__dll\` suffix on CustomObjects), they are backed up by default in a **separate retrieve call**.

To skip Data Cloud objects backup, use config property \`monitoringBackupSkipDataCloud: true\` or environment variable \`MONITORING_BACKUP_SKIP_DATA_CLOUD=true\`.

## Complete Profiles

A file-based retrieve returns a Profile with only the permissions related to the other components of the same request, so a backed up Profile used to miss most of what it grants (standard objects and their fields, tabs, and in full mode everything that is in another chunk).

After the retrieve, the Profiles are read again with the CRUD Metadata API, which returns them whole, and written over the retrieved files. This is what the Auto mode of the VS Code Metadata Retriever does, and what \`sf hardis:mdapi:read --metadata Profile --active-only\` does.

- The entries that grant nothing are left out (field access with no read and no edit, Apex class access disabled, user permission disabled...), and so are the tab settings of tabs that do not exist. A permission that is revoked in the org shows as a removed line in the next backup.
- Only the Profiles that were retrieved are read: a Profile skipped with \`manifest/package-skip-items.xml\` or \`MONITORING_BACKUP_SKIP_METADATA_TYPES\` stays skipped.
- A Profile that can not be read fails the backup, with the names of the Profiles and the error. Skip it with \`manifest/package-skip-items.xml\` to let the backup go on.
- The first backup that runs with this behavior reports every Profile as updated.

Other types, including Permission Sets, come back whole from the file-based retrieve and are not read again.

## Deleted components

A retrieve never deletes a local file. After the retrieve, the backup deletes the files of the components that no longer exist in the org, so a component deleted in the org shows as deleted files in the next backup.

- A file is deleted only when its component is not in \`manifest/package-all-org-items.xml\`, the list of everything that exists in the org. A component that still exists but is no longer retrieved (\`manifest/package-skip-items.xml\`, \`MONITORING_BACKUP_SKIP_METADATA_TYPES\`, installed package namespace) keeps the file of its last backup.
- Before deleting, the backup asks the org for each component with the Metadata API, and deletes its files only when the org does not return it. A component the org still returns stays, and so does one the org can not be asked about (a type the Metadata API does not read, like \`Settings\`). The files kept this way are listed in the log.
- A file that the org just returned is never deleted, and neither is a file that can not be linked to a component.
- Some files stay when nothing proves that their component is gone: the children (fields, list views, record types...) of an object that is not retrieved, the types that the org does not list by name, and the types of which nothing is retrieved (a type skipped as a whole, like \`Report\`). For those, only the components that the previous backup listed and that the org no longer lists are deleted: the list of the org alone is not a proof, it misses components that exist, such as the reports of nested folders.
- The files of \`GlobalValueSetTranslation\` and \`StandardValueSetTranslation\` are never deleted: the org lists one language of a value set and not the others.
- There is no limit on the number of deleted files: a cleanup that removes a lot of metadata is mirrored by the next backup.
- An error while deleting the files is logged as a warning: the backup goes on.
- The first backup that runs with this behavior deletes the files of everything that was deleted in the org since the monitoring started.
- Nothing is deleted when the run does not retrieve everything (\`--start-chunk\`, \`FULL_ORG_MANIFEST_PATH\`).

To keep the files of deleted components, use config property \`monitoringBackupSkipDeletions: true\` or environment variable \`MONITORING_BACKUP_SKIP_DELETIONS=true\`.

## Commands run after the retrieve

To change the retrieved files before they are committed (sort the keys of a JSON that the org returns in another order each time, format them...), list your commands in the config property \`monitoringBackupCommandsPostRetrieve\`:

\`\`\`yaml
monitoringBackupCommandsPostRetrieve:
  - id: sortRuleLibraryKeys
    label: Sort the keys of the JSON in rule libraries
    command: node scripts/sort-rule-library-keys.mjs
\`\`\`

- They run one after the other, from the root of the repository, once the metadata and the installed packages are written and before the changes are listed. A file they set back to its committed content is not reported in the notification.
- A command that fails is logged as a warning: the next ones run and the backup goes on.

## Too many files to retrieve

The org refuses a retrieve of more than 10000 files (\`LIMIT_EXCEEDED: Too many files in retrieve call\`). When it happens, the backup does not fail at once:

- It retrieves again without the types that matter least in a backup: \`Report\`, \`Dashboard\`, \`Document\`, \`EmailTemplate\` and their folder types (\`ReportFolder\`, \`DashboardFolder\`, \`DocumentFolder\`, \`EmailFolder\`, \`EmailTemplateFolder\`), \`ContentAsset\`, \`StaticResource\`, the translation types (\`Translations\`, \`CustomObjectTranslation\`, \`CustomFieldTranslation\`, \`StandardValueSetTranslation\`, \`GlobalValueSetTranslation\`) and every \`Wave*\` type.
- If the org refuses it again, it also leaves out \`ExperienceBundle\`.
- If the org still refuses it, the backup fails.

The items left out are written in \`manifest/package-backup-truncated-items.xml\`, and the \`BACKUP\` notification has the \`warning\` severity with the list of the types left out. Their files keep the state of the last backup that retrieved them: their changes are not tracked, but a component deleted in the org still has its files deleted, as for a skipped type (see Deleted components).

It is a workaround: the warning comes back at each backup until the filters are fixed. Add what you do not need to \`manifest/package-skip-items.xml\` or to \`MONITORING_BACKUP_SKIP_METADATA_TYPES\`, as explained in the [documentation](${CONSTANTS.DOC_URL_ROOT}/salesforce-monitoring-config-home/#too-many-files-to-retrieve).

This only applies to the default mode: the full mode already splits the retrieve in chunks.

## Incomplete list of the org

The Salesforce CLI can leave whole metadata types out of the list of the org without any error, so the backup does not retrieve them. The backup compares its list with the one of the previous backup. When a type has disappeared, it asks the org for the items it knew:

- The org still has some of them: the list is incomplete. The \`BACKUP\` notification has the \`warning\` severity with the missing types, which are also written in \`manifest/package-backup-not-listed-items.xml\`. The backup does not fail, and the files of these types keep the state of their last backup. The warning comes back until the type is listed again.
- The org has none of them: the type was emptied, there is no warning.
- The org can not be asked about the type: the job log says it, and there is no notification.

The types and items skipped by the backup are not checked. The first backup has nothing to compare with, and neither has a backup that uses \`FULL_ORG_MANIFEST_PATH\`.

## Full mode

Activate it with **--full** parameter, or variable MONITORING_BACKUP_MODE_FULL=true

Ignores filters (namespaces items & manifest/package-skip-items.xml) to retrieve ALL metadatas, including those you might not care about (reports, translations...)

As we can retrieve only 10000 files by call, the list of all metadatas will be chunked to make multiple calls (and take more time than filtered mode)

- if you use \`--full-apply-filters\` , manifest/package-skip-items.xml and MONITORING_BACKUP_SKIP_METADATA_TYPES filters will be applied anyway
- if you use \`--exclude-namespaces\` , namespaced items will be ignored

_With those both options, it's like if you are not using --full, but with chunked metadata download_

## In CI/CD

This command is part of [sfdx-hardis Monitoring](${CONSTANTS.DOC_URL_ROOT}/salesforce-monitoring-metadata-backup/) and can output Grafana, Slack and MsTeams Notifications. When some types were left out because the org refused to retrieve that many files, or because they were missing from the list of the org, the \`BACKUP\` notification has the \`warning\` severity. When the backup fails, it sends a \`BACKUP\` notification with the \`error\` severity and the error message, then exits with that error.

## Coding agents

After each backup, the command writes an \`AGENTS.md\` file at the root of the repository. It explains to a coding agent (Claude Code, Codex, Gemini, Copilot...) how the monitoring works, what each file and folder holds, what is not backed up, how to use the git history to answer questions about the org, and which monitoring checks are configured on the branch.

Only the block between the \`sfdx-hardis-monitoring-agents-start\` and \`sfdx-hardis-monitoring-agents-end\` markers is rewritten: notes written after the end marker are kept. When the markers are broken (one of them deleted, or several pairs), the file is left untouched and the command logs a warning. A \`CLAUDE.md\` file that imports \`AGENTS.md\` is also created when the repository has none.

## MegaLinter

The MegaLinter job of a monitoring pipeline reports its findings and must not fail because of them. After each backup, the command adds \`DISABLE_ERRORS: true\` to the \`.mega-linter.yml\` of the repository when the key is missing, and creates the file when the repository has none. A \`DISABLE_ERRORS\` key that is already there is never changed: write \`DISABLE_ERRORS: false\` to make the job fail on linter errors.

## GitLab pipeline

When the \`AUTO_UPDATE_GITLAB_CI_YML\` environment variable is set, the command replaces the \`.gitlab-ci.yml\` of the repository with the one that ships with sfdx-hardis, so the pipeline files follow the version you run. The file is left alone when it already matches. The next step of the pipeline commits it with the org state.

## Troubleshooting

If you have unknown errors (it happens !), you can investigate using the full command with smaller chunks.

Example: \`sf hardis:org:monitor:backup --full --exclude-namespaces --full-apply-filters --max-by-chunk 500\`

It will allow you the identify the responsible metadata and ignore it using package-skip-items.xml or MONITORING_BACKUP_SKIP_METADATA_TYPES env variable.

## Documentation

[Doc generation (including visual flows)](${CONSTANTS.DOC_URL_ROOT}/hardis/doc/project2markdown/) is triggered at the end of the command.

If you want to also upload HTML Documentation on your Salesforce Org as static resource, use variable **SFDX_HARDIS_DOC_DEPLOY_TO_ORG="true"**

If you want to also upload HTML Documentation on Cloudflare, use variable **SFDX_HARDIS_DOC_DEPLOY_TO_CLOUDFLARE="true"**

If you want to also publish Documentation on Confluence, use variable **SFDX_HARDIS_DOC_DEPLOY_TO_CONFLUENCE="true"** (see [configuration](${CONSTANTS.DOC_URL_ROOT}/salesforce-project-doc-confluence/))

By default, only changed files are used to generate the documentation (diff-only). If you want to force the full documentation rebuild, use option **--rebuild-full-doc** or set env variable **MONITORING_BACKUP_REBUILD_FULL_DOC="true"**

- If you want to generate the documentation in multiple languages, define variable SFDX_DOC_LANGUAGES (ex: SFDX_DOC_LANGUAGES=en,fr,de)
- You can define one Cloudflare site by language, for example with the following variables:
  - CLOUDFLARE_PROJECT_NAME_EN=cloudity-demo-english
  - CLOUDFLARE_PROJECT_NAME_FR=cloudity-demo-french
  - CLOUDFLARE_PROJECT_NAME_DE=cloudity-demo-german

A documentation that cannot be generated or published never fails the backup job: the org state is still committed, the other languages are still generated, and a **DOCUMENTATION** warning notification gives the language and the error.

If Flow history doc always display a single state, you probably need to update your workflow configuration:

${getMonitoringFetchDepthLinksMarkdown()}

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:org:monitor:backup --agent --target-org myorg@example.com
\`\`\`

In agent mode:

- Documentation generation proceeds without prompting.
- The rebuild mode defaults to diff-only (changed files only) unless \`--rebuild-full-doc\` or \`MONITORING_BACKUP_REBUILD_FULL_DOC=true\` is set.
- All other interactive prompts are skipped.
`;

  public static examples = [
    '$ sf hardis:org:monitor:backup',
    '$ sf hardis:org:monitor:backup --full',
    '$ sf hardis:org:monitor:backup --full --exclude-namespaces',
    '$ sf hardis:org:monitor:backup --full --exclude-namespaces --full-apply-filters',
    '$ sf hardis:org:monitor:backup --rebuild-full-doc',
    '$ sf hardis:org:monitor:backup --agent',
    '$ FULL_ORG_MANIFEST_PATH=manifest/package-all-org-items.xml sf hardis:org:monitor:backup'
  ];

  public static flags: any = {
    full: Flags.boolean({
      description: 'Dot not take in account filtering using package-skip-items.xml and MONITORING_BACKUP_SKIP_METADATA_TYPES. Efficient but much much slower !',
    }),
    "max-by-chunk": Flags.integer({
      char: "m",
      default: 3000,
      description: 'If mode --full is activated, maximum number of metadatas in a package.xml chunk',
    }),
    "exclude-namespaces": Flags.boolean({
      char: "e",
      default: false,
      description: 'If mode --full is activated, exclude namespaced metadatas',
    }),
    "full-apply-filters": Flags.boolean({
      char: "z",
      default: false,
      description: 'If mode --full is activated, apply filters of manifest/package-skip-items.xml and MONITORING_BACKUP_SKIP_METADATA_TYPES anyway',
    }),
    "start-chunk": Flags.integer({
      default: 1,
      description: 'Use this parameter to troubleshoot a specific chunk. It will be used as the first chunk to retrieve',
    }),
    "skip-doc": Flags.boolean({
      default: false,
      description: 'Skip the generation of project documentation at the end of the command',
    }),
    "rebuild-full-doc": Flags.boolean({
      default: false,
      description: 'Rebuild the full project documentation, not just the diff. Can also be activated using env variable MONITORING_BACKUP_REBUILD_FULL_DOC=true',
    }),
    outputfile: Flags.string({
      char: 'f',
      description: 'Force the path and name of output report file. Must end with .csv',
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

  // Trigger notification(s) to MsTeams channel
  protected static triggerNotification = true;

  protected diffFiles: any[] = [];
  protected diffFilesSimplified: any[] = [];
  protected full: boolean = false;
  protected maxByChunk: number = 3000;
  protected startChunk: number = 1;
  protected excludeNamespaces: boolean = false;
  protected fullApplyFilters: boolean = false;
  protected skipDoc: boolean = false;
  protected rebuildFullDoc: boolean = false;

  protected packageXmlToRemove: string | null = null;
  protected extractPackageXmlChunks: any[] = [];
  protected currentPackage: any = {};
  protected currentPackageLen = 0;

  protected profileNames = new Set<string>();
  protected retrievedFiles = new RetrievedFilesCollector();
  // Items left out because the org refused to retrieve more than 10000 files
  protected truncatedItems: PackageXmlContent = {};
  // Items of the metadata types that the Salesforce CLI left out of the list of the org
  protected notListedItems: PackageXmlContent = {};

  protected namespaces: string[];
  protected installedPackages: any[];
  protected outputFile;
  protected outputFilesRes: any = {};
  protected debugMode = false;

  protected static isDataCloudObjectName(objectName: string): boolean {
    return objectName.endsWith('__dlm') || objectName.endsWith('__dll');
  }

  // Salesforce Metadata API includes dedicated Data Cloud metadata types
  // that are not expressed as __dlm/__dll objects or fields.
  protected static dataCloudMetadataTypes = new Set<string>([
    'CustomerDataPlatformSettings',
    'PartyDataModelSettings',
    'DataPackageKitDefinition',
    'DataPackageKitObject',
    'DataSource',
    'DataSourceBundleDefinition',
    'DataSourceObject',
    'DataSourceTenant',
    'DataSrcDataModelFieldMap',
    'DataStreamDefinition',
    'DataStreamTemplate',
  ]);

  protected static isDataCloudMetadataType(metadataType: string): boolean {
    if (MonitorBackup.dataCloudMetadataTypes.has(metadataType)) {
      return true;
    }
    // Future-proofing for new Data Cloud metadata types with known naming families.
    return /^(CustomerDataPlatform|PartyDataModel|DataPackageKit|DataSrcDataModel|DataSource|DataStream)/.test(metadataType);
  }

  protected static getObjectNameFromFieldMember(member: string): string {
    const [objectName] = member.split('.');
    return objectName || '';
  }

  private filterManagedPackageNamespacedDataCloudMetadata(metadata: {
    objects: string[];
    fields: string[];
    metadataByType: Record<string, string[]>;
  }): {
    objects: string[];
    fields: string[];
    metadataByType: Record<string, string[]>;
  } {
    const filteredObjects = metadata.objects.filter((member: string) => !isManagedPackageMember(member, this.namespaces));
    const filteredFields = metadata.fields.filter((member: string) => !isManagedPackageMember(member, this.namespaces));
    const filteredMetadataByType: Record<string, string[]> = {};
    for (const metadataType of Object.keys(metadata.metadataByType || {})) {
      const members = metadata.metadataByType[metadataType] || [];
      filteredMetadataByType[metadataType] = members.filter(
        (member: string) => member === '*' || !isManagedPackageMember(member, this.namespaces)
      );
    }
    return {
      objects: filteredObjects,
      fields: filteredFields,
      metadataByType: filteredMetadataByType,
    };
  }

  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(MonitorBackup);
    const agentMode = flags.agent === true;
    this.full = flags.full || (process.env?.MONITORING_BACKUP_MODE_FULL === "true" ? true : false);
    this.maxByChunk = flags["max-by-chunk"] || 3000;
    this.startChunk = flags["start-chunk"] || 1;
    this.excludeNamespaces = flags["exclude-namespaces"] === true ? true : false;
    this.fullApplyFilters = flags["full-apply-filters"] === true ? true : false;
    this.skipDoc = flags["skip-doc"] === true ? true : false;
    this.rebuildFullDoc = flags["rebuild-full-doc"] === true || process.env?.MONITORING_BACKUP_REBUILD_FULL_DOC === "true";
    const skipDocFlagProvided = process.argv.includes("--skip-doc");
    const rebuildFullDocFlagProvided = process.argv.includes("--rebuild-full-doc");
    this.outputFile = flags.outputfile || null;
    this.debugMode = flags.debug || false;

    // A failed backup must be reported: without a notification, nothing tells it apart from a backup
    // that did not run (Grafana panels and alerts, messaging channels)
    let backupDone = false;
    let retrieved = false;
    try {
      // Update apiVersion if necessary
      await updateSfdxProjectApiVersion();

      // Build target org full manifest
      uxLog(
        "action",
        this,
        c.cyan(t('buildingFullManifestForOrg', { orgAlias: c.bold(flags['target-org'].getConnection().instanceUrl) }))
      );
      const packageXmlFullFile = 'manifest/package-all-org-items.xml';
      // What the previous backup listed: a component that is no longer listed was deleted since
      const previousOrgManifest = fs.existsSync(packageXmlFullFile) ? await parsePackageXmlFile(packageXmlFullFile) : null;
      await buildOrgManifest(flags['target-org'].getUsername(), packageXmlFullFile, flags['target-org'].getConnection());

      // List namespaces used in the org
      this.namespaces = [];
      this.installedPackages = await MetadataUtils.listInstalledPackages(flags['target-org'].getUsername(), this);
      for (const installedPackage of this.installedPackages) {
        if (installedPackage?.SubscriberPackageNamespace !== '' && installedPackage?.SubscriberPackageNamespace != null) {
          this.namespaces.push(installedPackage.SubscriberPackageNamespace);
        }
      }

      // Create force-app/main/default if not exists
      await fs.ensureDir(path.join(process.cwd(), 'force-app', 'main', 'default'));

      // Written again only when this run has to leave items out
      await removeTruncatedItemsManifest();

      // Check if we have package-skip_items.xml
      if (this.full) {
        await this.extractMetadatasFull(packageXmlFullFile, flags);
      }
      else {
        await this.extractMetadatasFiltered(packageXmlFullFile, flags);
      }

      // The list of the org can miss whole metadata types, without any error
      await this.checkOrgListing(packageXmlFullFile, previousOrgManifest, flags);

      // The file-based retrieve returns truncated Profiles: read them whole
      await this.readCompleteProfiles(flags);

      // A retrieve never deletes a file: delete those of the components that are gone from the org
      await this.deleteFilesOfDeletedComponents(packageXmlFullFile, previousOrgManifest, flags);

      // Write installed packages
      uxLog("action", this, c.cyan(t('writeInstalledPackages')));
      const installedPackagesLog: any[] = [];
      const packageFolder = path.join(process.cwd(), 'installedPackages');
      await fs.ensureDir(packageFolder);
      for (const installedPackage of this.installedPackages) {
        const fileName = (installedPackage.SubscriberPackageName || installedPackage.SubscriberPackageId) + '.json';
        const fileNameNoSep = makeFileNameGitCompliant(fileName); // Handle case when package name contains slashes or colon
        delete installedPackage.Id; // Not needed for diffs
        await fs.writeFile(path.join(packageFolder, fileNameNoSep), JSON.stringify(installedPackage, null, 2));
        const installedPackageLog = {
          SubscriberPackageName: installedPackage.SubscriberPackageName,
          SubscriberPackageNamespace: installedPackage.SubscriberPackageNamespace,
          SubscriberPackageVersionId: installedPackage.SubscriberPackageVersionId,
          SubscriberPackageVersionName: installedPackage.SubscriberPackageVersionName,
          SubscriberPackageVersionNumber: installedPackage.SubscriberPackageVersionNumber,
        };
        installedPackagesLog.push(installedPackageLog);
        // Clean repo: Remove previous versions of file names
        const fileNameNoSepBad1 = fileName.replace(/\//g, '_').replace(/:/g, '_');
        const fileNameNoSepBad2 = fileName;
        for (const oldFileName of [fileNameNoSepBad1, fileNameNoSepBad2]) {
          if (oldFileName === fileNameNoSep) {
            continue;
          }
          const oldFilePath = path.join(packageFolder, oldFileName);
          if (fs.existsSync(oldFilePath)) {
            await fs.remove(oldFilePath);
          }
        }

      }

      // The project can change the retrieved files before their changes are listed and notified
      await runBackupPostRetrieveCommands(await getConfig('branch'), this);

      this.diffFiles = await MetadataUtils.listChangedFiles();
      retrieved = true;

      // Write output file
      if (this.diffFiles.length > 0) {
        const filesHumanUnformatted = MetadataUtils.getMetadataPrettyNames(this.diffFiles.map((diffFile) => diffFile.path), false);
        const severityIconLog = getSeverityIcon('log');
        this.outputFile = await generateReportPath('backup-updated-files', this.outputFile);
        this.diffFilesSimplified = this.diffFiles.map((diffFile) => {
          return {
            File: diffFile.path.replace('force-app/main/default/', ''),
            ChangeType: backupChangeType(diffFile),
            FileHuman: filesHumanUnformatted.get(diffFile.path) || diffFile.path.replace('force-app/main/default/', ''),
            WorkingDir: diffFile.working_dir === '?' ? '' : diffFile.working_dir,
            PrevName: diffFile?.from || '',
            severity: 'log',
            severityIcon: severityIconLog,
          };
        });
        this.outputFilesRes = await generateCsvFile(this.diffFilesSimplified, this.outputFile, { fileTitle: 'Updated Metadatas' });
      }

      // Build notifications
      const orgMarkdown = await getOrgMarkdown(flags['target-org']?.getConnection()?.instanceUrl);
      const notifButtons = await getNotificationButtons();
      let notifSeverity: NotifSeverity = 'log';
      let notifText = `No updates detected in ${orgMarkdown}`;
      let notifAttachments: MessageAttachment[] = [];
      if (this.diffFiles.length > 0) {
        const filesHumanFormatted = MetadataUtils.getMetadataPrettyNames(this.diffFiles.map((diffFile) => diffFile.path), true);
        notifSeverity = 'info';
        notifText = `Updates detected in ${orgMarkdown}`;
        notifAttachments = [
          {
            text: this.diffFiles
              .map((diffFile) => {
                const changeType = backupChangeType(diffFile);
                const flag = changeType && changeType !== ' ' ? ` (${changeType})` : '';
                const line = `- ${filesHumanFormatted.get(diffFile.path)}` + flag;
                return line;
              })
              .join('\n'),
          },
        ];
      } else {
        uxLog("log", this, c.grey(t('noUpdatedMetadataForBackup')));
      }
      // A workaround, not a normal state: the warning comes back at each backup until the filters are fixed
      const truncatedTypes = Object.keys(this.truncatedItems)
        .sort()
        .map((type) => ({ type, count: this.truncatedItems[type].length }));
      if (truncatedTypes.length > 0) {
        notifSeverity = 'warning';
        // Keeps whether updates were detected: the title is all that some channels show
        notifText = `${notifText}. Backup incomplete: too many files to retrieve`;
        notifAttachments = [
          {
            text:
              `Not backed up: ${describeDroppedTypes(this.truncatedItems)}.\n` +
              `The org refuses to retrieve more than 10000 files at once. Skip what you do not need with \`manifest/package-skip-items.xml\` or \`MONITORING_BACKUP_SKIP_METADATA_TYPES\`, so that the backup fits in one retrieve again.`,
          },
          ...notifAttachments,
        ];
        notifButtons.push({ text: 'How to fix', url: BACKUP_TRUNCATION_DOC_URL });
      }

      const notListedTypes = Object.keys(this.notListedItems)
        .sort()
        .map((type) => ({ type, count: this.notListedItems[type].length }));
      if (notListedTypes.length > 0) {
        notifSeverity = 'warning';
        notifText = `${notifText}. Backup incomplete: metadata types missing from the list of the org`;
        notifAttachments = [
          {
            text:
              `Not backed up: ${describeDroppedTypes(this.notListedItems)}.\n` +
              `The Salesforce CLI did not list these metadata types, but the org still has them. If it happens again, set the variable \`SF_LIST_METADATA_BATCH_SIZE\` to a lower number, like 10.`,
          },
          ...notifAttachments,
        ];
        notifButtons.push({ text: 'How to fix missing types', url: BACKUP_NOT_LISTED_DOC_URL });
      }

      // Post notifications
      backupDone = true;
      await setConnectionVariables(flags['target-org']?.getConnection());// Required for some notifications providers like Email
      await NotifProvider.postNotifications({
        type: 'BACKUP',
        text: notifText,
        buttons: notifButtons,
        attachments: notifAttachments,
        severity: notifSeverity,
        sideImage: 'backup',
        attachedFiles: this.outputFilesRes.xlsxFile ? [this.outputFilesRes.xlsxFile] : [],
        logElements: this.diffFilesSimplified,
        data: {
          metric: this.diffFilesSimplified.length,
          installedPackages: installedPackagesLog,
          ...(truncatedTypes.length > 0 ? { truncatedTypes } : {}),
          ...(notListedTypes.length > 0 ? { notListedTypes } : {}),
        },
        metrics: {
          UpdatedMetadatas: this.diffFilesSimplified.length,
        },
      });
    } catch (e: any) {
      if (!backupDone) {
        await this.postBackupFailureNotification(flags, e, retrieved);
      }
      throw e;
    }

    // Written after the notification, so that an update of AGENTS.md is never reported as an org change
    await this.writeAgentsMd();
    await this.ensureMegaLinterConfig();
    await this.updateGitlabCi();

    // Ask interactively only after backup is done and just before doc generation.
    if (!isCI && !agentMode && !skipDocFlagProvided) {
      const generateDocRes = await prompts({
        type: 'confirm',
        name: 'generateDoc',
        message: t('doYouWantToGenerateProjectDocumentation'),
        description: t('documentationGeneratedFromRetrievedSourcesIfYou'),
        initial: true,
      });
      this.skipDoc = generateDocRes.generateDoc !== true;
    }

    // Ask interactively if the user wants to rebuild the full documentation or just the diff.
    if (!isCI && !agentMode && !this.skipDoc && !rebuildFullDocFlagProvided && process.env?.MONITORING_BACKUP_REBUILD_FULL_DOC == null) {
      const rebuildFullDocRes = await prompts({
        type: 'confirm',
        name: 'rebuildFullDoc',
        message: t('doYouWantToRebuildFullDocumentation'),
        description: t('rebuildFullDocDescription'),
        initial: false,
      });
      this.rebuildFullDoc = rebuildFullDocRes.rebuildFullDoc === true;
    }

    // Run project documentation generation
    if (this.skipDoc !== true) {
      const prevPromptsLanguage = getEnvVar('PROMPTS_LANGUAGE') || 'en';
      const prevSfdxHardisLang = getEnvVar('SFDX_HARDIS_LANG') || 'en';
      // The documentation is a by-product of the backup: once it fails, the job must still end the
      // way the backup did, so the next step of the pipeline commits and pushes the org state
      const exitCodeBeforeDoc = process.exitCode;
      try {
        const config = await getConfig("user");
        const docLanguages = (getEnvVar('SFDX_DOC_LANGUAGES') || getEnvVar('PROMPTS_LANGUAGE') || config.promptsLanguage || 'en')
          .split(",")
          .map((lang: string) => lang.trim())
          .filter((lang: string) => lang !== '')
          .reverse(); // Can be 'fr,en,de' for example
        for (const langKey of docLanguages) {
          // One language failing does not keep the next ones from being generated and published
          try {
            uxLog("action", this, c.cyan(t('generatingDocInLanguage') + c.bold(langKey)));
            process.env.PROMPTS_LANGUAGE = langKey;
            process.env.SFDX_HARDIS_LANG = langKey;
            reinitI18n();

            await Project2Markdown.run(this.rebuildFullDoc ? ["--with-history"] : ["--diff-only", "--with-history"]);
            uxLog("action", this, c.cyan(t('documentationGeneratedFromRetrievedSourcesIfYou')));

            if (config.docDeployToOrg || process.env?.SFDX_HARDIS_DOC_DEPLOY_TO_ORG === "true") {
              // A failed deployment of the doc is logged and returned, not thrown
              const mkDocsToSalesforceRes: any = await MkDocsToSalesforce.run(["--type", "Monitoring"]);
              if (mkDocsToSalesforceRes?.success === false) {
                throw new SfError('The documentation could not be deployed to the org: see the deployment error in the job log');
              }
            }
            else if (config.docDeployToCloudflare || process.env?.SFDX_HARDIS_DOC_DEPLOY_TO_CLOUDFLARE === "true") {
              await MkDocsToCloudflare.run([]);
            }
            if (config.docDeployToConfluence || process.env?.SFDX_HARDIS_DOC_DEPLOY_TO_CONFLUENCE === "true") {
              await MkDocsToConfluence.run([]);
            }
          } catch (e: any) {
            await this.onDocumentationFailure(flags, langKey, e, exitCodeBeforeDoc);
          }
        }
      } catch (e: any) {
        uxLog("warning", this, c.yellow(t('errorWhileGeneratingProjectDocumentation') + e.message));
        uxLog("log", this, c.grey(e.stack));
      } finally {
        process.env.PROMPTS_LANGUAGE = prevPromptsLanguage;
        process.env.SFDX_HARDIS_LANG = prevSfdxHardisLang;
        reinitI18n();
      }
    }

    return { outputString: 'BackUp processed on org ' + flags['target-org'].getConnection().instanceUrl };
  }

  // Never throws: the error of the backup is the one the job must fail with
  private async postBackupFailureNotification(flags: any, error: any, retrieved = false) {
    await this.postFailureNotification(flags, error, 'backupFailureNotificationError', (orgMarkdown) => ({
      type: 'BACKUP',
      // After the retrieve, the metadata is backed up: only the report of the changes failed
      text: retrieved
        ? `Metadata backup of ${orgMarkdown} retrieved, but its report of the changes failed`
        : `Metadata backup failed in ${orgMarkdown}`,
      severity: 'error',
      data: {},
    }));
  }

  // A sub-command started with .run() sets process.exitCode in SfCommand.catch before throwing
  // again: catching its error is not enough, the exit code the backup had must be set back too.
  // Never throws, like the backup failure notification.
  private async onDocumentationFailure(flags: any, langKey: string, error: any, exitCodeBeforeDoc: typeof process.exitCode) {
    process.exitCode = exitCodeBeforeDoc;
    uxLog("warning", this, c.yellow(t('errorWhileGeneratingProjectDocumentation') + (error?.message || String(error))));
    uxLog("log", this, c.grey(error?.stack || ''));
    await this.postFailureNotification(flags, error, 'documentationFailureNotificationError', (orgMarkdown) => ({
      type: 'DOCUMENTATION',
      text: `Documentation of ${orgMarkdown} in language ${langKey} could not be generated or published`,
      severity: 'warning',
      data: { language: langKey },
    }));
  }

  // Never throws: a failure notification that cannot be sent is only logged
  private async postFailureNotification(
    flags: any,
    error: any,
    notifErrorKey: string,
    buildMessage: (orgMarkdown: string) => { type: 'BACKUP' | 'DOCUMENTATION'; text: string; severity: NotifSeverity; data: Record<string, any> },
  ) {
    try {
      const conn = flags['target-org']?.getConnection();
      await setConnectionVariables(conn);// Required for some notifications providers like Email
      const orgMarkdown = await getOrgMarkdown(conn?.instanceUrl);
      const errorMessage = backupErrorMessage(error);
      const { type, text, severity, data } = buildMessage(orgMarkdown);
      await NotifProvider.postNotifications({
        type,
        text,
        buttons: await getNotificationButtons(),
        attachments: [{ text: errorMessage }],
        severity,
        sideImage: 'backup',
        attachedFiles: [],
        logElements: [],
        data: { error: errorMessage, ...data },
        metrics: {},
      });
    } catch (notifError: any) {
      uxLog("warning", this, c.yellow(t(notifErrorKey, { message: notifError?.message || String(notifError) })));
    }
  }


  private async writeAgentsMd() {
    try {
      const config = await getConfig('user');
      const agentsMdResult = await writeMonitoringAgentsMd(config);
      if (agentsMdResult.updatedFiles.length > 0) {
        uxLog("action", this, c.cyan(t('monitoringAgentsMdUpdated', { files: agentsMdResult.updatedFiles.join(', ') })));
      }
      if (agentsMdResult.markersBroken) {
        uxLog("warning", this, c.yellow(t('monitoringAgentsMdMarkersBroken')));
      }
    } catch (e: any) {
      uxLog("warning", this, c.yellow(t('errorWhileWritingMonitoringAgentsMd', { message: e.message })));
    }
  }

  // The MegaLinter job of the pipeline pulls the branch after the backup: it reads this file
  private async ensureMegaLinterConfig() {
    try {
      const megaLinterConfigResult = await ensureMonitoringMegaLinterConfig();
      if (megaLinterConfigResult.status === 'created') {
        uxLog("action", this, c.cyan(t('monitoringMegaLinterConfigCreated', { file: MEGALINTER_CONFIG_FILE })));
      } else if (megaLinterConfigResult.status === 'updated') {
        uxLog("action", this, c.cyan(t('monitoringMegaLinterConfigUpdated', { file: MEGALINTER_CONFIG_FILE })));
      } else if (megaLinterConfigResult.status === 'unparsable') {
        uxLog("warning", this, c.yellow(t('monitoringMegaLinterConfigUnparsable', { file: MEGALINTER_CONFIG_FILE, message: megaLinterConfigResult.message })));
      }
    } catch (e: any) {
      uxLog("warning", this, c.yellow(t('monitoringMegaLinterConfigNotWritten', { file: MEGALINTER_CONFIG_FILE, message: e.message })));
    }
  }

  // The pipeline commits the file with the org state right after the backup (git add --all)
  private async updateGitlabCi() {
    try {
      if ((await updateMonitoringGitlabCi()) === 'updated') {
        uxLog("action", this, c.cyan(t('updatedGitlabCiYmlFile')));
      }
    } catch (e: any) {
      uxLog("warning", this, c.yellow(t('gitlabCiYmlNotUpdated', { message: e.message })));
    }
  }

  private async extractMetadatasFull(packageXmlFullFile: string, flags) {
    let packageXmlToExtract = packageXmlFullFile;
    // Filter namespaces if requested in the command
    if (this.excludeNamespaces || process.env?.SFDX_HARDIS_BACKUP_EXCLUDE_NAMESPACES === "true" || this.fullApplyFilters) {
      packageXmlToExtract = await this.buildFilteredManifestsForRetrieve(packageXmlFullFile);
      const packageXmlFullFileWithoutNamespace = 'manifest/package-all-org-items-except-namespaces.xml';
      const namespacesToFilter = (this.excludeNamespaces || process.env?.SFDX_HARDIS_BACKUP_EXCLUDE_NAMESPACES === "true") ? this.namespaces : [];
      await filterPackageXml(packageXmlFullFile, packageXmlFullFileWithoutNamespace, {
        removeNamespaces: namespacesToFilter,
        removeStandard: this.fullApplyFilters,
        removeFromPackageXmlFile: this.packageXmlToRemove,
        updateApiVersion: getApiVersion(),
      });
      packageXmlToExtract = packageXmlFullFileWithoutNamespace;
    }

    // Build packageXml chunks
    const packageElements = await parsePackageXmlFile(packageXmlToExtract);

    // Extract Data Cloud objects/fields (__dlm / __dll) so they are retrieved separately
    const dataCloudMetadataToRetrieve = await this.extractDataCloudMetadataFromElements(packageElements);

    // Handle predefined chunks
    const predefinedChunkTypes = [
      { types: ["CustomLabel"], memberMode: "*" },
      // { types: ["CustomObject", "Profile"] },
      { types: ["SharingRules", "SharingOwnerRule", "SharingCriteriaRule"] },
      { types: ["Workflow", "WorkflowAlert", "WorkflowFieldUpdate", "WorkflowRule"] }
    ]
    for (const predefinedChunkType of predefinedChunkTypes) {
      if (predefinedChunkType.types.some(mdType => Object.keys(packageElements).includes(mdType))) {
        for (const mdType of predefinedChunkType.types) {
          if (predefinedChunkType.memberMode === "*") {
            this.currentPackage[mdType] = "*";
          }
          else {
            this.currentPackage[mdType] = packageElements[mdType];
          }
          delete packageElements[mdType];
        }
        this.manageAddCurrentPackageInChunks();
      }
    }

    // Handle other chunks
    for (const metadataType of Object.keys(packageElements)) {
      const members = packageElements[metadataType];
      // If current chunk would be too big, store it then create a new one
      if ((this.currentPackageLen + members.length) > this.maxByChunk) {
        this.manageAddCurrentPackageInChunks();
      }
      // If a metadata type has too many members for a single chunk: split it into chunks !
      if (members.length > this.maxByChunk) {
        this.manageAddCurrentPackageInChunks();
        const memberChunks = Array.from({ length: Math.ceil(members.length / this.maxByChunk) }, (_, i) => members.slice(i * this.maxByChunk, (i + 1) * this.maxByChunk));
        for (const memberChunk of memberChunks) {
          this.currentPackage[metadataType] = memberChunk;
          this.manageAddCurrentPackageInChunks();
        }
      }
      // Add to current chunk
      else {
        this.currentPackage[metadataType] = members;
        this.currentPackageLen += members.length
      }
    }
    this.manageAddCurrentPackageInChunks();

    // Write chunks into package.xml files
    let pos = 0;
    const packageXmlChunkFiles: string[] = [];
    const chunksFolder = path.join("manifest", "chunks");
    await fs.ensureDir(chunksFolder);
    uxLog("action", this, c.cyan(t('buildingPackageXmlFilesForChunks', { extractPackageXmlChunks: this.extractPackageXmlChunks.length })));
    for (const packageChunk of this.extractPackageXmlChunks) {
      pos++;
      const packageChunkFileName = path.join(chunksFolder, "chunk-" + pos + ".xml");
      await writePackageXmlFile(packageChunkFileName, packageChunk);
      packageXmlChunkFiles.push(packageChunkFileName);
      uxLog("log", this, c.grey(t('chunk', { pos, packageChunkFileName })))
      for (const mdType of Object.keys(packageChunk)) {
        uxLog("log", this, c.grey(`- ${mdType} (${packageChunk?.[mdType]?.length || 0} elements)`));
      }
      uxLog("other", this, "");
    }

    // Retrieve metadatas for each chunk
    uxLog("action", this, c.cyan(t('startingTheRetrieveOfChunks', { packageXmlChunkFiles: packageXmlChunkFiles.length })));
    let posChunk = 0;
    for (const packageXmlChunkFile of packageXmlChunkFiles) {
      posChunk++;
      if (this.startChunk > posChunk) {
        uxLog("log", this, c.grey(t('skippingChunkAccordingToStartChunkOption', { posChunk, packageXmlChunkFile })));
        continue;
      }
      await this.retrievePackageXml(packageXmlChunkFile, flags);
    }

    // Retrieve Data Cloud objects/fields (__dlm / __dll) in a separate call after chunks
    await this.handleDataCloudRetrieve(null, dataCloudMetadataToRetrieve, flags);
  }

  private manageAddCurrentPackageInChunks() {
    if (Object.keys(this.currentPackage).length > 0) {
      this.extractPackageXmlChunks.push(Object.assign({}, this.currentPackage));
      this.currentPackage = {};
      this.currentPackageLen = 0;
    }
  }

  private async extractMetadatasFiltered(packageXmlFullFile: string, flags) {
    const packageXmlBackUpItemsFile = await this.buildFilteredManifestsForRetrieve(packageXmlFullFile);

    // Apply filters to package.xml
    uxLog("action", this, c.cyan(t('reducingContentOfToGenerate', { packageXmlFullFile, packageXmlBackUpItemsFile })));
    await filterPackageXml(packageXmlFullFile, packageXmlBackUpItemsFile, {
      removeNamespaces: this.namespaces,
      removeStandard: true,
      removeFromPackageXmlFile: this.packageXmlToRemove,
      updateApiVersion: getApiVersion(),
    });

    // Retrieve sfdx sources in local git repo. When the org refuses to retrieve that many files,
    // retry without the types that matter least in a backup.
    const { dropped } = await retrieveWithTruncation({
      manifestFile: packageXmlBackUpItemsFile,
      retrieve: (manifestFile, lastAttempt) => this.retrievePackageXml(manifestFile, flags, { quietOnFileLimit: !lastAttempt }),
      commandThis: this,
    });
    this.truncatedItems = dropped;
    if (Object.keys(dropped).length > 0) {
      await writeTruncatedItemsManifest(dropped);
      uxLog(
        "warning",
        this,
        c.yellow(
          t('backupIncompleteTooManyFiles', {
            count: String(countDroppedItems(dropped)),
            types: describeDroppedTypes(dropped),
            file: BACKUP_TRUNCATED_ITEMS_FILE,
            docUrl: BACKUP_TRUNCATION_DOC_URL,
          })
        )
      );
    }

    // Retrieve Data Cloud objects/fields (__dlm / __dll) in a separate call
    await this.handleDataCloudRetrieve(packageXmlFullFile, null, flags);
  }

  private async buildFilteredManifestsForRetrieve(packageXmlFullFile: string) {
    const packageXmlBackUpItemsFile = 'manifest/package-backup-items.xml';
    const packageXmlSkipItemsFile = 'manifest/package-skip-items.xml';
    if (fs.existsSync(packageXmlSkipItemsFile)) {
      uxLog(
        "log",
        this,
        c.grey(t('packageSkipItemsFoundReducing', { packageXmlSkipItemsFile, packageXmlFullFile }))
      );
      this.packageXmlToRemove = packageXmlSkipItemsFile;
    }

    // Add more metadata types to ignore using global variable MONITORING_BACKUP_SKIP_METADATA_TYPES
    const additionalSkipMetadataTypes = process.env?.MONITORING_BACKUP_SKIP_METADATA_TYPES;
    if (additionalSkipMetadataTypes) {
      uxLog(
        "log",
        this,
        c.grey(t('monitoringBackupSkipMetadataTypesFound', { types: additionalSkipMetadataTypes, packageXmlFullFile }))
      );
      let packageSkipItems = {};
      if (fs.existsSync(this.packageXmlToRemove || '')) {
        packageSkipItems = await parsePackageXmlFile(this.packageXmlToRemove || '');
      }
      for (const metadataType of additionalSkipMetadataTypes.split(',')) {
        packageSkipItems[metadataType] = ['*'];
      }
      this.packageXmlToRemove = 'manifest/package-skip-items-dynamic-do-not-update-manually.xml';
      await writePackageXmlFile(this.packageXmlToRemove, packageSkipItems);
    }
    return packageXmlBackUpItemsFile;
  }

  private async isDataCloudBackupExcluded(): Promise<boolean> {
    if (process.env?.MONITORING_BACKUP_SKIP_DATA_CLOUD === 'true') {
      return true;
    }
    const config = await getConfig('branch');
    return config.monitoringBackupSkipDataCloud === true;
  }

  // For full mode: extract Data Cloud-related metadata from packageElements in place
  private async extractDataCloudMetadataFromElements(
    packageElements: any
  ): Promise<{ objects: string[]; fields: string[]; metadataByType: Record<string, string[]> }> {
    if (await this.isDataCloudBackupExcluded()) {
      uxLog("log", this, c.grey(t('skippingDataCloudBackup')));
      return { objects: [], fields: [], metadataByType: {} };
    }
    const customObjects: string[] = packageElements['CustomObject'] || [];
    const customFields: string[] = packageElements['CustomField'] || [];
    const dataCloudObjects = customObjects.filter((obj: string) =>
      MonitorBackup.isDataCloudObjectName(obj) && !isManagedPackageMember(obj, this.namespaces)
    );
    const dataCloudFields = customFields.filter((fieldMember: string) =>
      MonitorBackup.isDataCloudObjectName(MonitorBackup.getObjectNameFromFieldMember(fieldMember)) && !isManagedPackageMember(fieldMember, this.namespaces)
    );
    const dataCloudMetadataByType: Record<string, string[]> = {};
    for (const metadataType of Object.keys(packageElements)) {
      if (MonitorBackup.isDataCloudMetadataType(metadataType)) {
        dataCloudMetadataByType[metadataType] = (packageElements[metadataType] || []).filter(
          (member: string) => !isManagedPackageMember(member, this.namespaces)
        );
      }
    }

    if (dataCloudObjects.length === 0 && dataCloudFields.length === 0 && Object.keys(dataCloudMetadataByType).length === 0) {
      return { objects: [], fields: [], metadataByType: {} };
    }
    packageElements['CustomObject'] = customObjects.filter((obj: string) => !MonitorBackup.isDataCloudObjectName(obj));
    if (packageElements['CustomObject'].length === 0) {
      delete packageElements['CustomObject'];
    }
    packageElements['CustomField'] = customFields.filter((fieldMember: string) =>
      !MonitorBackup.isDataCloudObjectName(MonitorBackup.getObjectNameFromFieldMember(fieldMember))
    );
    if (packageElements['CustomField'].length === 0) {
      delete packageElements['CustomField'];
    }
    for (const metadataType of Object.keys(dataCloudMetadataByType)) {
      delete packageElements[metadataType];
    }
    return { objects: dataCloudObjects, fields: dataCloudFields, metadataByType: dataCloudMetadataByType };
  }

  // Orchestrate Data Cloud retrieve: for filtered mode reads from full manifest, for full mode uses already-extracted members
  private async handleDataCloudRetrieve(
    packageXmlFullFile: string | null,
    dataCloudMetadata: { objects: string[]; fields: string[]; metadataByType: Record<string, string[]> } | null,
    flags: any
  ): Promise<void> {
    if (await this.isDataCloudBackupExcluded()) {
      return;
    }
    let metadata = dataCloudMetadata;
    if (!metadata) {
      // Filtered mode: read from the full manifest
      const fullPackage = await parsePackageXmlFile(packageXmlFullFile!);
      const customObjects: string[] = fullPackage['CustomObject'] || [];
      const customFields: string[] = fullPackage['CustomField'] || [];
      const metadataByType: Record<string, string[]> = {};
      for (const metadataType of Object.keys(fullPackage)) {
        if (MonitorBackup.isDataCloudMetadataType(metadataType)) {
          metadataByType[metadataType] = fullPackage[metadataType] || [];
        }
      }
      metadata = {
        objects: customObjects.filter((obj: string) =>
          MonitorBackup.isDataCloudObjectName(obj) && !isManagedPackageMember(obj, this.namespaces)
        ),
        fields: customFields.filter((fieldMember: string) =>
          MonitorBackup.isDataCloudObjectName(MonitorBackup.getObjectNameFromFieldMember(fieldMember)) && !isManagedPackageMember(fieldMember, this.namespaces)
        ),
        metadataByType: Object.fromEntries(
          Object.entries(metadataByType).map(([metadataType, members]) => [
            metadataType,
            members.filter((member: string) => !isManagedPackageMember(member, this.namespaces)),
          ])
        ),
      };
    }
    metadata = this.filterManagedPackageNamespacedDataCloudMetadata(metadata);

    const dedicatedMetadataCount = Object.values(metadata.metadataByType || {}).reduce(
      (sum: number, members: string[]) => sum + (members?.length || 0),
      0
    );
    if (metadata.objects.length === 0 && metadata.fields.length === 0 && dedicatedMetadataCount === 0) {
      return;
    }
    uxLog(
      "action",
      this,
      c.cyan(
        t('backingUpDataCloudObjectsSeparately', {
          count: metadata.objects.length + metadata.fields.length + dedicatedMetadataCount,
        })
      )
    );
    const dataCloudPackageXmlFile = 'manifest/package-backup-datacloud-items.xml';
    const dataCloudPackageXmlContent: any = {};
    if (metadata.objects.length > 0) {
      dataCloudPackageXmlContent.CustomObject = metadata.objects;
    }
    if (metadata.fields.length > 0) {
      dataCloudPackageXmlContent.CustomField = metadata.fields;
    }
    for (const metadataType of Object.keys(metadata.metadataByType || {})) {
      const members = metadata.metadataByType[metadataType] || [];
      if (members.length > 0) {
        dataCloudPackageXmlContent[metadataType] = members;
      }
    }
    await writePackageXmlFile(dataCloudPackageXmlFile, dataCloudPackageXmlContent);
    await this.retrievePackageXml(dataCloudPackageXmlFile, flags);
  }

  // quietOnFileLimit: the caller retries a retrieve refused for too many files, it is not a failure yet
  private async retrievePackageXml(packageXmlBackUpItemsFile: string, flags: any, options: { quietOnFileLimit?: boolean } = {}) {
    const nbRetrievedItems = await countPackageXmlItems(packageXmlBackUpItemsFile);
    const packageXml = await parsePackageXmlFile(packageXmlBackUpItemsFile);
    uxLog("action", this, c.cyan(t('runTheRetrieveCommandForContainingItems', { path: path.basename(packageXmlBackUpItemsFile), nbRetrievedItems })));
    const mdTypesString = Object.keys(packageXml).map((mdType) => {
      return `- ${mdType} (${packageXml?.[mdType]?.length || 0})`;
    }).join('\n');
    uxLog("log", this, c.grey(mdTypesString));
    try {
      // --json: its list of written files tells which local files the org did not return
      const retrieveResult = await execSfdxJson(
        `sf project retrieve start -x "${packageXmlBackUpItemsFile}" -o ${flags['target-org'].getUsername()} --ignore-conflicts --wait 120`,
        this,
        {
          fail: true,
          output: this.debugMode ? true : false,
          debug: this.debugMode,
        }
      );
      const retrieveFailure = retrieveFailureMessage(retrieveResult);
      if (retrieveFailure) {
        throw new SfError(retrieveFailure);
      }
      this.retrievedFiles.add(retrieveResult);
    } catch (e: any) {
      // The output of a failed --json command is a JSON document: keep its message readable
      const jsonErrorMessage = retrieveJsonErrorMessage(e);
      if (jsonErrorMessage) {
        e.message = jsonErrorMessage;
      }
      if (options.quietOnFileLimit && isRetrieveFileLimitError(e)) {
        throw e;
      }
      const failedPackageXmlContent = await fs.readFile(packageXmlBackUpItemsFile, 'utf8');
      uxLog("warning", this, c.yellow(t('backupPackageXmlThatFailedToBe') + c.grey(failedPackageXmlContent)));
      if (this.full) {
        uxLog(
          "error",
          this,
          c.red(
            c.bold(
              t('unexpectedBackupError')
            )
          )
        );
      }
      else {
        uxLog(
          "error",
          this,
          c.red(
            c.bold(
              t('crashDuringBackupExcludeMetadataTypes')
            )
          )
        );
      }
      uxLog(
        "warning",
        this,
        c.yellow(
          c.bold(
            `See troubleshooting doc at ${CONSTANTS.DOC_URL_ROOT}/salesforce-monitoring-config-home/#troubleshooting`
          )
        )
      );
      throw e;
    }
    for (const profileName of collectProfileNames(packageXml)) {
      this.profileNames.add(profileName);
    }
  }

  // Only the types that this backup retrieves are checked: its filters apply here too
  private async checkOrgListing(packageXmlFullFile: string, previousOrgManifest: any, flags: any) {
    // A manifest given by the user is not a list of the org
    if (process.env.FULL_ORG_MANIFEST_PATH) {
      return;
    }
    const conn = flags['target-org'].getConnection();
    const skipsNamespaces = !this.full || this.excludeNamespaces || process.env?.SFDX_HARDIS_BACKUP_EXCLUDE_NAMESPACES === "true";
    this.notListedItems = await checkTypesNotListed({
      previousManifest: previousOrgManifest,
      currentManifest: await parsePackageXmlFile(packageXmlFullFile),
      ignoredTypes: ORG_MANIFEST_IGNORED_TYPES,
      skipItems: this.packageXmlToRemove ? await parsePackageXmlFile(this.packageXmlToRemove) : {},
      skipNamespaces: skipsNamespaces ? this.namespaces : [],
      listMetadata: (type: string) => conn.metadata.list([{ type }], getApiVersion()),
      readMetadata: (type: string, fullNames: string[]) => conn.metadata.read(type, fullNames),
      commandThis: this,
    });
  }

  // Only the Profiles of the manifests that were retrieved: package-skip-items.xml,
  // MONITORING_BACKUP_SKIP_METADATA_TYPES and --start-chunk apply here too
  private async readCompleteProfiles(flags: any) {
    const packageDirs = (this.project?.getPackageDirectories() || []).map((dir: any) => dir.fullPath);
    const defaultPackageDir =
      (this.project?.getPackageDirectories() || []).find((dir: any) => dir.default)?.fullPath ||
      packageDirs[0] ||
      path.join(process.cwd(), 'force-app');
    // Only the profiles folders are given as the existing sources to write over: resolving every
    // file of the backup to find the Profiles takes minutes on a large org
    const profileDirs = packageDirs
      .map((packageDir: string) => path.join(packageDir, 'main', 'default', 'profiles'))
      .filter((profileDir: string) => fs.existsSync(profileDir));
    await readBackupProfiles({
      conn: flags['target-org'].getConnection(),
      profileNames: [...this.profileNames],
      outputDir: defaultPackageDir,
      packageDirs: profileDirs,
      commandThis: this,
      debug: this.debugMode,
    });
  }

  // Nothing is deleted when the run can not tell what is gone from the org. Never throws: the
  // metadata is retrieved, a cleanup that fails must not fail the backup.
  private async deleteFilesOfDeletedComponents(packageXmlFullFile: string, previousOrgManifest: any, flags: any) {
    try {
      const config = await getConfig('branch');
      let skipReason: BackupDeletionsSkipReason | null = null;
      if (isBackupDeletionsDisabled(config)) {
        skipReason = { kind: 'disabled' };
      } else if (this.startChunk > 1) {
        skipReason = { kind: 'partialRetrieve', detail: '--start-chunk' };
      } else if (process.env.FULL_ORG_MANIFEST_PATH) {
        skipReason = { kind: 'partialRetrieve', detail: 'FULL_ORG_MANIFEST_PATH' };
      } else if (!this.retrievedFiles.complete) {
        skipReason = { kind: 'noFileList' };
      }
      const packageDirs = (this.project?.getPackageDirectories() || []).map((dir: any) => dir.fullPath);
      const conn = flags['target-org'].getConnection();
      await applyBackupDeletions({
        packageDirs: packageDirs.length > 0 ? packageDirs : [path.join(process.cwd(), 'force-app')],
        retrieved: this.retrievedFiles,
        currentManifest: skipReason ? null : await parsePackageXmlFile(packageXmlFullFile),
        previousManifest: previousOrgManifest,
        skipReason,
        readMetadata: (type: string, fullNames: string[]) => conn.metadata.read(type, fullNames),
        commandThis: this,
      });
    } catch (e: any) {
      uxLog("warning", this, c.yellow(t('backupDeletionsFailed', { message: e?.message || String(e) })));
    }
  }
}
