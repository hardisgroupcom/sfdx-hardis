// package-deploy-on-change-only.xml: its items are deployed only when they differ from the target org.
import { SfError } from '@salesforce/core';
import c from 'chalk';
import * as path from 'path';
import { CONSTANTS } from '../../config/index.js';
import { toMetadataKey } from './backpromoteRules.js';
import { recordDeployOnChangeFiltering } from './deploymentComponentsReport.js';
import fs from './fsUtils.js';
import { t } from './i18n.js';
import { createTempDir, uxLog } from './index.js';
import { type BlankProjectRetrieveRunners, compareItemsWithRetrieve, describeRetrieveProblems, loadManifestComponents, retrieveIntoBlankProject } from './orgCompareUtils.js';
import { DEPLOY_ON_CHANGE_ONLY_FILE, resolveOverwriteFile } from './overwriteFilesUtils.js';
import { getSfdxProjectPackageDirectories } from './projectUtils.js';
import { listPackageXmlItemsMatchingNoOverwrite, parsePackageXmlFile, parseXmlFile, removePackageXmlFilesContent, writePackageXmlFile } from './xmlUtils.js';

export const DEPLOY_ON_CHANGE_DOC_URL = `${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-config-overwrite/#package-deploy-on-change-onlyxml`;

/**
 * The package-deploy-on-change-only.xml of the deployment, null when there is none or when
 * SKIP_PACKAGE_DEPLOY_ON_CHANGE=true. A file listing Profiles is refused: Salesforce returns only a part
 * of a Profile, which can then not be compared.
 */
export async function resolveDeployOnChangeFile(commandThis: any): Promise<string | null> {
  if (process.env.SKIP_PACKAGE_DEPLOY_ON_CHANGE === 'true') {
    uxLog('log', commandThis, c.grey('[DeployOnChange] ' + t('deployOnChangeSkipped', { file: path.basename(DEPLOY_ON_CHANGE_ONLY_FILE.defaultPaths[0]) })));
    return null;
  }
  const file = await resolveOverwriteFile(DEPLOY_ON_CHANGE_ONLY_FILE, commandThis);
  if (file && ((await parsePackageXmlFile(file)).Profile || []).length > 0) {
    throw new SfError(t('deployOnChangeProfileNotAllowed', { file: path.basename(file), docUrl: DEPLOY_ON_CHANGE_DOC_URL }));
  }
  return file;
}

/**
 * Take out of the deployment packages the items of package-deploy-on-change-only.xml that are identical in
 * the target org. Called once the replacement rules changed the files, so what is compared is what would be
 * deployed. An item that can not be compared throws: nothing tells whether its change would be lost.
 * Returns true when items were removed.
 */
export async function removeItemsIdenticalInOrg(options: {
  deployOnChangeFile: string;
  packageXmlFiles: string[];
  /** Its items are deleted before the deployment: identical or not, they must be deployed again */
  preDestructiveChanges?: string;
  targetUsername: string;
  commandThis: any;
  debugMode?: boolean;
  runners?: Partial<BlankProjectRetrieveRunners>;
}): Promise<boolean> {
  const { deployOnChangeFile, commandThis } = options;
  const fileName = path.basename(deployOnChangeFile);
  const { packageContent, apiVersion } = await collectItemsToCompare(options.packageXmlFiles, deployOnChangeFile, options.preDestructiveChanges);
  const count = Object.values(packageContent).flat().length;
  if (count === 0) {
    uxLog('log', commandThis, c.grey('[DeployOnChange] ' + t('deployOnChangeNoItemInPackage', { file: fileName })));
    return false;
  }
  uxLog('action', commandThis, c.cyan('[DeployOnChange] ' + t('deployOnChangeComparing', { count, file: fileName })));
  const runDir = await createTempDir();
  const itemsManifest = path.join(runDir, 'items-to-compare.xml');
  await writePackageXmlFile(itemsManifest, packageContent, apiVersion);
  const packageDirectories = (await getSfdxProjectPackageDirectories()).map((directory) => directory.fullPath);
  const repositoryComponents = await loadManifestComponents(itemsManifest, packageDirectories);
  const { retrieved, projectDir } = await retrieveIntoBlankProject({
    runDir,
    packageContent,
    username: options.targetUsername,
    commandThis,
    apiVersion,
    runners: options.runners,
  });
  const orgComponents = await loadManifestComponents(itemsManifest, [path.join(projectDir, 'force-app')]);
  const statuses = await compareItemsWithRetrieve({ packageContent, repositoryComponents, orgComponents, retrieved });
  const failedItems = [...statuses].filter(([, status]) => status === 'failed').map(([key]) => key);
  if (failedItems.length > 0) {
    const details = describeRetrieveProblems(retrieved);
    throw new SfError(t('deployOnChangeCompareFailed', { file: fileName, items: failedItems.join(', ') }) + (details ? `\n${details}` : ''));
  }
  const identicalItems = Object.entries(packageContent).flatMap(([type, members]) =>
    members.filter((member) => statuses.get(toMetadataKey(type, member)) === 'same').map((member) => ({ type, member }))
  );
  await recordDeployOnChangeFiltering(deployOnChangeFile, identicalItems);
  if (identicalItems.length === 0) {
    return false;
  }
  const identicalManifest = path.join(runDir, 'items-identical-in-org.xml');
  await writePackageXmlFile(identicalManifest, groupMembersByType(identicalItems), apiVersion);
  for (const packageXmlFile of options.packageXmlFiles) {
    await removePackageXmlFilesContent(packageXmlFile, identicalManifest, {
      outputXmlFile: packageXmlFile,
      logFlag: options.debugMode === true,
      removedOnly: false,
      keepEmptyTypes: true,
    });
  }
  return true;
}

/** Items of the deployment packages that the file lists. A "*" of a deployment package names no item: it stays */
async function collectItemsToCompare(
  packageXmlFiles: string[],
  deployOnChangeFile: string,
  preDestructiveChanges?: string
): Promise<{ packageContent: Record<string, string[]>; apiVersion: string | undefined }> {
  const items: { type: string; member: string }[] = [];
  let apiVersion: string | undefined;
  const deletedItems: string[] = preDestructiveChanges && fs.existsSync(preDestructiveChanges)
    ? Object.values<string[]>(await parsePackageXmlFile(preDestructiveChanges)).flat()
    : [];
  // The children of a deleted object are deleted with it
  const isDeletedBefore = (member: string) => deletedItems.some((deleted) => member === deleted || member.startsWith(`${deleted}.`));
  for (const packageXmlFile of packageXmlFiles.filter((file) => fs.existsSync(file))) {
    apiVersion = apiVersion || (await parseXmlFile(packageXmlFile))?.Package?.version?.[0];
    items.push(...(await listPackageXmlItemsMatchingNoOverwrite(packageXmlFile, deployOnChangeFile)).filter((item) => !item.member.includes('*') && !isDeletedBefore(item.member)));
  }
  return { packageContent: groupMembersByType(items), apiVersion };
}

function groupMembersByType(items: { type: string; member: string }[]): Record<string, string[]> {
  const content: Record<string, string[]> = {};
  for (const { type, member } of items) {
    content[type] = [...new Set([...(content[type] || []), member])];
  }
  return content;
}
