/* jscpd:ignore-start */
import { SfCommand, Flags, requiredHubFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import { MetadataUtils } from '../../../../common/metadata-utils/index.js';
import { execSfdxJson, isCI, uxLog } from '../../../../common/utils/index.js';
import { prompts } from '../../../../common/utils/prompts.js';
import { getConfig, setConfig } from '../../../../config/index.js';
import { t } from '../../../../common/utils/i18n.js';
import { withInstallationKey } from '../../../../common/utils/installationKey.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class PackageVersionCreate extends SfCommand<any> {
  public static title = 'Create a new version of a package';

  public static description = `
## Command Behavior

**Creates a new version of a Salesforce package (2GP or Unlocked) in your Dev Hub.**

This command is a crucial step in the package development lifecycle, allowing you to iterate on your Salesforce functionalities and prepare them for deployment or distribution. It automates the process of creating a new, immutable package version.

Key functionalities:

- **Package Selection:** Prompts you to select an existing package from your \`sfdx-project.json\` file if not specified via the \`--package\` flag.
- **Installation Key:** Allows you to set an installation key (password) for the package version, protecting it from unauthorized installations. This can be provided via the \`--installkey\` flag or interactively.
- **Code Coverage:** Automatically includes code coverage checks during package version creation.
- **Post-Creation Actions:**
  - **Delete After Creation (\`--deleteafter\`):** Deletes the newly created package version immediately after its creation. This is useful for testing the package creation process without accumulating unnecessary versions.
  - **Install After Creation (\`--install\`):** Installs the newly created package version on your default Salesforce org. This is convenient for immediate testing or validation.

<details markdown="1">
<summary>Technical explanations</summary>

The command's technical implementation involves:

- **Package Directory Identification:** It identifies the package directory from your \`sfdx-project.json\` based on the selected package name.
- **Interactive Prompts:** Uses the \`prompts\` library to guide the user through package selection and installation key input if not provided as command-line arguments.
- **Configuration Persistence:** Stores the \`defaultPackageInstallationKey\` in your project's configuration (\`.sfdx-hardis.yml\`) for future use.
- **Salesforce CLI Integration:** It constructs and executes the \`sf package version create\` command, passing the package ID, installation key, and other flags.
- **\`execSfdxJson\`:** This utility is used to execute the Salesforce CLI command and capture its JSON output, which includes the \`SubscriberPackageVersionId\` of the newly created version.
- **Post-Creation Command Execution:** If \`--deleteafter\` or \`--install\` flags are set, it executes \`sf package version delete\` or delegates to \`MetadataUtils.installPackagesOnOrg\` respectively.
- **Error Handling:** Includes checks for missing package arguments and handles errors during package version creation or post-creation actions.
</details>

### Agent Mode

Use \`--agent\` to disable all interactive prompts. Required flags in agent mode:

- \`--package\`: Package name or ID to create a version for (required).
- \`--installkey\`: Optional installation key for the package version.

All interactive package selection and installation key prompts are skipped.
`;

  public static examples = [
    '$ sf hardis:package:version:create',
    '$ sf hardis:package:version:create --agent --package "My Package"',
  ];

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
    package: Flags.string({
      char: 'p',
      default: '',
      description: 'Package identifier that you want to use to generate a new package version',
    }),
    installkey: Flags.string({
      char: 'k',
      default: '',
      description: 'Package installation key',
    }),
    deleteafter: Flags.boolean({
      default: false,
      description: 'Delete package version after creating it',
    }),
    install: Flags.boolean({
      char: 'i',
      default: false,
      description: 'Install package version on default org after generation',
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

  protected package: string | null;
  protected deleteAfter = false;
  protected install = false;
  protected installKey: string | null = null;
  protected promote = false;

  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(PackageVersionCreate);
    const agentMode = flags.agent === true;
    this.package = flags.package || null;
    this.install = flags.install || false;
    this.installKey = flags.installkey || null;
    this.deleteAfter = flags.deleteafter || false;
    //this.promote = flags.promote || false;
    const debugMode = flags.debug || false;
    const config = await getConfig('project');
    // List project packages
    const packageDirectories: any[] = this.project?.getUniquePackageDirectories() || [];
    // Ask user to select package and input install key if not sent as command arguments
    if (this.package == null) {
      if (isCI || agentMode) {
        throw new SfError("You need to send argument 'package'");
      }
      const packageResponse = await prompts([
        {
          type: 'select',
          name: 'packageSelected',
          message: c.cyanBright(t('pleaseSelectPackageNotADrillCreate')),
          description: t('choosePackageToCreateNewVersionFor'),
          placeholder: t('selectAPackage'),
          choices: packageDirectories.map((packageDirectory) => {
            return {
              title: packageDirectory?.package || packageDirectory?.path || packageDirectory?.fullPath || packageDirectory?.name,
              value: packageDirectory.name,
            };
          }),
        },
        {
          type: 'text',
          name: 'packageInstallationKey',
          message: c.cyanBright(t('doYouWantToPasswordProtectPackage')),
          description: t('optionallySetPasswordForPackage'),
          placeholder: t('exMySecretPassword123'),
          initial: config.defaultPackageInstallationKey || '',
        },
      ]);
      this.package = packageResponse.packageSelected;
      this.installKey = packageResponse.packageInstallationKey;
    }
    // Identify package directory
    const pckgDirectory = packageDirectories.filter(
      (pckgDirectory) => pckgDirectory.name === this.package || pckgDirectory.package === this.package
    )[0];
    if (config.defaultPackageInstallationKey !== this.installKey && this.installKey != null) {
      await setConfig('project', {
        defaultPackageInstallationKey: this.installKey,
      });
    }
    // Create package version
    uxLog("action", this, c.cyan(t('generatingNewPackageVersionFor', { pckgDirectory: c.green(pckgDirectory.package) })));
    const createCommand =
      'sf package version create' +
      ` --package "${pckgDirectory.package}"` +
      ' --code-coverage' +
      ' --wait 60';
    const createOptions = { fail: true, output: true, debug: debugMode };
    // The key is read from a file: a command line is logged
    const createResult = this.installKey
      ? await withInstallationKey(this.installKey, (dir, env) =>
        execSfdxJson(`${createCommand} --flags-dir "${dir}"`, this, { ...createOptions, env }))
      : await execSfdxJson(`${createCommand} --installation-key-bypass`, this, createOptions);
    const latestVersion = createResult.result.SubscriberPackageVersionId;

    // If delete after is true, delete package version we just created
    if (this.deleteAfter) {
      // Delete package version
      uxLog(
        "action",
        this,
        c.cyan(`Delete new package version ${c.green(latestVersion)} of package ${c.green(pckgDirectory.package)}...`)
      );
      const deleteVersionCommand = 'sf package version delete --no-prompt --package ' + latestVersion;
      const deleteVersionResult = await execSfdxJson(deleteVersionCommand, this, {
        fail: true,
        output: true,
        debug: debugMode,
      });
      if (!(deleteVersionResult.result.success === true)) {
        throw new SfError(`Unable to delete package version ${latestVersion}`);
      }
    }
    // Install package on org just after is has been generated
    else if (this.install) {
      const packagesToInstall: any[] = [];
      const pckg: { SubscriberPackageVersionId?: string; installationkey?: string } = {
        SubscriberPackageVersionId: latestVersion,
      };
      if (this.installKey) {
        pckg.installationkey = this.installKey;
      }
      packagesToInstall.push(pckg);
      await MetadataUtils.installPackagesOnOrg(packagesToInstall, null, this, 'install');
    }

    // Return an object to be displayed with --json
    return {
      outputString: 'Generated new package version',
      packageVersionId: latestVersion,
    };
  }
}
