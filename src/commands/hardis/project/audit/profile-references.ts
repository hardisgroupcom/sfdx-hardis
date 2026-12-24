/* jscpd:ignore-start */
import { SfCommand, Flags, requiredOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import fs from '../../../../common/utils/fsUtils.js';
import { isCI, uxLog, uxLogTable } from '../../../../common/utils/index.js';
import { generateCsvFile, generateReportPath } from '../../../../common/utils/filesUtils.js';
import {
  findProfileReferenceIssues,
  getProfileName,
  readLocalComponentKeys,
  readOrgReferences,
  readProfileReferences,
  summarizeProfileReferences,
} from '../../../../common/utils/profileReferencesUtils.js';
import { globMetadataInPackageDirectories } from '../../../../common/utils/projectUtils.js';
import { prompts } from '../../../../common/utils/prompts.js';
import { t } from '../../../../common/utils/i18n.js';
import type { CommandReport } from '../../../../common/docBuilder/commandScreenshots.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class ProfileReferences extends SfCommand<any> {
  public static title = 'Audit Profile references missing in an org';

  public static reports: CommandReport[] = [
    {
      file: 'profile-references',
      title: 'Profile references',
      description: 'One row per component a Profile refers to that the org does not have, with its Profile section and whether the local sources have it, to know what to remove before deploying.',
    },
  ];

  public static description = `
## Command Behavior

**Lists what the Profiles of your project refer to and that does not exist in an org, so you know what to remove from a Profile before you deploy it there.**

Use it when the deployment of a Profile fails with errors like \`In field: field - no CustomField named X found\`, or before deploying a Profile to an org that does not have every package or feature of the org it comes from. A deployment shows these errors a few at a time, this command shows all of them at once.

The command only reports: it never changes the Profiles nor the org.

Each reference found has a status:

- \`missing\`: the org does not have the component, and your project can not deploy it: the local sources do not have it, or it is a standard or managed component. Remove the entry from the Profile, or install the package or enable the feature that brings the component.
- \`only-in-local-sources\`: the org does not have the component, but your project does. The deployment works if the component is deployed before the Profile or with it. Check it when you deploy only a part of the project (delta deployment). An Agentforce agent must be published in the org before the Profile is deployed.
- \`not-verified\`: the org could not tell. The logs give the reason.

These sections of a Profile are checked: \`agentAccesses\`, \`applicationVisibilities\`, \`categoryGroupVisibilities\`, \`classAccesses\`, \`customMetadataTypeAccesses\`, \`customPermissions\`, \`customSettingAccesses\`, \`externalDataSourceAccesses\`, \`fieldPermissions\`, \`flowAccesses\`, \`layoutAssignments\`, \`loginFlows\`, \`objectPermissions\`, \`pageAccesses\`, \`recordTypeVisibilities\`, \`servicePresenceStatusAccesses\`, \`tabVisibilities\` and \`userPermissions\`.

Standard tabs (\`standard-*\`) are not checked, because an org only lists the ones the connected user can see.

The connected user must be able to read the setup of the org (System Administrator or equivalent).

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:audit:profile-references --agent --profiles Admin --target-org myorg@example.com
\`\`\`

In agent mode:

- The selection of the Profiles is skipped. All the Profiles of the project are checked when \`--profiles\` is not provided.
- \`--json\` gives the list of references (\`issues\`) and the count of each section (\`summary\`).

<details markdown="1">
<summary>Technical explanations</summary>

- **Profiles:** The Profile files are searched in the package directories of \`sfdx-project.json\` and parsed locally.
- **Objects:** \`EntityDefinition\` is queried with the Tooling API, for objects, custom metadata types and custom settings.
- **Fields:** They are queried in \`FieldDefinition\` for each object, completed by a describe of the object when some are not found.
- **User permissions:** They are read from the \`Permissions<Name>\` fields of the \`PermissionSet\` describe.
- **Other components:** They are read with SOQL for Apex classes, Visualforce pages and custom permissions, and with the Metadata API list for the others, completed by queries on \`RecordType\` and \`Layout\` for managed packages. Agents are listed as \`Bot\` and as \`AiAgentDefinition\` (API 68.0).
- **Admin Profile of the org:** What these reads do not find is searched in the System Administrator Profile of the org, read with the Metadata API. A Profile has names that no query returns, like \`Case.ClosedOnCreate\`.
- **Local sources:** The components of the package directories are resolved with the Salesforce metadata registry. Standard and managed components do not count, because deploying their files does not add them in an org.
- **No cache:** The org is read again at each run.
</details>
`;

  public static examples = [
    '$ sf hardis:project:audit:profile-references',
    '$ sf hardis:project:audit:profile-references --profiles Admin --target-org my-sandbox',
    '$ sf hardis:project:audit:profile-references --profiles "Admin,Sales User" --target-org my-sandbox',
    '$ sf hardis:project:audit:profile-references --agent --profiles Admin --target-org my-sandbox --json',
  ];

  public static flags: any = {
    profiles: Flags.string({
      char: 'p',
      description: 'Profiles to check: names or paths of .profile-meta.xml files, separated by commas. If not provided, they are asked, or all checked in CI and agent mode',
    }),
    outputfile: Flags.string({
      char: 'f',
      description: 'Force the path and name of output report file. Must end with .csv',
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
    'target-org': requiredOrgFlagWithDeprecations,
  };

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;
  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(ProfileReferences);
    const conn = flags['target-org'].getConnection();
    const profileFiles = await this.selectProfileFiles(flags.profiles, flags.agent === true);

    uxLog('action', this, c.cyan(t('readingProfilesReferences', { count: profileFiles.length })));
    const references = (await Promise.all(profileFiles.map((file) => readProfileReferences(file)))).flat();
    const localKeys = await readLocalComponentKeys();

    uxLog('action', this, c.cyan(t('comparingProfileReferencesWithOrg', { count: references.length, org: conn.instanceUrl })));
    const orgReferences = await readOrgReferences(conn, references, this);
    const issues = findProfileReferenceIssues(references, orgReferences, localKeys);
    const summary = summarizeProfileReferences(references, issues);
    const countStatus = (status: string) => issues.filter((issue) => issue.status === status).length;
    const missing = countStatus('missing');
    const onlyInLocalSources = countStatus('only-in-local-sources');
    const notVerified = countStatus('not-verified');

    let reportFiles: any = {};
    if (issues.length > 0) {
      const outputFile = await generateReportPath('profile-references', flags.outputfile || '');
      reportFiles = await generateCsvFile(issues, outputFile, { fileTitle: t('profileReferencesReportTitle') });
    }

    uxLog('action', this, c.cyan(t('profileReferencesSummary')));
    uxLogTable(this, summary);
    if (onlyInLocalSources > 0) {
      uxLog('log', this, c.grey(t('profileReferencesInLocalSources', { count: onlyInLocalSources })));
    }
    if (notVerified > 0) {
      uxLog('warning', this, c.yellow(t('profileReferencesNotVerified', { count: notVerified })));
    }
    const message = missing > 0 ? t('profileReferencesMissing', { count: missing }) : t('profileReferencesNoneMissing');
    if (missing > 0) {
      uxLog('warning', this, c.yellow(message));
    } else {
      uxLog('success', this, c.green(message));
    }

    // Return an object to be displayed with --json
    return {
      outputString: message,
      profiles: profileFiles.map((file) => getProfileName(file)),
      missing,
      onlyInLocalSources,
      notVerified,
      summary,
      issues,
      reportFiles,
    } as any;
  }

  private async selectProfileFiles(profilesFlag: string | undefined, agentMode: boolean): Promise<string[]> {
    const projectFiles = (await globMetadataInPackageDirectories('**/*.profile-meta.xml')).sort();
    const requested = (profilesFlag || '').split(',').map((profile) => profile.trim()).filter(Boolean);
    if (requested.length > 0) {
      return [...new Set(requested.flatMap((profile) => this.findProfileFiles(profile, projectFiles)))];
    }
    if (projectFiles.length === 0) {
      throw new SfError(t('noProfileFoundInTheProject'));
    }
    if (isCI || agentMode) {
      return projectFiles;
    }
    const response = await prompts({
      type: 'multiselect',
      name: 'profiles',
      message: c.cyanBright(t('selectProfilesToCompareWithOrg')),
      description: t('selectProfilesToCompareWithOrgDescription'),
      choices: projectFiles.map((file) => ({ title: getProfileName(file), description: file, value: file })),
    });
    if (!response.profiles?.length) {
      throw new SfError(t('noProfileSelected'));
    }
    return response.profiles;
  }

  // The same Profile can be in several package directories
  private findProfileFiles(profile: string, projectFiles: string[]): string[] {
    if (profile.endsWith('.profile-meta.xml') && fs.existsSync(profile)) {
      return [profile];
    }
    const files = projectFiles.filter((file) => getProfileName(file).toLowerCase() === profile.toLowerCase());
    if (files.length === 0) {
      throw new SfError(t('profileFileNotFoundInProject', { profile }));
    }
    return files;
  }
}
