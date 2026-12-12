/* jscpd:ignore-start */
import { Flags } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import fs from '../../../../common/utils/fsUtils.js';
import { uxLog } from '../../../../common/utils/index.js';
import { uxLogTableWithReport } from '../../../../common/utils/filesUtils.js';
import { t } from '../../../../common/utils/i18n.js';
import { ReplacementCommandBase } from './base.js';
import { applyReplacementRules } from '../../../../common/replacementRules/engine/ruleEngine.js';
import { commitReplacementRulesChanges, listUncommittedFiles } from '../../../../common/replacementRules/utils/applyCommitUtils.js';
import type { CommandReport } from '../../../../common/docBuilder/commandScreenshots.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');
/* jscpd:ignore-end */

export default class ReplacementApply extends ReplacementCommandBase {
  public static title = 'Apply the replacement rules fixes for every org';

  public static reports: CommandReport[] = [
    {
      file: 'replacement-rules-applied',
      title: 'Changed files',
      description: 'One row per file and rule that changed it, with the detail of the change.',
    },
    {
      file: 'replacement-rules-apply-skipped',
      title: 'Rules left to the deployments',
      description: 'One row per rule not written in the files, with the reason: its result depends on the target org, or it is turned off.',
    },
  ];

  public static description = `
## Command Behavior

**Writes in the local files the replacement rules whose result is the same for every org, and keeps the changes. With \`--commit\`, commits them.**

Use it to fix the sources once for good instead of at every deployment: elements Salesforce dropped from the Metadata API, user permissions that no longer exist, a fixed text or value the project always wants.

- Applied: the rules of \`config/.sfdx-hardis.yml\` with a single \`value\` (or no value, \`xml-remove\`), the built-in rules of elements Salesforce dropped (\`removedIn\`), whatever the API version, and the user permissions Salesforce dropped and never brought back.
- Left to the deployments, and listed in the report with the reason: rules reading a secret, rules with a value per org, rules with a branch filter, rules defined or changed in a branch config file or in the issue, built-in rules removing elements too new for older orgs (removing them from git would take them from the newer orgs too), the agent running user, rules turned off. When the issue cannot be read (no connection to the git provider), the rules of the project file are left out too: the issue may turn them off or change them.
- Refused: a \`text\` rule whose value contains what it finds, because it would change the file again at every run.
- \`--package-xml\` restricts the files to the components of a package.xml. Without it, every file of the package directories is processed.
- \`--commit\` commits the changed files, and only them, in one commit. Nothing is pushed.
- \`skipReplacementRules: true\` in \`config/.sfdx-hardis.yml\` or \`SFDX_HARDIS_SKIP_REPLACEMENT_RULES=true\` turns it off.

It is also a cleaning of \`hardis:work:save\`: add \`replacementRules\` to \`autoCleanTypes\`, and the save commits the fixes with the other cleaned files.

See [Replacement rules](https://sfdx-hardis.cloudity.com/salesforce-devops-config-replacement-rules/#apply-the-fixes-for-every-org) for the full reference.

### Agent Mode

\`\`\`sh
sf hardis:project:replacement:apply --agent --commit --json
\`\`\`

The command never prompts, with or without \`--agent\`: nothing is committed unless \`--commit\` is passed.

<details markdown="1">
<summary>Technical explanations</summary>

- Runs the engine of the deployments (\`applyReplacementRules\`) with \`permanent: true\` (no target org, no API version) and \`persist: true\` (no backup, no restore).
- Every branch config file and the issue are read only to find the rules they define or change: the result is the same on every branch.
- The JSON result lists \`results\`, \`appliedRules\`, \`skippedRules\` (id, reason, detail), \`warnings\`, \`changedFiles\` and \`commit\` (hash or null).
</details>
`;

  public static examples = [
    '$ sf hardis:project:replacement:apply',
    '$ sf hardis:project:replacement:apply --commit',
    '$ sf hardis:project:replacement:apply --package-xml manifest/package.xml',
    '$ sf hardis:project:replacement:apply --agent --commit --json',
  ];

  public static flags: any = {
    'package-xml': Flags.string({
      multiple: true,
      description: 'Only the files of the components of this package.xml. Can be passed several times',
    }),
    commit: Flags.boolean({
      default: false,
      description: 'Commit the changed files in one commit (never pushed)',
    }),
    /* jscpd:ignore-start */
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
    /* jscpd:ignore-end */
  };

  public static requiresProject = true;

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(ReplacementApply);
    const packageXmlFiles: string[] = flags['package-xml'] || [];
    for (const packageXmlFile of packageXmlFiles) {
      if (!fs.existsSync(packageXmlFile)) {
        throw new SfError(t('fileNotFound', { filePath: packageXmlFile }));
      }
    }
    const uncommittedBefore = flags.commit ? await listUncommittedFiles() : null;
    const session = await applyReplacementRules({
      targetBranch: null,
      packageXmlFiles: packageXmlFiles.length > 0 ? packageXmlFiles : undefined,
      write: true,
      persist: true,
      permanent: true,
      commandThis: this,
    });
    const report = session.report;
    const changedRows = report.results
      .filter((result) => result.status === 'changed')
      .map((result) => ({ file: result.file, rule: result.ruleId, detail: result.detail || '' }));
    const changedFiles = [...new Set(changedRows.map((row) => row.file))];
    if (changedRows.length > 0) {
      await uxLogTableWithReport(this, changedRows, ['file', 'rule', 'detail'], { fileNamePrefix: 'replacement-rules-applied' });
    } else if (!report.skipped || report.skipped === 'no-rules') {
      uxLog('log', this, c.grey(t('replacementRulesApplyNothing')));
    }
    const skippedRows = (report.skippedRules || []).map((rule) => ({ rule: rule.id, origins: rule.origins.join(', '), reason: rule.detail }));
    if (skippedRows.length > 0) {
      await uxLogTableWithReport(this, skippedRows, ['rule', 'origins', 'reason'], { fileNamePrefix: 'replacement-rules-apply-skipped' });
    }
    const commit = flags.commit ? await commitReplacementRulesChanges(changedFiles, uncommittedBefore, this) : null;
    return {
      outputString: `${report.appliedRules.length} replacement rules changed ${changedFiles.length} files`,
      results: report.results as any,
      appliedRules: report.appliedRules as any,
      skippedRules: (report.skippedRules || []) as any,
      warnings: report.warnings as any,
      changedFiles,
      commit,
      skipped: report.skipped || null,
    };
  }
}
