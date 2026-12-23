/**
 * Decides whether deploy:smart can leave the metadata out of a CI job because the Pull Request
 * changed no file that could change what is deployed (sources, manifests, project and deployment
 * config). The deployment actions, the comment, the release version and the notification still run:
 * only the metadata deployment is skipped.
 */
import c from 'chalk';
import { getBranchConfigFiles, getEnvVar } from '../../config/index.js';
import type { CommonPullRequestInfo } from '../gitProvider/index.js';
import { changedFilesBetween, packageDirectoriesAtRef } from './backpromoteGitUtils.js';
import { normalizeRepoPath } from './backpromoteRules.js';
import { commitContainsDeploymentKeyword } from './deploymentKeywordUtils.js';
import { getGitDeltaScope } from './gitUtils.js';
import { t } from './i18n.js';
import { uxLog } from './index.js';

export type MetadataDeploymentDecision =
  | { skip: true; from: string; to: string; changedFiles: string[] }
  | {
    skip: false;
    cause: 'not-ci' | 'major-branch-check' | 'disabled' | 'force-deploy' | 'no-target' | 'unknown' | 'metadata-changed';
    metadataFiles?: string[];
  };

export interface MetadataPathRules {
  // Folders whose files all count: the packageDirectories of sfdx-project.json and manifest/
  directories: string[];
  // Single files that count: project files, deployment config files, configured manifests
  files: string[];
}

export interface MetadataDeploymentSkipOptions {
  checkOnly: boolean;
  ci: boolean;
  majorBranchCheck: boolean;
  configInfo: any;
  prInfo: CommonPullRequestInfo | null;
  latestCommit: { message?: string; body?: string } | null;
  currentGitBranch: string | null;
  commandThis?: any;
}

// Comment text of a skipped deployment (Pull Request comments are written in English)
export const NO_METADATA_CHANGES_COMMENT_REASON =
  'No metadata to deploy: this Pull Request changed no metadata, so nothing was sent to the target org. ' +
  'Add FORCE_DEPLOY to its title or description to deploy anyway.';

const MAX_LOGGED_FILES = 30;

/**
 * Whether this job can skip the metadata deployment. Anything that can not be decided for sure
 * (no target branch, a git failure, a shallow clone without HEAD^) deploys, as before.
 */
export async function resolveMetadataDeploymentSkip(options: MetadataDeploymentSkipOptions): Promise<MetadataDeploymentDecision> {
  const commandThis = options.commandThis;
  // A local run or an agent asked for this deployment: never second-guess it
  if (!options.ci) {
    return { skip: false, cause: 'not-ci' };
  }
  // The major branch check compares the whole branch with its org, not a Pull Request
  if (options.majorBranchCheck) {
    return { skip: false, cause: 'major-branch-check' };
  }
  if (!isMetadataChangesSkipEnabled(options.configInfo)) {
    uxLog("log", commandThis, c.grey('[SmartDeploy] ' + t('smartDeployMetadataChangesSkipDisabled')));
    return { skip: false, cause: 'disabled' };
  }
  const targetBranch = options.checkOnly
    ? options.prInfo?.targetBranch || process.env.FORCE_TARGET_BRANCH || null
    : options.currentGitBranch;
  // The FORCE_DEPLOY variables are also read here: without a Pull Request (direct push, no provider
  // token) there are no customBehaviors to carry them
  if (
    options.prInfo?.customBehaviors?.forceDeployment === true
    || getEnvVar('FORCE_DEPLOY') === 'true'
    || (!!targetBranch && getEnvVar('FORCE_DEPLOY_' + targetBranch) === 'true')
    || commitContainsDeploymentKeyword(options.latestCommit, 'forceDeploy')
  ) {
    uxLog("action", commandThis, c.cyan('[SmartDeploy] ' + t('smartDeployForceDeployKeyword')));
    return { skip: false, cause: 'force-deploy' };
  }
  if (options.checkOnly && !targetBranch) {
    uxLog("log", commandThis, c.grey('[SmartDeploy] ' + t('smartDeployMetadataChangesNoTarget')));
    return { skip: false, cause: 'no-target' };
  }
  let from: string;
  let to: string;
  let changedFiles: string[];
  let rules: MetadataPathRules;
  try {
    ({ from, to } = await resolveDiffRange(options, targetBranch || ''));
    // No commit of the source branch is missing from the target branch: the Pull Request changes nothing
    // --no-renames: a file moved out of a package directory must still count by its old path
    changedFiles = to ? changedFilesBetween(from, to, { failOnError: true, noRenames: true }) : [];
    rules = await buildMetadataPathRules(options.configInfo, targetBranch, [from, to || 'HEAD']);
  } catch (e: any) {
    uxLog("warning", commandThis, c.yellow('[SmartDeploy] ' + t('smartDeployMetadataChangesUnknown', { message: e?.message || String(e) })));
    return { skip: false, cause: 'unknown' };
  }
  if (rules.directories.length === 0) {
    uxLog("warning", commandThis, c.yellow('[SmartDeploy] ' + t('smartDeployMetadataChangesUnknown', { message: 'sfdx-project.json declares no packageDirectories' })));
    return { skip: false, cause: 'unknown' };
  }
  const metadataFiles = listMetadataFiles(changedFiles, rules);
  if (metadataFiles.length > 0) {
    uxLog("log", commandThis, c.grey('[SmartDeploy] ' + t('smartDeployMetadataChangesFound', { count: metadataFiles.length }) + '\n' + formatFileList(metadataFiles)));
    return { skip: false, cause: 'metadata-changed', metadataFiles };
  }
  uxLog("action", commandThis, c.cyan('[SmartDeploy] ' + t('smartDeployNoMetadataChangesSkip', { from: shortRef(from), to: shortRef(to || from) })));
  if (changedFiles.length > 0) {
    uxLog("log", commandThis, c.grey(t('smartDeployChangedFilesWithoutMetadata', { files: '\n' + formatFileList(changedFiles) })));
  }
  return { skip: true, from, to: to || from, changedFiles };
}

/**
 * The folders and files whose change makes the deployment run. The packageDirectories are read at
 * every given commit, so a folder added or removed by the Pull Request still counts.
 */
export async function buildMetadataPathRules(configInfo: any, targetBranch: string | null, refs: string[]): Promise<MetadataPathRules> {
  const packageDirectories = [...new Set(refs.flatMap((ref) => packageDirectoriesAtRef(ref)))];
  const configuredManifests = [
    configInfo?.packageXmlToDeploy,
    configInfo?.packageXmlToDelete,
    configInfo?.packageXmlToDeletePreDeploy,
    configInfo?.packageNoOverwritePath,
    configInfo?.packageDeployOnChangeOnlyPath,
    process.env.PACKAGE_XML_TO_DEPLOY,
    process.env.PACKAGE_XML_TO_DELETE,
    process.env.PACKAGE_XML_TO_DELETE_PRE_DEPLOY,
    process.env.PACKAGE_NO_OVERWRITE_PATH,
    process.env.PACKAGE_DEPLOY_ON_CHANGE_ONLY_PATH,
  ].filter((file): file is string => typeof file === 'string' && file.trim() !== '');
  return {
    directories: packageDirectories.length > 0 ? [...packageDirectories, 'manifest'] : [],
    files: [
      'sfdx-project.json',
      '.forceignore',
      // The project config, at the root or in config/
      '.sfdx-hardis.yml',
      '.sfdx-hardis.yaml',
      'config/.sfdx-hardis.yml',
      'config/.sfdx-hardis.yaml',
      // Only the branch of the org the deployment goes to: the config of another branch changes nothing here
      ...(await getBranchConfigFiles(targetBranch || undefined)),
      // CONFIG_BRANCH (--target-branch, CI templates) selects the config file the job actually reads
      ...(process.env.CONFIG_BRANCH ? await getBranchConfigFiles(process.env.CONFIG_BRANCH) : []),
      ...configuredManifests,
    ],
  };
}

/** The changed files that can change what is deployed */
export function listMetadataFiles(changedFiles: string[], rules: MetadataPathRules): string[] {
  const directories = rules.directories.map(normalizeDirectory);
  const files = new Set(rules.files.map((file) => normalizeRepoPath(file).toLowerCase()));
  return changedFiles.filter((changedFile) => {
    const file = normalizeRepoPath(changedFile);
    if (directories.some((directory) => directory === '' || file === directory || file.startsWith(directory + '/'))) {
      return true;
    }
    // The older place of package.xml, destructiveChanges.xml, packageDeployOnce.xml...
    if (/^config\/[^/]+\.xml$/i.test(file)) {
      return true;
    }
    return files.has(file.toLowerCase());
  });
}

// On by default: the env var wins over the config, then only false turns it off
function isMetadataChangesSkipEnabled(configInfo: any): boolean {
  const envValue = getEnvVar('SKIP_DEPLOYMENT_WITHOUT_METADATA_CHANGES');
  if (envValue !== null && envValue !== undefined && envValue !== '') {
    return envValue !== 'false';
  }
  return configInfo?.skipDeploymentWithoutMetadataChanges !== false;
}

// Same range as a delta deployment: the Pull Request against its target branch in a check job,
// the merge commit against its first parent in a deployment job
async function resolveDiffRange(options: MetadataDeploymentSkipOptions, targetBranch: string): Promise<{ from: string; to: string }> {
  if (!options.checkOnly) {
    return { from: 'HEAD^', to: 'HEAD' };
  }
  const sourceBranch = options.prInfo?.sourceBranch || options.currentGitBranch || '';
  // A fork Pull Request from a branch named like its target would compare the target with itself
  // and read "no commit to merge" as "nothing changed"
  if (!sourceBranch || sourceBranch === targetBranch) {
    throw new Error(`the source branch "${sourceBranch}" can not be compared with the target branch "${targetBranch}"`);
  }
  const deltaScope = await getGitDeltaScope(sourceBranch, targetBranch);
  return { from: deltaScope.fromCommit, to: deltaScope.toCommit?.hash || '' };
}

function normalizeDirectory(directory: string): string {
  const normalized = normalizeRepoPath(directory).replace(/\/+$/, '');
  return normalized === '.' ? '' : normalized;
}

function formatFileList(files: string[]): string {
  const shown = files.slice(0, MAX_LOGGED_FILES).map((file) => ` - ${file}`);
  if (files.length > MAX_LOGGED_FILES) {
    shown.push(` - ${t('replacementRulesAndMore', { count: files.length - MAX_LOGGED_FILES })}`);
  }
  return shown.join('\n');
}

function shortRef(ref: string): string {
  return /^[0-9a-f]{40,64}$/.test(ref) ? ref.slice(0, 8) : ref;
}
