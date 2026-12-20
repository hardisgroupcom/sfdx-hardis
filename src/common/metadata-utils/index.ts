import type { ExecFileOptions } from 'node:child_process';
import { InstallationKeyFormatError, withInstallationKey } from '../utils/installationKey.js';
import { runSilentCommand } from '../utils/silentCommandUtils.js';
import { whichSync } from '../utils/whichUtils.js';
import { SfError } from '@salesforce/core';
import c from 'chalk';
import AdmZip from 'adm-zip';
import { MetadataResolver } from '@salesforce/source-deploy-retrieve';
import fs from '../utils/fsUtils.js';
import { samePackageId } from '../utils/packageId.js';
import { waitForPackageInstall } from './packageInstallWait.js';
import * as path from 'path';
import sortArray from '../utils/sortArray.js';
import {
  elapseEnd,
  elapseStart,
  execCommand,
  execSfdxJson,
  filterPackageXml,
  git,
  isGitRepo,
  sortCrossPlatform,
  uxLog,
} from '../utils/index.js';
import { getApiVersion } from '../../config/index.js';
import { PACKAGE_ROOT_DIR } from '../../settings.js';
import { getCache, setCache } from '../cache/index.js';
import { buildOrgManifest } from '../utils/deployUtils.js';
import { listMajorOrgs } from '../utils/orgConfigUtils.js';
import { METADATA_DOC_GLOB_IGNORE_PATTERNS, PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS, getSfdxProjectPackageDirectories, isSfdxProject } from '../utils/projectUtils.js';
import { prompts } from '../utils/prompts.js';
import { parsePackageXmlFile } from '../utils/xmlUtils.js';
import { listMetadataTypes } from './metadataList.js';
import { chunkArray } from './crudMetadataApi.js';
import { FileStatusResult } from 'simple-git';
import { glob, escape as globEscape } from 'glob';
import { t } from '../utils/i18n.js';

// Maximum number of metadata names matched by a single glob expression, to keep the alternation
// pattern (and the regular expression built from it) at a reasonable size
const MAX_GLOB_ALTERNATION_SIZE = 500;

class MetadataUtils {
  // Describe packageXml <=> metadata folder correspondance

  public static listMetadatasNotManagedBySfdx() {
    return [
      'ApexEmailNotifications',
      'AppMenu',
      'AppointmentSchedulingPolicy',
      'Audience',
      'BlacklistedConsumer',
      'ConnectedApp',
      'CustomIndex',
      'ForecastingType',
      'IframeWhiteListUrlSettings',
      'ManagedContentType',
      'NotificationTypeConfig',
      'Settings',
      'TopicsForObjects',
    ];
  }

  // Get default org that is currently selected for user
  public static async getCurrentOrg() {
    const displayOrgCommand = 'sf org display';
    const displayResult = await execSfdxJson(displayOrgCommand, this, {
      fail: false,
      output: false,
    });
    if (displayResult?.result?.id) {
      return displayResult.result;
    }
    return null;
  }

  // List local orgs for user
  public static async listLocalOrgs(type = 'any', options: any = {}) {
    const quickListParams = options?.quickOrgList === true ? ' --skip-connection-status' : '';
    const orgListCommand = `sf org list${quickListParams}`;
    let orgListResult = options.useCache === false ? null : await getCache(orgListCommand, null);
    if (orgListResult == null) {
      orgListResult = await execSfdxJson(orgListCommand, this);
      await setCache(orgListCommand, orgListResult);
    }
    // All orgs
    if (type === 'any') {
      return orgListResult?.result || [];
    }
    // Sandbox
    else if (type === 'sandbox') {
      return (
        orgListResult?.result?.nonScratchOrgs?.filter((org: any) => {
          return org.loginUrl.includes('--') || org.loginUrl.includes('test.salesforce.com');
        }) || []
      );
    }
    // Sandbox
    else if (type === 'devSandbox') {
      const orgListSorted = sortArray(orgListResult?.result?.nonScratchOrgs || [], {
        by: ['instanceUrl', 'username', 'alias'],
        order: ['asc', 'asc', 'asc'],
      });
      const allSandboxes =
        orgListSorted.filter((org: any) => {
          return org.loginUrl.includes('--') || org.loginUrl.includes('test.salesforce.com');
        }) || [];
      const majorOrgs = await listMajorOrgs();
      const devSandboxes = allSandboxes.filter((org: any) => {
        return (
          majorOrgs.filter(
            (majorOrg) =>
              majorOrg.targetUsername === org.username ||
              (majorOrg.instanceUrl === org.instanceUrl && !majorOrg.instanceUrl.includes('test.salesforce.com'))
          ).length === 0
        );
      });
      return devSandboxes;
    }
    // scratch
    else if (type === 'scratch') {
      return (
        orgListResult?.result?.scratchOrgs?.filter((org: any) => {
          return (
            org.status === 'Active' &&
            (options.devHubUsername && org.devHubUsername !== options.devHubUsername ? false : true)
          );
        }) || []
      );
    }
    return [];
  }

  // List installed packages on a org
  public static async listInstalledPackages(orgAlias: string | null = null, commandThis: any, options: { failOnListError?: boolean | 'refresh' } = {}): Promise<any[]> {
    let listCommand = 'sf package installed list';
    if (orgAlias != null) {
      listCommand += ` --target-org ${orgAlias}`;
    }
    try {
      const alreadyInstalled = await execSfdxJson(listCommand, commandThis, {
        fail: true,
        output: options.failOnListError !== 'refresh',
      });
      return alreadyInstalled?.result || [];
    } catch (e) {
      if (options.failOnListError === 'refresh') {
        throw e;
      }
      if (options.failOnListError) {
        const cause = e instanceof Error ? e : new Error(String(e));
        uxLog("error", commandThis, c.red(cause.message));
        throw new SfError(t("packageInstallListFailed"), undefined, undefined, cause);
      }
      uxLog(
        "warning",
        this,
        c.yellow(
          `Unable to list installed packages: This is probably a @salesforce/cli bug !\n${(e as Error).message}\n${(e as Error).stack
          }`
        )
      );
      globalThis.workaroundCliPackages = true;
      return [];
    }
  }

  // Install package on existing org
  public static async installPackagesOnOrg(
    packages: any[],
    orgAlias: string | null = null,
    commandThis: any = null,
    context = 'none',
    options: { failOnListError?: boolean; onInstalled?: (versionId: string) => void } = {}
  ) {
    uxLog("action", commandThis, c.cyan(`Listing packages installed on ` + (orgAlias ? c.green(orgAlias) : 'current org') + '...'));
    const alreadyInstalled = await MetadataUtils.listInstalledPackages(orgAlias, this, options);
    if (!options.failOnListError && globalThis?.workaroundCliPackages === true) {
      uxLog(
        "warning",
        commandThis,
        c.yellow(`Skip packages installation because of a @salesforce/cli bug.
Until it is solved, please install packages manually in target org if necessary.
Issue tracking: https://github.com/forcedotcom/cli/issues/2426`)
      );
      return;
    }
    for (const package1 of packages) {
      if (
        !alreadyInstalled.some(
          (installedPackage: any) => samePackageId(package1.SubscriberPackageVersionId, installedPackage?.SubscriberPackageVersionId)
        )
      ) {
        if (context === 'scratch' && package1.installOnScratchOrgs === false) {
          uxLog(
            "log",
            commandThis,
            c.grey(
              `Skip installation of ${c.green(
                package1.SubscriberPackageName
              )} as it is configured to not be installed on scratch orgs`
            )
          );
          continue;
        }
        if (context === 'deploy' && package1.installDuringDeployments === false) {
          uxLog(
            "log",
            commandThis,
            c.grey(
              `Skip installation of ${c.green(
                package1.SubscriberPackageName
              )} as it is configured to not be installed on scratch orgs`
            )
          );
          continue;
        }
        uxLog(
          "log",
          commandThis,
          c.cyan(
            `Installing package ${c.green(
              `${c.bold(package1.SubscriberPackageName || '')} - ${c.bold(package1.SubscriberPackageVersionName || '')}`
            )}...`
          )
        );
        if (package1.SubscriberPackageVersionId == null) {
          throw new SfError(
            c.red(
              `[sfdx-hardis] You must define ${c.bold(
                'SubscriberPackageVersionId'
              )} in .sfdx-hardis.yml (in installedPackages property)`
            )
          );
        }
        const securityType = package1.SecurityType || 'AdminsOnly';
        const args = [
          'package', 'install', '--package', package1.SubscriberPackageVersionId,
          '--no-prompt', '--security-type', securityType, '--wait', '0', '--publish-wait', '0', '--json',
        ];
        if (orgAlias != null) {
          args.push('-u', orgAlias);
        }
        const key = String(package1.installationkey ?? '');
        const packageInstallCommand = ['sf', ...args].join(' ') + (key ? ' --installationkey [REDACTED]' : '');
        elapseStart(`Install package ${package1.SubscriberPackageName}`);
        try {
          const deadline = Date.now() + 60 * 60_000;
          const response = await execCommand(packageInstallCommand, null, {
            fail: true,
            output: true,
          }, key ? opts => installWithKey(args, key, opts) : undefined);
          // The keyed submission has already removed its flags directory before polling.
          const pending = installRequest(response.result);
          const version = package1.SubscriberPackageVersionId;
          let status = pending?.Status;
          if (pending?.SubscriberPackageVersionKey != null && !samePackageId(pending.SubscriberPackageVersionKey, version)) {
            status = 'UNVERIFIED';
          } else if (pending?.Id && (status === 'IN_PROGRESS' || status === 'UNKNOWN')) {
            status = await waitForPackageInstall(findSfExecutable(), pending.Id, version, orgAlias, deadline);
          }
          if (status === 'ERROR') throw new SfError(t('asyncPackageFailed'));
          if ((pending && status !== 'SUCCESS') || response.jsonParseError) {
            const safeTarget = !orgAlias || /^[a-zA-Z0-9_][a-zA-Z0-9_.@+-]*$/.test(orgAlias);
            const reportCommand = pending?.Id && safeTarget
              ? `sf package install report --request-id ${pending.Id}${orgAlias ? ` --target-org ${orgAlias}` : ''}` : undefined;
            throw SfError.create({
              name: 'PackageInstallStillRunning',
              message: reportCommand
                ? t('packageInstallStillRunningAfterWait', {
                  reportCommand, defaultValue: 'Package installation is still pending. Check its status with {{reportCommand}}.',
                })
                : t('packageInstallPendingCheckOrg', {
                  defaultValue: 'Package installation is still pending. Check the target org before retrying.',
                }),
              data: { requestId: pending?.Id, reportCommand },
            });
          }
          options.onInstalled?.(package1.SubscriberPackageVersionId);
        } catch (ex: any) {
          const reason = key ? ex.reason : classifyInstallFailure(ex.message ?? '');
          if (reason === 'invalidKey') {
            uxLog(
              "warning",
              this,
              c.yellow(
                `${c.bold('Package requiring password')}: Please manually install package ${package1.SubscriberPackageName
                } in target org using its password, and define 'installDuringDeployments: false' in its .sfdx-hardis.yml reference`
              )
            );
            throw ex;
          }
          if (reason !== 'newerVersion') {
            throw ex;
          }
          uxLog(
            "warning",
            this,
            c.yellow(
              `${c.bold('This is not a real error')}: A newer version of ${package1.SubscriberPackageName
              } has been found. You may upgrade stored package version using VS Code SFDX-Hardis "Installed Packages" feature in menu "DevOps Pipeline" (it will update installedPackages property in .sfdx-hardis.yml)`
            )
          );
          uxLog(
            "warning",
            this,
            c.yellow(
              `You can do that using command ${c.bold('sf hardis:org:retrieve:packageconfig')} in a minor git branch`
            )
          );
        }
        elapseEnd(`Install package ${package1.SubscriberPackageName}`);
      } else {
        uxLog(
          "log",
          commandThis,
          c.grey(`Skip installation of ${c.green(package1.SubscriberPackageName)} as it is already installed`)
        );
      }
    }
  }

  // Retrieve metadatas from a package.xml
  public static async retrieveMetadatas(
    packageXml: string,
    metadataFolder: string,
    checkEmpty: boolean,
    filteredMetadatas: string[],
    options: any = {},
    commandThis: any,
    orgUsername: string,
    debug: boolean
  ) {
    // Create output folder if not existing
    await fs.ensureDir(metadataFolder);

    // Build package.xml for all org
    await buildOrgManifest(orgUsername, 'package-full.xml');
    await fs.copyFile('package-full.xml', 'package.xml');
    // Filter managed items if requested
    if (options.filterManagedItems) {
      uxLog("action", commandThis, c.cyan(t('filteringManagedItemsFromPackageXmlManifest')));
      // List installed packages & collect managed namespaces
      let namespaces: any[] = [];
      if (isSfdxProject()) {
        // Use sfdx command if possible
        const installedPackages = await this.listInstalledPackages(orgUsername, commandThis);
        for (const installedPackage of installedPackages) {
          if (
            installedPackage?.SubscriberPackageNamespace !== '' &&
            installedPackage?.SubscriberPackageNamespace != null
          ) {
            namespaces.push(installedPackage.SubscriberPackageNamespace);
          }
        }
      } else {
        // Get namespace list from package.xml
        const packageXmlContent = await parsePackageXmlFile('package-full.xml');
        namespaces = packageXmlContent['InstalledPackage'] || [];
      }

      // Filter package XML to remove identified metadatas
      const packageXmlToRemove = fs.existsSync('./remove-items-package.xml')
        ? path.resolve('./remove-items-package.xml')
        : path.resolve(PACKAGE_ROOT_DIR + '/defaults/remove-items-package.xml');
      const removeStandard = options.removeStandard === false ? false : true;
      const filterNamespaceRes = await filterPackageXml(packageXml, packageXml, {
        removeNamespaces: namespaces,
        removeStandard: removeStandard,
        removeFromPackageXmlFile: packageXmlToRemove,
        updateApiVersion: getApiVersion(),
      });
      uxLog("log", commandThis, filterNamespaceRes.message);
    }
    // Filter package.xml only using locally defined remove-items-package.xml
    else if (fs.existsSync('./remove-items-package.xml')) {
      const filterNamespaceRes = await filterPackageXml(packageXml, packageXml, {
        removeFromPackageXmlFile: path.resolve('./remove-items-package.xml'),
        updateApiVersion: getApiVersion(),
      });
      uxLog("other", commandThis, filterNamespaceRes.message);
    }

    // Filter package XML to remove identified metadatas
    const filterRes = await filterPackageXml(packageXml, packageXml, {
      removeMetadatas: filteredMetadatas,
    });
    uxLog("other", commandThis, filterRes.message);

    // Filter package XML to keep only selected Metadata types
    if (options.keepMetadataTypes) {
      const filterRes2 = await filterPackageXml(packageXml, packageXml, {
        keepMetadataTypes: options.keepMetadataTypes,
      });
      uxLog("other", commandThis, filterRes2.message);
    }

    // Retrieve metadatas
    if (fs.readdirSync(metadataFolder).length === 0 || checkEmpty === false) {
      uxLog("action", commandThis, c.cyan(t('retrievingMetadatasIn', { metadataFolder: c.green(metadataFolder) })));
      const retrieveCommand =
        'sf project retrieve start' +
        ` --target-metadata-dir "${metadataFolder}"` +
        ` --manifest "${packageXml}"` +
        ` --wait ${process.env.SFDX_RETRIEVE_WAIT_MINUTES || '60'}` +
        (debug ? ' --verbose' : '');
      const retrieveRes = await execSfdxJson(retrieveCommand, this, {
        output: false,
        fail: true,
        debug,
      });
      if (debug) {
        uxLog("other", commandThis, retrieveRes);
      }
      // Unzip metadatas
      uxLog("action", commandThis, c.cyan(t('unzippingMetadatas')));
      const zip = new AdmZip(path.join(metadataFolder, 'unpackaged.zip'));
      zip.extractAllTo(metadataFolder, true);
      await fs.unlink(path.join(metadataFolder, 'unpackaged.zip'));
    }
  }

  // Prompt user to select a list of metadata types
  public static async promptMetadataTypes() {
    const metadataTypes = sortArray(listMetadataTypes(), { by: ['xmlName'], order: ['asc'] });
    const metadataResp = await prompts({
      type: 'multiselect',
      message: c.cyanBright(t('pleaseSelectMetadataTypes')),
      description: t('descChooseMetadataTypes'),
      choices: metadataTypes.map((metadataType: any) => {
        return {
          title: c.cyan(`${metadataType.xmlName || 'no xml name'} (${metadataType.directoryName || 'no dir name'})`),
          value: metadataType,
        };
      }),
    });
    return metadataResp.value;
  }

  // List updated files and reformat them as string
  public static async listChangedFiles(): Promise<FileStatusResult[]> {
    if (!isGitRepo()) {
      return [];
    }
    const files = (await git().status(['--porcelain'])).files;
    const filesSorted = files.sort((a, b) => (a.path > b.path ? 1 : -1));
    return filesSorted;
  }

  // List updated files and reformat them as string
  public static async listChangedOrFromCurrentCommitFiles(): Promise<FileStatusResult[]> {
    if (!isGitRepo()) {
      return [];
    }
    const changedFiles = await MetadataUtils.listChangedFiles();
    const commitDetails = await git().show(['--name-only', '--pretty=format:']);
    const updatedFiles = commitDetails.trim().split('\n')
      .filter(file => {
        return file && !changedFiles.some(changedFile => changedFile.path === file);
      })
      .map((file) => {
        return { path: file, index: 'x', working_dir: 'x' };
      });
    const files = [...changedFiles, ...updatedFiles]
    const filesSorted = files.sort((a, b) => (a.path > b.path ? 1 : -1));
    return filesSorted;
  }

  // Resolve a local source file to its metadata component (a file of a LWC or Aura bundle resolves to the
  // bundle, a field file to "Object.Field__c", with its object as parent). Returns null when the file
  // is not Salesforce metadata.
  // Pass a resolver to resolve many files: building one per file is the slow part.
  public static resolveMetadataFromFile(
    filePath: string,
    resolver?: MetadataResolver
  ): { type: string; name: string; parent: { type: string; name: string } | null } | null {
    try {
      // Ignore .forceignore: a file listed in .forceignore is still a component of the org
      const component = (resolver ?? new MetadataResolver(undefined, undefined, false)).getComponentsFromPath(path.resolve(filePath))[0];
      return component
        ? {
          type: component.type.name,
          name: component.fullName,
          parent: component.parent ? { type: component.parent.type.name, name: component.parent.fullName } : null,
        }
        : null;
    } catch {
      return null;
    }
  }

  public static getMetadataPrettyNames(metadataFilePaths: string[], bold = false): Map<string, string> {
    const metadataList = listMetadataTypes();
    const metadataFilePathsHuman = new Map<string, string>();
    for (const fileRaw of metadataFilePaths) {
      const file = fileRaw.replace(/\\/g, '/').replace('force-app/main/default/', '');
      let fileHuman = "" + file;
      for (const metadataDesc of metadataList) {
        if (file.includes(metadataDesc.directoryName || "THEREISNOT")) {
          const splits = file.split(metadataDesc.directoryName + "/");
          const endOfPath = splits[1] || splits[0] || "";
          const suffix = metadataDesc.suffix ?? "THEREISNOT";
          let metadataName = endOfPath.includes("." + suffix + "-meta.xml") ?
            endOfPath.replace("." + suffix + "-meta.xml", "") :
            endOfPath.includes("." + suffix) ?
              endOfPath.replace("." + suffix, "") :
              endOfPath;
          if (bold) {
            metadataName = "*" + metadataName + "*";
          }
          fileHuman = metadataDesc.xmlName + " " + metadataName;
          continue;
        }
      }
      metadataFilePathsHuman.set(fileRaw, fileHuman);
    }
    return metadataFilePathsHuman;
  }

  public static async findMetaFileFromTypeAndName(packageXmlType: string, packageXmlName: string, packageDirectories: any[] = []) {
    const metaFiles = await this.findMetaFilesFromTypeAndNames(packageXmlType, [packageXmlName], packageDirectories);
    return metaFiles.get(packageXmlName) ?? null;
  }

  // Locates the source file of several metadatas of the same type in a single pass.
  // Prefer it over findMetaFileFromTypeAndName in a loop: each package directory is walked once for
  // the whole list, instead of once per metadata name.
  // Returns a Map of packageXmlName -> source file path, with null when no source file was found.
  public static async findMetaFilesFromTypeAndNames(packageXmlType: string, packageXmlNames: string[], packageDirectories: any[] = []): Promise<Map<string, string | null>> {
    const metaFiles = new Map<string, string | null>(packageXmlNames.map(packageXmlName => [packageXmlName, null]));
    if (metaFiles.size === 0) {
      return metaFiles;
    }
    // Handle package directories declared in sfdx-project.json if not provided as input
    if (packageDirectories.length === 0) {
      packageDirectories = await getSfdxProjectPackageDirectories();
    }
    // Find metadata type from packageXmlType
    const metadataList = listMetadataTypes();
    const metadataTypes = metadataList.filter(metadata => metadata.xmlName === packageXmlType);
    if (metadataTypes.length === 0) {
      // Strange, we shouldn't get here, or it means listMetadataTypes content is not up to date
      return metaFiles;
    }
    const metadataType = metadataTypes[0];

    // Look for matching files in sources. The names are matched by the glob expression itself, using an
    // extglob alternation: much faster than globbing all the files of the type then filtering them in JS,
    // as glob discards the non matching files without building their path.
    const fileSuffixes = [
      `.${metadataType.suffix || ""}`, // Works for not-xml files
      `.${metadataType.suffix || ""}-meta.xml` // Works for all XML files
    ];
    // Both suffixes are in the same glob expression, so each package directory is walked only once.
    // The suffix priority is applied afterwards, on the few files that matched.
    const suffixAlternation = `@(${fileSuffixes.join("|")})`;
    // The names of the folder-scoped types (Report, Dashboard, Document, EmailTemplate) carry their
    // folder, like "MyFolder/MyReport". A slash can not go inside an extglob alternation, as the pattern
    // is split on slashes before being parsed, so the names are grouped by folder and the folder joins
    // the path part of the expression. The types without folders form a single group with no folder.
    const leafNamesByFolder = new Map<string, Map<string, string>>();
    for (const packageXmlName of metaFiles.keys()) {
      const nameParts = packageXmlName.split("/");
      const leafName = nameParts.pop() as string;
      const folder = nameParts.join("/");
      if (!leafNamesByFolder.has(folder)) {
        leafNamesByFolder.set(folder, new Map<string, string>());
      }
      (leafNamesByFolder.get(folder) as Map<string, string>).set(leafName, packageXmlName);
    }
    let remainingNamesNb = metaFiles.size;
    for (const packageDirectory of packageDirectories) {
      // Files found in this package directory, each with the names of the group that matched it
      const sourceFiles: { sourceFile: string; leafNames: Map<string, string> }[] = [];
      for (const [folder, leafNames] of leafNamesByFolder) {
        // The names are escaped, so a name containing glob special characters is matched literally.
        // glob's escape() does not handle braces, hence the nobrace option below.
        const folderPattern = folder === "" ? "" : folder.split("/").map(segment => globEscape(segment)).join("/") + "/";
        for (const leafNamesChunk of chunkArray([...leafNames.keys()], MAX_GLOB_ALTERNATION_SIZE)) {
          const nameAlternation = `@(${leafNamesChunk.map(leafName => globEscape(leafName)).join("|")})`;
          const foundFiles = await glob(
            `**/${metadataType.directoryName}/**/${folderPattern}${nameAlternation}${suffixAlternation}`,
            {
              cwd: packageDirectory.fullPath,
              // Only the folders that can be found inside a package directory are worth ignoring: every
              // additional pattern is tested against each walked path, so a useless one only costs time
              ignore: PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS,
              nodir: true,
              nobrace: true
            }
          );
          for (const sourceFile of foundFiles) {
            sourceFiles.push({ sourceFile, leafNames });
          }
        }
      }
      // Keep the same priority as a single lookup: not-xml file first, then -meta.xml file
      for (const fileSuffix of fileSuffixes) {
        for (const { sourceFile, leafNames } of sourceFiles) {
          const fileName = path.basename(sourceFile);
          if (!fileName.endsWith(fileSuffix)) {
            continue;
          }
          const packageXmlName = leafNames.get(fileName.slice(0, -fileSuffix.length));
          // Only the first matching file of the first matching package directory is kept
          if (packageXmlName === undefined || metaFiles.get(packageXmlName) !== null) {
            continue;
          }
          metaFiles.set(packageXmlName, path.join(packageDirectory.path, sourceFile).replace(/\\/g, "/"));
          remainingNamesNb--;
        }
      }
      if (remainingNamesNb === 0) {
        return metaFiles;
      }
    }
    return metaFiles;
  }

  public static async promptFlow() {
    const flowFiles = await glob("**/*.flow-meta.xml", { ignore: METADATA_DOC_GLOB_IGNORE_PATTERNS });
    sortCrossPlatform(flowFiles);
    const flowSelectRes = await prompts({
      type: 'select',
      message: t('pleaseSelectTheFlowYouWantTo'),
      description: t('descChooseFlowForComparison'),
      choices: flowFiles.map(flowFile => {
        return { value: flowFile, title: path.basename(flowFile, ".flow-meta.xml") }
      })
    });
    return flowSelectRes.value.replace(/\\/g, "/");
  }

  public static async promptMultipleFlows() {
    const flowFiles = await glob("**/*.flow-meta.xml", { ignore: METADATA_DOC_GLOB_IGNORE_PATTERNS });
    sortCrossPlatform(flowFiles);
    const flowSelectRes = await prompts({
      type: 'multiselect',
      message: t('pleaseSelectTheFlowsYouWantTo'),
      description: t('descChooseFlowsForDoc'),
      choices: flowFiles.map(flowFile => {
        return { value: flowFile, title: path.basename(flowFile, ".flow-meta.xml") }
      })
    });

    return flowSelectRes.value.map(flowFile => flowFile.replace(/\\/g, "/"));
  }


}

export { MetadataUtils };

const ignoredErrors = [
  'Une version plus récente de ce package est installée.',
  'A newer version of this package is currently installed.',
];
function classifyInstallFailure(message: string): 'invalidKey' | 'newerVersion' | 'failed' {
  if (message.includes('Installation key not valid')) return 'invalidKey';
  return ignoredErrors.some(msg => message.includes(msg)) ? 'newerVersion' : 'failed';
}

function installRequest(result?: { Id?: unknown; Status?: unknown; SubscriberPackageVersionKey?: unknown }) {
  if (result?.Status == null && result?.Id == null) return undefined;
  const Id = typeof result.Id === 'string' && /^0Hf[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(result.Id) ? result.Id : undefined;
  const Status = ['IN_PROGRESS', 'UNKNOWN', 'SUCCESS', 'ERROR'].find(value => value === result.Status) ?? 'UNVERIFIED';
  const version = result.SubscriberPackageVersionKey;
  const SubscriberPackageVersionKey = typeof version === 'string' && /^04t[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(version)
    ? version : version == null ? undefined : 'invalid';
  return { Id, Status, SubscriberPackageVersionKey };
}

async function installWithKey(args: string[], key: string, options: ExecFileOptions) {
  let response: { status?: unknown; message?: unknown; result?: { Id?: unknown; Status?: unknown } } | null = null;
  let succeeded = false;
  let output = '';
  try {
    const result = await withInstallationKey(key, (dir, quiet) =>
      runSilentCommand(findSfExecutable(), [...args, '--flags-dir', dir], {
        env: { ...options.env, ...quiet }, cwd: options.cwd as string, maxBuffer: options.maxBuffer,
        timeoutMs: 60_000,
      }));
    succeeded = result.status === 0;
    output = result.stderr || result.stdout;
    response = JSON.parse(result.stdout);
  } catch (error) {
    // JSON syntax errors quote the output: only the key format refusal, which quotes nothing, is kept
    if (error instanceof InstallationKeyFormatError) {
      throw Object.assign(new Error(t('asyncInitKey')), { reason: 'failed', stdout: '', stderr: '' });
    }
  }
  // Never send raw output to logs, editor events or the generic JSON fallback.
  if (succeeded && response?.status === 0) {
    return { stdout: JSON.stringify({ status: 0, result: installRequest(response.result) }), stderr: '' };
  }
  const message = typeof response?.status === 'number' && response.status !== 0 && typeof response.message === 'string'
    ? response.message : '';
  const reason = classifyInstallFailure(message);
  const description = reason === 'invalidKey' ? 'Invalid package installation key' : 'Package installation failed';
  // sf does not print the key, but its message is masked anyway before it is shown
  const details = maskInstallationKey(message || output.trim().slice(0, 1000), key);
  throw Object.assign(new Error(details ? `${description}: ${details}` : description), { reason, stdout: '', stderr: '' });
}

// The same sf as the installs without a key, which the shell finds through PATH and PATHEXT: sf.cmd
// from npm or the installer, sf.exe from a version manager shim. The current folder is not searched.
function findSfExecutable(): string {
  const fallback = process.platform === 'win32' ? 'sf.cmd' : 'sf';
  return whichSync('sf', { nothrow: true, skipCurrentDirectory: true }) || fallback;
}

function maskInstallationKey(text: string, key: string): string {
  return key ? text.split(key).join('***') : text;
}
