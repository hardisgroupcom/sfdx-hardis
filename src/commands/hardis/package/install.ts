/* jscpd:ignore-start */
import { AsyncCommand } from '../../../common/utils/asyncCommand.js';
import { Flags, requiredOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import { httpGet } from '../../../common/utils/httpUtils.js';
import c from 'chalk';
import fs from '../../../common/utils/fsUtils.js';
import * as path from 'path';
// import * as packages from '../../../../defaults/packages.json'
import { MetadataUtils } from '../../../common/metadata-utils/index.js';
import { isCI, uxLog } from '../../../common/utils/index.js';
import { managePackageConfig } from '../../../common/utils/orgUtils.js';
import { samePackageId } from '../../../common/utils/packageId.js';
import { runAsyncPackageInstall } from '../../../common/utils/asyncPackageInstall.js';
import { prompts } from '../../../common/utils/prompts.js';
import { PACKAGE_ROOT_DIR } from '../../../settings.js';
import { WebSocketClient } from '../../../common/websocketClient.js';
import { t } from '../../../common/utils/i18n.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class PackageVersionInstall extends AsyncCommand {
  public static title = 'Install packages in an org';

  public static description = `Install a package in an org using its id (starting with **04t**)

Assisted menu to propose to update \`installedPackages\` property in \`.sfdx-hardis.yml\`

By default, Hardis waits for installation and checks the installed version. If a request is still pending after a timeout, check it with **sf package install report** before retrying.

### Asynchronous installation

Use **--async --package 04t... --approve** for one version. Approval includes enabling external sites
requested by the package. Run **--resume** on the same project and org to check once. Add
**--job-id 0Hf...** to confirm the saved installation request ID. If Hardis did not save the ID, compare the request in Salesforce with your local records manually. Do not supply an ID, remove the lock or resubmit.
Resume each installation to completion before submitting the next package in a bundle.

### Agent Mode

Use \`--agent\` to disable all interactive prompts. Required flags in agent mode:

- \`--package\`: Package Version Id to install (starting with 04t). Required unless resuming.
- \`--installationkey\`: Optional installation key for the package.

All interactive package selection prompts are skipped. The \`managePackageConfig\` step is also skipped.
`;

  public static examples = [
    '$ sf hardis:package:install',
    '$ sf hardis:package:install --agent --package 04t...',
    '$ sf hardis:package:install --async --package 04t... --approve',
    '$ sf hardis:package:install --resume --job-id 0Hf...',
  ];

  // public static args = [{name: 'file'}];

  public static flags: any = {
    async: Flags.boolean({
      description: t('asyncPackageSubmit'),
      dependsOn: ['package', 'approve'],
    }),
    approve: Flags.boolean({
      description: t('asyncPackageApprove'),
      dependsOn: ['async'],
    }),
    resume: Flags.boolean({
      description: t('asyncPackageResume'),
      exclusive: ['async', 'package', 'approve'],
    }),
    'job-id': Flags.string({
      description: t('asyncPackageJobId'),
      dependsOn: ['resume'],
    }),
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    package: Flags.string({
      char: 'p',
      description: 'Package Version Id to install (04t...)',
    }),
    debug: Flags.boolean({
      char: 'd',
      default: false,
      description: messages.getMessage('debugMode'),
    }),
    websocket: Flags.string({
      description: messages.getMessage('websocket'),
    }),
    installationkey: Flags.string({
      // oclif prints the conflicting flag's value. Keep the key out of parse errors.
      exclusive: ['resume'],
      char: 'k',
      default: '',
      description: messages.getMessage('packageInstallationKey'),
    }),
    skipauth: Flags.boolean({
      description: 'Skip authentication check when a default username is required',
    }),
    'target-org': requiredOrgFlagWithDeprecations,
  };

  /* jscpd:ignore-end */

  protected allPackagesFileName = path.join(PACKAGE_ROOT_DIR, 'defaults/packages.json');
  protected sfdxProjectJsonFileName = path.join(process.cwd(), 'sfdx-project.json');

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(PackageVersionInstall);
    const agentMode = flags.agent === true;
    if (flags.async || flags.resume) {
      const org = flags['target-org'];
      if (!org.getUsername()) throw new SfError(t('asyncJobMissing'));
      const result = await runAsyncPackageInstall(org, flags, !isCI && !agentMode, async () => {
        try {
          return await MetadataUtils.listInstalledPackages(org.getUsername(), this, { failOnListError: 'refresh' });
        } catch {
          throw new SfError(t(flags.resume ? 'packageInstallRefreshFailed' : 'packageInstallListFailed'));
        }
      }, async (rows, version, configure) => {
        if (configure) {
          await managePackageConfig(rows, [{ SubscriberPackageVersionId: version }], false, t('packageInstallConfigSaveFailed'));
        }
        WebSocketClient.sendRefreshPipelineMessage();
      });
      const hint = result.done ? '' : ' (sf hardis:package:install --resume --job-id ' + result.id + ')';
      uxLog('log', this, [result.id, result.status].filter(Boolean).join(' ') + hint);
      if (result.status === 'ERROR') process.exitCode = 1;
      return { ...result, success: 'success' in result && result.done ? result.success : null };
    }
    const packagesRaw = await fs.readFile(this.allPackagesFileName, 'utf8');
    const packages = JSON.parse(packagesRaw);
    const packageId = flags.package?.trim() || null;
    const packagesToInstall: any[] = [];

    // In agent mode, require the --package flag
    if (agentMode && (packageId == null || !packageId.startsWith('04t'))) {
      throw new SfError("In agent mode, --package flag with a valid package version id (starting with 04t) is required.");
    }

    // If no package Id is sent, ask user what package he/she wants to install
    if (!isCI && !agentMode && (packageId == null || !packageId.startsWith('04t'))) {
      const allPackages = packages.map((pack) => ({
        title: `${c.yellow(pack.name)} - ${pack.repoUrl || 'Bundle'}`,
        value: pack,
      }));
      allPackages.push({ title: t('choiceOther'), value: 'other' });
      const packageResponse = await prompts({
        type: 'select',
        name: 'value',
        message: c.cyanBright(
          `Please select the package you want to install on org  ${c.green(flags['target-org'].getUsername())}`
        ),
        description: t('chooseWhichPackageToInstall'),
        placeholder: t('selectAPackage'),
        choices: allPackages,
        initial: 0,
      });
      if (packageResponse.value === 'other') {
        const packageDtlResponse = await prompts([
          {
            type: 'text',
            name: 'value',
            message: c.cyanBright(
              'What is the id of the Package Version to install ? (starting with 04t)\nYou can find it using tooling api request ' +
              c.bold('Select Id,SubscriberPackage.Name,SubscriberPackageVersionId from InstalledSubscriberPackage')
            ),
            description: t('enterThePackageVersionId'),
            placeholder: t('exPackageVersionId'),
          },
          {
            type: 'text',
            name: 'installationkey',
            sensitive: true,
            message: c.cyanBright(t('enterPackagePasswordOrLeaveEmpty')),
            description: t('provideInstallationPasswordIfProtected'),
            placeholder: t('exMypassword123'),
          },
        ]);
        const pckg: { SubscriberPackageVersionId?: string; installationkey?: string } = {
          SubscriberPackageVersionId: String(packageDtlResponse.value ?? '').trim(),
        };
        if (packageDtlResponse.installationkey) {
          pckg.installationkey = packageDtlResponse.installationkey;
        }
        packagesToInstall.push(pckg);
      } else if (packageResponse.value.bundle) {
        // Package bundle selected
        const packagesToAdd = packageResponse.value.packages.map((packageId) => {
          return packages.filter((pckg) => pckg.package === packageId)[0];
        });
        packagesToInstall.push(...packagesToAdd);
      } else {
        // Single package selected
        packagesToInstall.push(packageResponse.value.package);
      }
    } else {
      const pckg: { SubscriberPackageVersionId: string; installationkey?: string } = {
        SubscriberPackageVersionId: packageId || '',
      };
      if (flags.installationkey) {
        pckg.installationkey = flags.installationkey;
      }
      packagesToInstall.push(pckg);
    }

    // Complete packages with remote information
    const packagesToInstallCompleted = await Promise.all(
      packagesToInstall.map(async (pckg) => {
        if (pckg.SubscriberPackageVersionId == null) {
          const configResp = await httpGet(pckg.configUrl, { responseType: 'json' });
          const packageAliases = configResp.data.packageAliases || [];
          pckg.SubscriberPackageName = pckg.package;
          if (pckg.package.includes('@')) {
            pckg.SubscriberPackageVersionId = packageAliases[pckg.package];
          } else {
            // use last occurrence of package alias
            for (const packageAlias of Object.keys(packageAliases)) {
              if (packageAlias.startsWith(pckg.package)) {
                pckg.SubscriberPackageName = packageAlias;
                pckg.SubscriberPackageVersionId = packageAliases[packageAlias];
              }
            }
          }
        }
        return pckg;
      })
    );
    // Install packages
    const targetUsername = flags['target-org'].getUsername();
    const versionsToVerify: string[] = [];
    await MetadataUtils.installPackagesOnOrg(packagesToInstallCompleted, targetUsername, this, 'install', {
      failOnListError: true,
      onInstalled: (versionId) => versionsToVerify.push(versionId),
    });
    let installedPackages: any[];
    try {
      installedPackages = await MetadataUtils.listInstalledPackages(targetUsername, this, { failOnListError: 'refresh' });
    } catch (error) {
      // The raw CLI error includes its arguments and arbitrary stdout/stderr in JSON mode.
      const code = (error as { code?: unknown })?.code;
      const cause = new Error('sf package installed list' + (typeof code === 'number' ? ` (exit ${code})` : ''));
      throw new SfError(t('packageInstallRefreshFailed'), undefined, undefined, cause);
    }
    if (versionsToVerify.length && !installedPackages.length) {
      throw new SfError(t('packageInstallRefreshEmpty'));
    }
    if (versionsToVerify.some((id) => !installedPackages.some((row) => samePackageId(id, row?.SubscriberPackageVersionId)))) {
      throw new SfError(t('packageInstallVersionMissing'));
    }
    uxLog("other", this, c.italic(c.grey(t('newPackageListOnOrg') + JSON.stringify(installedPackages, null, 2))));

    if (!isCI && !agentMode) {
      // Manage package install config storage
      await managePackageConfig(installedPackages, packagesToInstallCompleted, false, t('packageInstallConfigSaveFailed'));
    }
    WebSocketClient.sendRefreshPipelineMessage();
    // Return an object to be displayed with --json
    return { outputString: 'Installed package(s)' };
  }
}
