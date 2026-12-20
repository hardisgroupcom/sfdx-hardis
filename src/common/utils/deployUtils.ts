import { type Org, SfError } from '@salesforce/core';
import { definitiveCompletionFailure } from './asyncJob.js';
import { directSmartCheckTarget, formatSmartCoverage, QuickDeployIneligible, reserveSmartSources, runSmartCheck, smartActionFacts, smartActionSummary, smartArgs, smartCoverage, SmartContext, SmartPlan } from './asyncSmartDeploy.js';
import c from 'chalk';
import fs from './fsUtils.js';
import { smartSteps } from './asyncSmartSteps.js';
import { glob } from 'glob';
import * as path from 'path';
import sortArray from './sortArray.js';
import {
  createTempDir,
  elapseEnd,
  elapseStart,
  execCommand,
  execSfdxJson,
  findJsonInString,
  getCurrentGitBranch,
  git,
  gitHasLocalUpdates,
  isCI,
  killBoringExitHandlers,
  removeTempDir,
  replaceJsonInString,
  sortCrossPlatform,
  uxLog,
} from './index.js';
import { getApiVersion, getConfig, getEnvVar, getReportDirectory, setConfig } from '../../config/index.js';
import { uxLogTableWithReport } from './filesUtils.js';
import { GitProvider } from '../gitProvider/index.js';
import { deployCodeCoverageToMarkdown } from '../gitProvider/utils/utilsMarkdown.js';
import { MetadataUtils } from '../metadata-utils/index.js';
import { importData } from './dataUtils.js';
import { analyzeDeployErrorLogs } from './deployTips.js';
import { callSfdxGitDelta, getPullRequestData, setPullRequestData } from './gitUtils.js';
import { createBlankSfdxProject, GLOB_IGNORE_PATTERNS, isSfdxProject } from './projectUtils.js';
import { prompts } from './prompts.js';
import { arrangeFilesBefore, restoreArrangedFiles } from './workaroundUtils.js';
import { countPackageXmlItems, isPackageXmlEmpty, listDuplicateFolderMetadataApiNames, listPackageXmlItemsMatchingNoOverwrite, parsePackageXmlFile, parseXmlFile, removePackageXmlFilesContent, writeXmlFile } from './xmlUtils.js';
import { ResetMode } from 'simple-git';
import { isProductionOrg } from './orgUtils.js';
import { PullRequestData } from '../gitProvider/index.js';
import { WebSocketClient } from '../websocketClient.js';
import { executePrePostCommands, resetActionOutputsRegistry } from './prePostCommandUtils.js';
import { resetExecutedDeploymentActions } from './deploymentActionsRegistry.js';
import { finalizeDeploymentComponentsReport, recordDeployResult, recordNoOverwriteFiltering, resetDeploymentComponentsReport } from './deploymentComponentsReport.js';
import { t } from './i18n.js';
import { assertDeploymentWaitForValid, waitForDeploymentConditions } from './waitForUtils.js';
import { autoFixDeployErrors } from './deployErrorAutoFix.js';
import { RUNNING_DEPLOYMENT_SIMULATION_FILE, trackSimulation } from './deployCancelUtils.js';
import { isJenkins } from '../gitProvider/utils/jenkinsUtils.js';
import { emitSalesforceRunEvent, getDeployRunEventName } from './pluginEventUtils.js';
import { countDeployComponentChanges, isComponentChangeDetailComplete, logDeployResultSummary, summarizeDeployErrorMessage, writeDeployResultReportFile } from './deployResultSummary.js';

// Push sources to org
// For some cases, push must be performed in 2 times: the first with all passing sources, and the second with updated sources requiring the first push
export async function forceSourcePush(scratchOrgAlias: string, commandThis: any, debug = false, options: any = {}) {
  elapseStart('project:deploy:start');
  const config = await getConfig('user');
  const currentBranch = await getCurrentGitBranch();
  let arrangedFiles: any[] = [];
  if (!(config[`tmp_${currentBranch}_pushed`] === true)) {
    arrangedFiles = await arrangeFilesBefore(commandThis, options);
  }
  try {
    const pushCommand = `sf project deploy start --ignore-warnings --ignore-conflicts -o ${scratchOrgAlias} --wait 60 --json`;
    await execCommand(pushCommand, commandThis, {
      fail: true,
      output: !isCI,
      debug: debug,
    });
    if (arrangedFiles.length > 0) {
      await restoreArrangedFiles(arrangedFiles, commandThis);
      await execCommand(pushCommand, commandThis, {
        fail: true,
        output: !isCI,
        debug: debug,
      });
      const configToSet = {};
      configToSet[`tmp_${currentBranch}_pushed`] = true;
      await setConfig('user', configToSet);
    }
    elapseEnd('project:deploy:start');
  } catch (e) {
    await restoreArrangedFiles(arrangedFiles, commandThis);
    // Manage beta/legacy boza
    const stdOut = (e as any).stdout + (e as any).stderr;
    if (stdOut.includes(`getaddrinfo EAI_AGAIN`)) {
      uxLog("error", this, c.red(c.bold(t('theErrorAppearsToBeCausedBy'))));
    }
    // Analyze errors
    const { errLog } = await analyzeDeployErrorLogs(stdOut, true, { label: 'project:deploy:start' });
    uxLog("error", commandThis, c.red(t('unfortunatelyPushErrorsOccurred')));
    uxLog("error", this, c.red('\n' + errLog));
    elapseEnd('project:deploy:start');
    killBoringExitHandlers();
    throw new SfError('Deployment failure. Check messages above');
  }
}

export async function forceSourcePull(scratchOrgAlias: string, debug = false) {
  let pullCommandResult: any;
  try {
    const pullCommand = `sf project retrieve start --ignore-conflicts -o ${scratchOrgAlias} --wait 60 --json`;
    pullCommandResult = await execCommand(pullCommand, this, {
      fail: true,
      output: true,
      debug: debug,
    });
    // Parse json in stdout and if json.result.status and json.result.files, create a list of files with "type" + "file name", then order it, then display it in logs
    if ((pullCommandResult?.result?.status === 'Succeeded' || pullCommandResult?.status === 0) && pullCommandResult?.result?.files) {
      // Build an array of objects for table display
      const files = pullCommandResult.result.files
        .filter((file: any) => file?.state !== "Failed")
        .map((file: any) => ({
          Type: file.type,
          Name: file.fullName,
          State: file.state,
          Path: file.filePath || ''
        }));
      // Sort files by Type then Name
      sortArray(files, { by: ['Type', 'Name'], order: ['asc', 'asc'] });
      uxLog("action", this, c.green(t('successfullyPulledSourcesFromScratchOrgSource')));
      // Display as a table
      if (files.length > 0) {
        // Use the uxLogTable utility for consistent table output
        await uxLogTableWithReport(this, files, ['Type', 'Name', 'State'], {
          fileNamePrefix: 'scratch-org-pulled-sources',
          fileTitle: 'Sources pulled from scratch org',
        });
      } else {
        uxLog("log", this, c.grey(t('noFilesPulled')));
      }
    } else {
      uxLog("error", this, c.red(t('pullCommandDidNotReturnExpectedResults', { JSON: JSON.stringify(pullCommandResult, null, 2) })));
    }
  } catch (e) {
    // Manage beta/legacy boza
    const stdOut = (e as any).stdout + (e as any).stderr;
    // Analyze errors
    const { errLog } = await analyzeDeployErrorLogs(stdOut, true, { label: 'project:retrieve:start' });
    uxLog("error", this, c.red(t('sadlyThereHasBeenPullError')));
    uxLog("error", this, c.red('\n' + errLog));
    // List unknown elements from output
    const forceIgnoreElements = [...stdOut.matchAll(/Entity of type '(.*)' named '(.*)' cannot be found/gm)];
    if (forceIgnoreElements.length > 0 && !isCI) {
      // Propose user to ignore elements
      const forceIgnoreRes = await prompts({
        type: 'multiselect',
        message: t('tryAgainWithUpdatedForceignore'),
        description: t('descChooseForceIgnoreElements'),
        name: 'value',
        choices: forceIgnoreElements.map((forceIgnoreElt) => {
          return {
            title: `${forceIgnoreElt[1]}: ${forceIgnoreElt[2]}`,
            value: forceIgnoreElt[2],
          };
        }),
      });
      if (forceIgnoreRes.value.length > 0 && forceIgnoreRes.value[0] !== 'exitNow') {
        const forceIgnoreFile = './.forceignore';
        const forceIgnore = await fs.readFile(forceIgnoreFile, 'utf-8');
        const forceIgnoreLines = forceIgnore.replace('\r\n', '\n').split('\n');
        forceIgnoreLines.push(...forceIgnoreRes.value);
        await fs.writeFile(forceIgnoreFile, forceIgnoreLines.join('\n') + '\n');
        uxLog("action", this, c.cyan(t('updatedForceignoreFile')));
        return await forceSourcePull(scratchOrgAlias, debug);
      }
    }
    killBoringExitHandlers();
    throw new SfError('Pull failure. Check messages above');
  }

  // Check if some items has to be forced-retrieved because SF CLI does not detect updates
  const config = await getConfig('project');
  if (config.autoRetrieveWhenPull) {
    uxLog("action", this, c.cyan(t('retrievingAdditionalSourcesThatAreUsuallyForgotten')));
    const metadataConstraint = config.autoRetrieveWhenPull.join(', ');
    const retrieveCommand = `sf project retrieve start -m "${metadataConstraint}" -o ${scratchOrgAlias} --wait 60`;
    await execCommand(retrieveCommand, this, {
      fail: true,
      output: true,
      debug: debug,
    });
  }

  // If there are SharingRules, retrieve all of them to avoid the previous one are deleted (SF Cli strange/buggy behavior)
  if (pullCommandResult?.stdout?.includes("SharingRules")) {
    uxLog("action", this, c.cyan(t('detectedSharingRulesInThePullRetrieving')));
    const sharingRulesNamesMatches = [...pullCommandResult.stdout.matchAll(/([^ \\/]+)\.sharingRules-meta\.xml/gm)];
    for (const match of sharingRulesNamesMatches) {
      uxLog("log", this, c.grey(t('retrieveTheWholeSharingrules', { match: match[1] })));
      const retrieveCommand = `sf project retrieve start -m "SharingRules:${match[1]}" -o ${scratchOrgAlias} --wait 60`;
      await execCommand(retrieveCommand, this, {
        fail: true,
        output: true,
        debug: debug,
      });
    }
  }
}

/**
 * True when a deployment run that sent nothing to the org must still be reported as a success.
 *
 * Every planned deployment can be skipped inside the deployment loop because its package.xml ended
 * up empty: filtered by package-no-overwrite.xml / packageDeployOnChange.xml, emptied by a
 * remove-packagexml-items pre-deploy action, or left with standalone parent items only. Nothing
 * then records a deployment result, and the Pull Request comment carries no status at all: no
 * result title, no banner (a "tovalidate" comment has none) and no code coverage section.
 *
 * A failure already reported (ex: a post-deploy action allowed to fail) is never overwritten.
 */
export function shouldReportNoMetadataDeploymentSuccess(
  processedDeploymentCount: number,
  hasDestructiveChanges: boolean,
  prData: { status?: string; deployStatus?: string }
): boolean {
  if (processedDeploymentCount > 0 || hasDestructiveChanges) {
    return false;
  }
  return !prData?.deployStatus && prData?.status !== 'invalid';
}

/**
 * Pull Request data recording a successful QuickDeploy.
 *
 * A QuickDeploy releases a validation already performed by the validation job: it runs no Apex
 * test and returns no code coverage, so it skips the deployment result parsing that records the
 * status of a regular deployment. Without an explicit status here, the deployment comment stays
 * "tovalidate": it displays neither its result title nor its deployment banner.
 *
 * The last deployment result always wins: a failure recorded earlier (ex: a previous attempt of
 * the same job, fixed by a manual action before the job was run again) is cleared, so the comment
 * displays the success alone instead of keeping a failure title or a failure banner. A failure
 * happening after this point (deployment actions, code coverage) is recorded later, so it still
 * takes over.
 */
export function buildDeploymentSuccessPrData(
  existingPrData: Partial<PullRequestData>,
  options: { check?: boolean; quickDeploy?: boolean } = {}
): Partial<PullRequestData> {
  const successTitle = options.check === true ? '✅ Deployment check success' : '✅ Deployment success';
  // A title recorded by a failed attempt must not survive the success that follows it
  const previousTitle = existingPrData.title?.startsWith('❌') ? undefined : existingPrData.title;
  const prData: Partial<PullRequestData> = {
    messageKey: existingPrData.messageKey ?? 'deployment',
    title: previousTitle ?? successTitle,
    deployStatus: 'valid',
    status: 'valid',
  };
  if (options.quickDeploy === true) {
    // Displayed in the Pull Request comment: explains why no Apex test ran on this job
    prData.usedQuickDeploy = true;
  }
  return prData;
}

// Populate pullRequestData with a success message when there is no metadata to deploy,
// so the resulting PR comment is rendered as a successful deployment instead of an empty body.
// Without it the comment carries no status at all, so it displays neither its result title nor
// its banner (a "tovalidate" comment has none).
function setNoMetadataDeploymentSuccess(check: boolean, reason?: string): void {
  const defaultReason = "No metadata to deploy: the package.xml is empty so nothing was sent to the target org.";
  const prData: Partial<PullRequestData> = {
    messageKey: "deployment",
    title: check ? "✅ Deployment check success - No metadata to deploy" : "✅ Deployment success - No metadata to deploy",
    // The reason alone: the verdict of the comment already says whether the job succeeded, and a
    // deployment action can still fail after this (an actions-only Pull Request), which a
    // "the deployment succeeded" here would contradict
    deployErrorsMarkdownBody: reason || defaultReason,
    deployStatus: "valid",
    status: "valid",
    metadataOutcome: "nothing-to-deploy",
  };
  setPullRequestData(prData);
}

/**
 * Tell the Pull Request comment what Salesforce accepted, as soon as it accepted it: the post-deployment
 * actions and the code coverage check that follow can still fail the job and post the comment, which
 * must then say that the metadata is in the org.
 */
function recordDeployedMetadataInPrData(deploymentMetrics: DeploymentMetrics, check: boolean, usedQuickDeploy = false): void {
  // How the metadata reached the org, for the Metadata row of the deployment comment
  const prData: Partial<PullRequestData> = { deploymentMode: deploymentMetrics.delta ? 'delta' : 'full' };
  if (isComponentChangeDetailComplete(deploymentMetrics)) {
    prData.deploymentMetrics = {
      deployed: deploymentMetrics.componentsDeployed,
      created: deploymentMetrics.componentsCreated,
      updated: deploymentMetrics.componentsUpdated,
      deleted: deploymentMetrics.componentsDeleted,
      unchanged: deploymentMetrics.componentsUnchanged,
    };
  }
  if (!check) {
    prData.metadataOutcome = 'deployed';
  }
  if (usedQuickDeploy) {
    prData.usedQuickDeploy = true;
  }
  setPullRequestData(prData);
}

export interface DeploymentMetrics {
  componentsDeployed: number;
  // Subset of componentsDeployed that were deletions (destructive changes).
  componentsDeleted: number;
  // Subsets of componentsDeployed telling what the deployment really altered in the org: a FULL
  // deployment sends the whole package.xml, so componentsDeployed alone says nothing about impact.
  componentsCreated: number;
  componentsUpdated: number;
  // Components sent to the org that were already identical to what was deployed
  componentsUnchanged: number;
  // Components the four counters above were built from. Compared with componentsDeployed to know
  // whether the detail covered the whole deployment or only some of its package.xml files.
  componentsChangeTotal: number;
  // False when no deployment gave us per-component detail: the four counters above are then
  // meaningless and must not be reported.
  componentsChangeDetail: boolean;
  componentsTotal: number;
  componentsFailed: number;
  testsRun: number;
  testsFailed: number;
  testsTotal: number;
  codeCoveragePercent: number | null;
  quickDeploy: boolean;
  delta: boolean;
  success: boolean;
  durationSeconds: number;
  // Job id and status of the last deployment sent to the org, so a caller can follow it
  deployId?: string | null;
  deployStatus?: string | null;
}

/**
 * "Deployed components" line of the Pull Request comment.
 *
 * A FULL deployment sends the whole package.xml, so the number of deployed components is the size
 * of the project, not the size of the release: the split says how many components the org actually
 * gained, lost or saw rewritten. Returns an empty string when the deploy results did not carry
 * per-component detail for every deployed component, so the comment keeps no line rather than an
 * all-zeros or partial one.
 *
 * Kept on a single line, like the notification row: the split is four small numbers, and a bullet
 * list for them costs five lines in a comment that already stacks a dozen sections.
 */
export function buildDeployedComponentsMarkdown(deploymentMetrics: DeploymentMetrics, check: boolean): string {
  if (!isComponentChangeDetailComplete(deploymentMetrics)) {
    return '';
  }
  const changed =
    deploymentMetrics.componentsCreated + deploymentMetrics.componentsUpdated + deploymentMetrics.componentsDeleted;
  const prefix =
    check === true
      ? `**Simulated deployment:** ${deploymentMetrics.componentsDeployed} components validated against the org, ${changed} would change`
      : `**Deployed components:** ${deploymentMetrics.componentsDeployed} sent to the org, ${changed} changed`;
  return (
    prefix +
    ` (${deploymentMetrics.componentsCreated} created, ${deploymentMetrics.componentsUpdated} updated,` +
    ` ${deploymentMetrics.componentsDeleted} deleted, ${deploymentMetrics.componentsUnchanged} unchanged)`
  );
}

/**
 * Add the created / updated / deleted / unchanged split of one deploy result to the accumulated
 * metrics, so a deployment made of several package.xml files reports consolidated figures.
 */
function accumulateComponentChanges(deploymentMetrics: DeploymentMetrics, deployResultJson: any): void {
  const changes = countDeployComponentChanges(deployResultJson);
  if (!changes.detailed) {
    return;
  }
  deploymentMetrics.componentsChangeDetail = true;
  deploymentMetrics.componentsCreated += changes.created;
  deploymentMetrics.componentsUpdated += changes.updated;
  deploymentMetrics.componentsDeleted += changes.deleted;
  deploymentMetrics.componentsUnchanged += changes.unchanged;
  deploymentMetrics.componentsChangeTotal += changes.total;
}

/**
 * Keep the job id and the status of a deploy result in the metrics. The placeholder result of a
 * deployment of destructive changes only has no job id in the org.
 */
export function recordDeployIdAndStatus(deploymentMetrics: DeploymentMetrics, deployResultJson: any): void {
  const deployId = deployResultJson?.id;
  if (!deployId || deployId === 'destructiveChangesOnly') {
    return;
  }
  deploymentMetrics.deployId = deployId;
  deploymentMetrics.deployStatus = deployResultJson.status || null;
}

/**
 * Job id of a deployment that is still running in the org when the Salesforce CLI stopped waiting
 * for it (--wait reached), else null
 */
export function getClientTimeoutDeployId(deployErrorJson: any): string | null {
  const clientTimeout = deployErrorJson?.name === 'ClientTimeoutError' || deployErrorJson?.code === 'ClientTimeoutError';
  return clientTimeout ? deployErrorJson?.data?.id || null : null;
}

function buildEmptyDeploymentMetrics(options: { quickDeploy: boolean; delta: boolean; startTime: number }): DeploymentMetrics {
  return {
    componentsDeployed: 0,
    componentsDeleted: 0,
    componentsCreated: 0,
    componentsUpdated: 0,
    componentsUnchanged: 0,
    componentsChangeTotal: 0,
    componentsChangeDetail: false,
    componentsTotal: 0,
    componentsFailed: 0,
    testsRun: 0,
    testsFailed: 0,
    testsTotal: 0,
    codeCoveragePercent: null,
    quickDeploy: options.quickDeploy,
    delta: options.delta,
    success: true,
    durationSeconds: Math.round((Date.now() - options.startTime) / 1000),
    deployId: null,
    deployStatus: null,
  };
}

export async function smartDeploy(
  packageXmlFile: string,
  check = false,
  testlevel = 'RunLocalTests',
  debugMode = false,
  commandThis: any = this,
  options: {
    targetUsername: string;
    conn: any; // Connection from Salesforce
    // Only initOrgMetadatas may opt out of a validation inherited from CI.
    scratchInit?: boolean;
    testClasses: string;
    postDestructiveChanges?: string;
    preDestructiveChanges?: string;
    delta?: boolean;
    destructiveChangesAfterDeployment?: boolean;
    extraCommands?: any[];
    deferSuccessPullRequestComment?: boolean;
    // Plugin whose test selection is applied, to say so in the logs when its tests do not run
    testSelectionPlugin?: string;
    // Target of the replacement rules: a major branch, null for a dev sandbox or scratch org
    // (the default), false to skip them
    replacementRules?: { targetBranch: string | null } | false;
    // The Pull Request changed no metadata: run the deployment actions, send nothing to the org
    skipMetadataDeployment?: { reason: string };
    asyncPlan?: SmartPlan;
    smartTarget?: { org: Org; agent?: boolean; major?: boolean };
  }
): Promise<any> {

  if (!check && options.asyncPlan && (!options.conn || !options.targetUsername ||
    (options.conn.getUsername && options.conn.getUsername() !== options.targetUsername))) {
    throw new SfError(t('asyncJobMissing'));
  }

  elapseStart('all deployments');
  // Start from a clean slate so the post-deployment notification only reports this run's actions,
  // and so custom function outputs never leak from a previous deployment of the same process
  resetExecutedDeploymentActions();
  resetActionOutputsRegistry();
  resetDeploymentComponentsReport();
  const deployStartTime = Date.now();
  let quickDeploy = false;
  const deploymentMetrics: DeploymentMetrics = buildEmptyDeploymentMetrics({ quickDeploy, delta: options.delta === true, startTime: deployStartTime });
  // A wrong condition must stop the job before the metadata is deployed, not after
  const deploymentWaitFor = (await getConfig('branch')).deploymentWaitFor;
  assertDeploymentWaitForValid(deploymentWaitFor);

  // Decided by deploy:smart before any delta was computed: the log line was written there
  if (options.skipMetadataDeployment) {
    return await completeWithoutMetadataDeployment(check, options, deployStartTime, { reason: options.skipMetadataDeployment.reason });
  }

  // Check package.xml emptiness
  const packageXmlIsEmpty = !fs.existsSync(packageXmlFile) || await isPackageXmlEmpty(packageXmlFile);

  // Check if destructive changes files exist and have content
  const hasDestructiveChanges = (
    (!!options.preDestructiveChanges && fs.existsSync(options.preDestructiveChanges) &&
      !(await isPackageXmlEmpty(options.preDestructiveChanges))) ||
    (!!options.postDestructiveChanges && fs.existsSync(options.postDestructiveChanges) &&
      !(await isPackageXmlEmpty(options.postDestructiveChanges)))
  );

  // Check if files exist but are empty
  const hasEmptyDestructiveChanges = (
    (!!options.preDestructiveChanges && fs.existsSync(options.preDestructiveChanges) &&
      await isPackageXmlEmpty(options.preDestructiveChanges)) ||
    (!!options.postDestructiveChanges && fs.existsSync(options.postDestructiveChanges) &&
      await isPackageXmlEmpty(options.postDestructiveChanges))
  );

  // Special case: both package.xml and destructive changes files exist but are empty
  if (packageXmlIsEmpty && hasEmptyDestructiveChanges && !hasDestructiveChanges) {
    return await completeWithoutMetadataDeployment(check, options, deployStartTime, {
      log: () => uxLog("action", this, c.cyan(t('bothPackageXmlAndDestructiveChangesFiles'))),
    });
  }

  // If we have empty package.xml and no destructive changes, there's nothing to do
  if (packageXmlIsEmpty && !hasDestructiveChanges) {
    return await completeWithoutMetadataDeployment(check, options, deployStartTime, {
      log: () => uxLog("action", this, t('noDeploymentOrDestructiveChangesToPerform')),
    });
  }

  // If we have empty package.xml but destructive changes, log it
  if (packageXmlIsEmpty && hasDestructiveChanges) {
    uxLog("action", this, c.cyan(t('packageXmlIsEmptyButDestructiveChanges')));
  }

  const splitDeployments = await buildDeploymentPackageXmls(packageXmlFile, check, debugMode, options);
  const messages: any[] = [];
  let deployXmlCount = splitDeployments.length;
  const originallySplit = deployXmlCount > 1;

  // If no deployments are planned but we have destructive changes, add a deployment with the existing package.xml
  if (deployXmlCount === 0 && hasDestructiveChanges) {
    uxLog("action", this, c.cyan(t('creatingDeploymentForDestructiveChanges')));
    splitDeployments.push({
      label: 'package-for-destructive-changes',
      packageXmlFile: packageXmlFile,
      order: options.destructiveChangesAfterDeployment ? 999 : 0,
    });
    deployXmlCount = 1;
  } else if (deployXmlCount === 0) {
    return await completeWithoutMetadataDeployment(check, options, deployStartTime, {
      log: () => uxLog("other", this, t('noDeploymentToPerform')),
    });
  }
  // Run deployment pre-commands
  if (options.asyncPlan && (splitDeployments.some(item => !item.packageXmlFile || item.dataPath || item.retry ||
    item.waitBefore || item.waitAfter) || new Set(splitDeployments.map(item => item.packageXmlFile)).size !== splitDeployments.length ||
    (splitDeployments.length > 1 && (check || hasDestructiveChanges)) ||
    (!check && (options.destructiveChangesAfterDeployment || options.extraCommands?.length)))) {
    throw new SfError(t('asyncSmartUnsupported'));
  }
  // Expose the package.xml files of the deployment plan so pre-deploy actions can update them
  // (ex: remove-packagexml-items actions filter their content before the metadata deploy step)
  globalThis.pendingDeploymentPackageXmlFiles = splitDeployments.map((deployment) => deployment.packageXmlFile);
  try {
    if (options.asyncPlan) setPullRequestData({ preDeployActions: undefined });
    await executePrePostCommands('commandsPreDeploy', { success: true, checkOnly: check, extraCommands: options.extraCommands, claimActions: options.asyncPlan?.claimActions });
  } finally {
    delete globalThis.pendingDeploymentPackageXmlFiles;
  }
  // Freeze the filtered order after pre-actions. No later process rebuilds the plan.
  if (options.asyncPlan && splitDeployments.length > 1) {
    for (let i = splitDeployments.length - 1; i >= 0; i--) {
      const file = splitDeployments[i].packageXmlFile;
      if (await isPackageXmlEmpty(file, { ignoreStandaloneParentItems: true }) || await countPackageXmlItems(file) === 0) {
        splitDeployments.splice(i, 1);
        deployXmlCount--;
      }
    }
  }
  // Replacement rules: the files of the deployment are changed in place for the target org, and
  // always restored. Quick deploy reuses the validated package, which got the same changes.
  // Configured retries belong to execCommand. Otherwise stage only the metadata being submitted.
  const direct = check && (isCI || isJenkins()) && !options.asyncPlan && !options.smartTarget
    ? directSmartCheckTarget(options.conn, options.targetUsername) : undefined;
  const target = !splitDeployments.some(item => item.retry) && (!process.env.SFDX_DEPLOY_DEV_DEBUG || check)
    ? options.smartTarget ?? (direct ? { org: direct, agent: false, major: false } : undefined) : undefined;
  let dummyActions = process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY === 'true';
  const replacementSession = target || options.asyncPlan || options.replacementRules === false
    ? null
    : await startDeploymentReplacementRules(splitDeployments, commandThis, options);
  // Replace quick actions with dummy content in case we have dependencies between Flows & QuickActions.
  // Done after the replacement rules: restoreQuickActions puts back the files the rules changed, then
  // the restore of the rules puts back the files of git, in the reverse order of the changes.
  const backups = new Map<string, Buffer>();
  if (!target && !options.asyncPlan && dummyActions) await replaceQuickActionsWithDummy(backups);
  const stage = async (plan: SmartPlan, deployment: any) => {
    plan.destructive = hasDestructiveChanges;
    const release = await reserveSmartSources();
    let session: Awaited<ReturnType<typeof startDeploymentReplacementRules>> = null;
    plan.restore = async () => {
      await restoreQuickActions(backups);
      if (session && session.restore() < session.changedFiles) throw release.blocked();
      if (!session && options.replacementRules !== false) throw release.blocked();
      release();
    };
    if (options.replacementRules !== false) {
      release.staging();
      session = await startDeploymentReplacementRules([deployment], commandThis, options);
      if (!session) throw release.blocked();
    }
    if (dummyActions) {
      release.staging();
      await replaceQuickActionsWithDummy(backups);
    }
    release.staging(!!session?.possiblyEdited || backups.size > 0);
  };
  // Deployments that were actually sent to the org. A deployment whose package.xml ends up empty is
  // skipped below, and when every one of them is skipped nothing sets the deployment result: the
  // Pull Request comment then displays no status, no banner and no code coverage section.
  let processedDeploymentCount = 0;
  try {
    // Process items of deployment plan
    uxLog("action", this, c.cyan(t('processingSplitDeploymentsBuildFromDeploymentPlan')));
    uxLog("other", this, c.whiteBright(JSON.stringify(splitDeployments, null, 2)));
    for (const deployment of splitDeployments) {
      elapseStart(`deploy ${deployment.label}`);

      // Skip this deployment if package.xml is empty AND it's not a special destructive changes deployment
      // AND there are no destructive changes
      const isDestructiveChangesDeployment = deployment.label === 'package-for-destructive-changes';
      const packageXmlEmpty = await isPackageXmlEmpty(deployment.packageXmlFile, { ignoreStandaloneParentItems: true });

      if (packageXmlEmpty && !isDestructiveChangesDeployment && !hasDestructiveChanges) {
        uxLog(
          "log",
          commandThis,
          c.grey(
            `Skipped ${c.bold(
              deployment.label
            )} deployment because package.xml is empty or contains only standalone parent items.\n${c.grey(
              c.italic('This may be related to filtering using package-no-overwrite.xml or packageDeployOnChange.xml')
            )}`
          )
        );
        deployXmlCount--;
        elapseEnd(`deploy ${deployment.label}`);
        continue;
      }
      let message = '';
      // Wait before deployment item process if necessary
      if (deployment.waitBefore) {
        uxLog("log", commandThis, `Waiting ${deployment.waitBefore} seconds before deployment according to deployment plan`);
        await new Promise((resolve) => setTimeout(resolve, deployment.waitBefore * 1000));
      }
      // Deployment of type package.xml file
      if (deployment.packageXmlFile) {
        const nbDeployedItems = await countPackageXmlItems(deployment.packageXmlFile);

        if (nbDeployedItems === 0 && !hasDestructiveChanges) {
          uxLog(
            "warning",
            commandThis,
            c.yellow(
              `Skipping deployment of ${c.bold(deployment.label)} because package.xml is empty and there are no destructive changes.`
            )
          );
          deployXmlCount--;
          elapseEnd(`deploy ${deployment.label}`);
          continue;
        }
        processedDeploymentCount++;

        uxLog(
          "action",
          commandThis,
          c.cyan(
            `${check ? 'Simulating deployment of' : 'Deploying'} ${c.bold(deployment.label)} package: ${deployment.packageXmlFile
            } (${nbDeployedItems} items)${hasDestructiveChanges ? ' with destructive changes' : ''}...`
          )
        );
        await warnOnDuplicateFolderMetadataApiNames(deployment.packageXmlFile, commandThis);
        const branchConfig = await getConfig('branch');
        // Try QuickDeploy
        if (check === false && (process.env?.SFDX_HARDIS_QUICK_DEPLOY || '') !== 'false') {
          // A validation covers one ZIP. Never replay the same Quick Deploy for each serial step.
          // initOrgMetadatas deploys to a fresh scratch by username only. A CI validation belongs to another org.
          const scratchInit = options.scratchInit === true && options.conn === null && !options.smartTarget && !options.asyncPlan &&
            options.targetUsername && testlevel === 'NoTestRun' && !options.testClasses;
          const deploymentCheckId = !scratchInit && splitDeployments.length === 1 && !originallySplit
            ? await GitProvider.getDeploymentCheckId() : null;
          if (deploymentCheckId && options.asyncPlan) {
            options.asyncPlan.quickValidation = deploymentCheckId;
            options.asyncPlan.context = {
              real: true, quick: true, testlevel: 'NoTestRun', testClasses: '', delta: options.delta === true,
              label: 'quick-deploy', started: deployStartTime, preActions: smartActionFacts(getPullRequestData().preDeployActions),
            };
            return { messages, quickDeploy: true, deployXmlCount, deploymentMetrics };
          }
          if (deploymentCheckId) {
            // Even when the full deploy uses CLI retries, Quick Deploy must never be replayed.
            const org = options.smartTarget?.org ?? directSmartCheckTarget(options.conn, options.targetUsername);
            if (!org) throw new SfError(t('asyncJobMissing'));
            const quickDeployStartTime = Date.now();
            const quickDeployRes = await foregroundQuickDeploy(org, deploymentCheckId, {
              real: true, testlevel: 'NoTestRun', testClasses: '', delta: options.delta === true,
              label: deployment.label, started: quickDeployStartTime,
            }, undefined, debugMode);
            if (quickDeployRes.status === 0) {
              uxLog("success", commandThis, c.green(t('successfullyProcessedQuickdeployForDeploymentid', { deploymentCheckId })));
              if (options.testSelectionPlugin) {
                uxLog("warning", commandThis, c.yellow(t('pluginTestSelectionNotRun', { plugin: options.testSelectionPlugin, mode: 'Quick Deploy' })));
              }
              uxLog(
                "warning",
                commandThis,
                c.yellow(
                  'If you do not want to use QuickDeploy feature, define env variable SFDX_HARDIS_QUICK_DEPLOY=false'
                )
              );
              quickDeploy = true;
              deploymentMetrics.quickDeploy = true;
              // Records the success and explains why no Apex test ran on this job
              setPullRequestData(buildDeploymentSuccessPrData(getPullRequestData(), { check: check, quickDeploy: true }));
              // Store complete deployment result as a CI artifact, then display a readable summary
              const quickDeployReportFile = await writeDeployResultReportFile(
                { status: quickDeployRes.status, result: quickDeployRes.result },
                target ? deployment.label + '-' + quickDeployRes.result.id : deployment.label
              );
              logDeployResultSummary(commandThis, { status: quickDeployRes.status, result: quickDeployRes.result }, {
                check: check,
                label: deployment.label,
                delta: options.delta === true,
                quickDeploy: true,
                durationMs: Date.now() - quickDeployStartTime,
                reportFile: quickDeployReportFile,
              });
              const quickDeployResultJson = quickDeployRes.result;
              if (quickDeployResultJson) {
                deploymentMetrics.componentsDeployed += Number(quickDeployResultJson.numberComponentsDeployed || 0);
                accumulateComponentChanges(deploymentMetrics, quickDeployResultJson);
                recordDeployIdAndStatus(deploymentMetrics, quickDeployResultJson);
                recordDeployedMetadataInPrData(deploymentMetrics, check, true);
                recordDeployResult(quickDeployResultJson, { quickDeploy: true });
                deploymentMetrics.componentsTotal += Number(quickDeployResultJson.numberComponentsTotal || 0);
                deploymentMetrics.componentsFailed += Number(quickDeployResultJson.numberComponentErrors || 0);
                deploymentMetrics.testsRun += Number(quickDeployResultJson.numberTestsCompleted || 0);
                deploymentMetrics.testsFailed += Number(quickDeployResultJson.numberTestErrors || 0);
                deploymentMetrics.testsTotal += Number(quickDeployResultJson.numberTestsTotal || 0);
              }
              // A Quick Deploy runs no Apex test: no coverage file belongs to it
              await emitSalesforceRunEvent(commandThis, {
                event: getDeployRunEventName(check),
                checkOnly: check,
                status: 'success',
                deploymentLabel: deployment.label,
                coverageExpected: false,
                targetUsername: options.targetUsername,
              });
              continue;
            } else {
              uxLog(
                "warning",
                commandThis,
                c.yellow(
                  `Unable to perform QuickDeploy for deploymentId ${deploymentCheckId}.\n${summarizeDeployErrorMessage(quickDeployRes.errorMessage)}.`
                )
              );
              uxLog("warning", commandThis, c.yellow("Switching back to effective deployment not using QuickDeploy: that's ok 😊"));
            }
          }
          // Adjust testlevel for deployment if needed for special case testCoverageNotBlocking
          else if (check === false && branchConfig?.testCoverageNotBlocking === true) {
            const isProdOrg = await isProductionOrg(options.targetUsername || "", options);
            if (!isProdOrg) {
              testlevel = 'NoTestRun';
              uxLog(
                "success",
                commandThis,
                c.green(
                  'Note: run with NoTestRun as we had previously succeeded to simulate the deployment with testCoverageNotBlocking=true'
                )
              );
            }
          }
        }
        // A plugin selection never starts as NoTestRun: reaching it here means the tests were dropped above
        if (options.testSelectionPlugin && testlevel === 'NoTestRun') {
          uxLog("warning", commandThis, c.yellow(t('pluginTestSelectionNotRun', { plugin: options.testSelectionPlugin, mode: 'NoTestRun' })));
        }
        // No QuickDeploy Available, or QuickDeploy failing : try full deploy
        if (options.asyncPlan) {
          options.asyncPlan.args = smartArgs(deployment.packageXmlFile, testlevel, options, check);
          options.asyncPlan.context = {
            testlevel, testClasses: options.testClasses || '', delta: options.delta === true,
            label: check ? deployment.label : 'smart-deploy', started: deployStartTime, real: !check,
            steps: splitDeployments.length > 1 ? smartSteps(splitDeployments.slice(1).map(item => item.packageXmlFile)) : undefined,
            preActions: smartActionFacts(getPullRequestData().preDeployActions),
          };
          // The reserved job submits immediately after preparation. Keep substitutions in place
          // until Salesforce has received the ZIP, even though this function returns first.
          await stage(options.asyncPlan, deployment);
          options.asyncPlan.finish = async report => {
            const output = await finishSmartReport(report, deploymentMetrics, true, testlevel, branchConfig, commandThis,
              options, deployment, deployStartTime);
            await executePrePostCommands('commandsPostDeploy', { success: true, checkOnly: true, extraCommands: options.extraCommands });
            await postDeploymentPullRequestComment(true);
            return output;
          };
          elapseEnd(`deploy ${deployment.label}`);
          elapseEnd('all deployments');
          return { messages, quickDeploy, deployXmlCount, deploymentMetrics };
        }
        if (target) {
          const username = target.org.getUsername();
          if (!username) throw new SfError(t('asyncJobMissing'));
          const started = Date.now();
          await runSmartCheck(target.org, {
            agent: target.agent, 'major-branch-check': target.major, check,
            wait: getEnvVar('SFDX_DEPLOY_WAIT_MINUTES') || '120',
          }, async plan => {
            plan.args = smartArgs(deployment.packageXmlFile, testlevel, { ...options, targetUsername: username }, check);
            if (process.env.SFDX_DEPLOY_DEV_DEBUG) plan.args.push('--dev-debug');
            if (debugMode) plan.args.push('--verbose');
            plan.context = {
              testlevel, testClasses: options.testClasses || '', delta: options.delta === true,
              label: deployment.label, started, real: !check, stepOnly: splitDeployments.length > 1,
              preActions: smartActionFacts(getPullRequestData().preDeployActions),
            };
            await stage(plan, deployment);
          }, async report => {
            message = await finishSmartReport(report, deploymentMetrics, check, testlevel, branchConfig, commandThis,
              { ...options, targetUsername: username }, deployment, started);
          }, undefined, undefined, check && (isCI || isJenkins()) ? { file: RUNNING_DEPLOYMENT_SIMULATION_FILE } : undefined);
        } else {
          const reportDir = await getReportDirectory();
          const hasCoverageFormatterJson =
            process.env?.COVERAGE_FORMATTER_JSON === "true" && testlevel !== 'NoTestRun' ?
              true :
              (testlevel === 'NoTestRun' || branchConfig?.skipCodeCoverage === true) ?
                false :
                true
            ;
          const hasCoverageFormatterJsonSummary = (testlevel === 'NoTestRun' || branchConfig?.skipCodeCoverage === true) ? false : true;
          const deployCommand =
            `sf project deploy` +
            // (check && testlevel !== 'NoTestRun' ? ' validate' : ' start') + // Not until validate command is correct and accepts ignore-warnings
            ' start' +
            // (check && testlevel === 'NoTestRun' ? ' --dry-run' : '') + // validate with NoTestRun does not work, so use --dry-run
            (check ? ' --dry-run' : '') +
            ` --manifest "${deployment.packageXmlFile}"` +
            ' --ignore-warnings' + // So it does not fail in for objectTranslations stuff for example
            ' --ignore-conflicts' + // With CICD we are supposed to ignore them
            ((hasCoverageFormatterJson || hasCoverageFormatterJsonSummary) ? ` --results-dir "${reportDir}"` : '') +
            ` --test-level ${testlevel}` +
            (options.testClasses && testlevel !== 'NoTestRun' ? ` --tests ${options.testClasses}` : '') +
            (options.preDestructiveChanges ? ` --pre-destructive-changes "${options.preDestructiveChanges}"` : '') +
            (options.postDestructiveChanges && !(options.destructiveChangesAfterDeployment === true) ? ` --post-destructive-changes "${options.postDestructiveChanges}"` : '') +
            (options.targetUsername ? ` -o ${options.targetUsername}` : '') +
            (hasCoverageFormatterJsonSummary ? ' --coverage-formatters json-summary' : '') +
            (hasCoverageFormatterJson ? ' --coverage-formatters json' : '') +
            (debugMode ? ' --verbose' : '') +
            ` --wait ${getEnvVar("SFDX_DEPLOY_WAIT_MINUTES") || '120'}` +
            (process.env.SFDX_DEPLOY_DEV_DEBUG ? ' --dev-debug' : '') +
            ` --json`;
          let deployRes;
          const deployCommandStartTime = Date.now();
          // The legacy child does not expose an accepted ID until exit. Never guess from another job's cache.
          try {
            deployRes = await execCommand(deployCommand, commandThis, {
              output: false,
              debug: debugMode,
              fail: true,
              retry: deployment.retry || null,
            });
          } catch (e: any) {
            await generateApexCoverageOutputFile();

            // Special handling for "nothing to deploy" error with destructive changes
            if ((e.stdout + e.stderr).includes("No local changes to deploy") && hasDestructiveChanges) {

              uxLog("warning", commandThis, c.yellow(c.bold(
                'Received "Nothing to Deploy" error, but destructive changes are present. ' +
                'This can happen when only destructive changes are being deployed.'
              )));

              // Create a minimal response to avoid terminal freeze
              deployRes = {
                status: 0,  // Treat as success
                stdout: JSON.stringify({
                  status: 0,
                  result: {
                    success: true,
                    id: "destructiveChangesOnly",
                    details: {
                      componentSuccesses: [],
                      runTestResult: null
                    }
                  }
                }),
                stderr: ""
              };
            } else {
              deployRes = await handleDeployError(e, check, branchConfig, commandThis, options, deployment);
            }
          }

          message = await finishSmartResult(deployRes, deploymentMetrics, check, quickDeploy, testlevel,
            branchConfig, commandThis, options, deployment, deployCommandStartTime);
        }
        // Restore quickActions after deployment of main package
        if (deployment.label === 'calculated-package-xml' || deployment.packageXmlFile.includes('mainPackage.xml')) {
          dummyActions = false;
          await restoreQuickActions(backups);
        }
        elapseEnd(`deploy ${deployment.label}`);
      }
      // Deployment of type data import
      else if (deployment.dataPath) {
        const dataPath = path.resolve(deployment.dataPath);
        await importData(dataPath, commandThis, options);
        processedDeploymentCount++;
      }
      // Wait after deployment item process if necessary
      if (deployment.waitAfter) {
        uxLog("log", commandThis, `Waiting ${deployment.waitAfter} seconds after deployment according to deployment plan`);
        await new Promise((resolve) => setTimeout(resolve, deployment.waitAfter * 1000));
      }
      messages.push(message);
    }
  } finally {
    if (!target && !options.asyncPlan) {
      await restoreQuickActions(backups);
      replacementSession?.restore();
    }
  }
  // Nothing was sent to the org because every planned deployment was skipped: report the same
  // success as the paths that detect an empty package.xml before building the deployment plan,
  // otherwise the Pull Request comment carries no status at all. Said before the post-deployment
  // actions: when one of them fails, the comment it posts must still say nothing was deployed.
  if (shouldReportNoMetadataDeploymentSuccess(processedDeploymentCount, hasDestructiveChanges, getPullRequestData())) {
    uxLog("action", this, c.cyan(t('allDeploymentsSkippedEmptyPackageXml')));
    setNoMetadataDeploymentSuccess(
      check,
      "No metadata to deploy: every item of the deployment package was filtered out before the deployment (package-no-overwrite.xml, packageDeployOnChange.xml or a remove-packagexml-items action), so nothing was sent to the target org."
    );
  }
  // Work the deployment started in the org (decision table activation...) must be over before the
  // post-deployment actions. A check changed nothing in the org, and nothing was sent when every
  // deployment was skipped: no wait then.
  if (!check && processedDeploymentCount > 0) {
    await waitForDeploymentConditions(deploymentWaitFor, options.conn || globalThis.jsForceConn);
  }
  // Run deployment post commands
  await executePrePostCommands('commandsPostDeploy', { success: true, checkOnly: check, extraCommands: options.extraCommands, claimActions: options.asyncPlan?.claimActions });
  // Post pull request comment if available
  options.asyncPlan?.claimActions?.();
  await postDeploymentPullRequestComment(check, { defer: options.deferSuccessPullRequestComment === true });
  elapseEnd('all deployments');
  deploymentMetrics.quickDeploy = quickDeploy;
  deploymentMetrics.durationSeconds = Math.round((Date.now() - deployStartTime) / 1000);
  return { messages, quickDeploy, deployXmlCount, deploymentMetrics };
}

/**
 * The end of a deployment that sends no metadata to the org: the deployment actions still run on
 * both sides of the missing deployment, and the comment says why nothing was deployed.
 */
async function completeWithoutMetadataDeployment(
  check: boolean,
  options: { asyncPlan?: SmartPlan; delta?: boolean; extraCommands?: any[]; deferSuccessPullRequestComment?: boolean },
  deployStartTime: number,
  outcome: { log?: () => void; reason?: string }
): Promise<{ messages: any[]; quickDeploy: boolean; deployXmlCount: number; deploymentMetrics: DeploymentMetrics }> {
  await executePrePostCommands('commandsPreDeploy', { success: true, checkOnly: check, extraCommands: options.extraCommands, claimActions: options.asyncPlan?.claimActions });
  outcome.log?.();
  setNoMetadataDeploymentSuccess(check, outcome.reason);
  await executePrePostCommands('commandsPostDeploy', { success: true, checkOnly: check, extraCommands: options.extraCommands, claimActions: options.asyncPlan?.claimActions });
  options.asyncPlan?.claimActions?.();
  await postDeploymentPullRequestComment(check, { defer: options.deferSuccessPullRequestComment === true });
  return {
    messages: [],
    quickDeploy: false,
    deployXmlCount: 0,
    deploymentMetrics: buildEmptyDeploymentMetrics({ quickDeploy: false, delta: options.delta === true, startTime: deployStartTime }),
  };
}

export async function stageSmartStep(file: string, commandThis: any, targetUsername: string, conn: any) {
  const { resolveReplacementRulesTargetBranch } = await import('../replacementRules/engine/ruleEngine.js');
  const replacementRules = { targetBranch: await resolveReplacementRulesTargetBranch() };
  const release = await reserveSmartSources();
  release.staging();
  const session = await startDeploymentReplacementRules([{ packageXmlFile: file }], commandThis, { targetUsername, conn, replacementRules });
  if (!session) throw release.blocked();
  release.staging(session.possiblyEdited);
  return () => {
    if (session.restore() < session.changedFiles) throw release.blocked();
    release();
  };
}

export async function foregroundQuickDeploy(org: Parameters<typeof runSmartCheck>[0], validation: string, context: SmartContext,
  job?: Parameters<typeof runSmartCheck>[4], debugMode = false) {
  // Fixed stderr messages only. API reports and errors can contain credentials or customer data.
  const debug = debugMode || process.env.SFDX_DEPLOY_DEV_DEBUG === 'true';
  if (debug) console.error('[Quick Deploy] Checking validation via Metadata API');
  let result: ReturnType<typeof finishSmartQuickDeploy> | undefined;
  // Only this preparation failure permits fallback. Never classify a submission or polling error by message.
  try {
    await runSmartCheck(org, { wait: getEnvVar('SFDX_DEPLOY_WAIT_MINUTES') || '120' }, async plan => {
      plan.quickValidation = validation;
      plan.context = context;
    }, async report => {
      result = finishSmartQuickDeploy(report);
    }, job);
  } catch (error) {
    if (!(error instanceof QuickDeployIneligible)) {
      if (debug) console.error('[Quick Deploy] Could not confirm deployment success');
      throw error;
    }
    if (debug) console.error('[Quick Deploy] Validation ineligible before submission');
    return { status: 1, errorMessage: error.message, result: undefined };
  }
  if (!result) throw new SfError(t('asyncJobUnknown'));
  if (debug) console.error('[Quick Deploy] Deployment succeeded');
  return result;
}

// A submitted Quick Deploy is terminal. Never issue another metadata submission.
export function finishSmartQuickDeploy(report: any) {
  if (!report.success) throw definitiveCompletionFailure(new SfError(report.id + ' ' + report.status));
  return { status: 0, result: report, errorMessage: report.errorMessage || report.status };
}

export async function finishSmartCheck(report: any, context: SmartContext, commandThis: any, targetUsername: string, conn: any,
  defer = false) {
  const { testlevel, testClasses, delta, label, started } = context;
  const options = { targetUsername, conn, testClasses, delta };
  const branchConfig = await getConfig('branch');
  setPullRequestData({ preDeployActions: smartActionSummary(context.preActions) });
  const check = !context.real;
  const metrics = buildEmptyDeploymentMetrics({ quickDeploy: !!context.quick, delta, startTime: started });
  for (const prior of context.previous ?? []) {
    metrics.componentsDeployed += prior.componentsDeployed;
    metrics.componentsTotal += prior.componentsTotal;
    metrics.componentsCreated += prior.componentsCreated;
    metrics.componentsUpdated += prior.componentsUpdated;
    metrics.componentsDeleted += prior.componentsDeleted;
    metrics.componentsUnchanged += prior.componentsUnchanged;
    metrics.componentsChangeTotal += prior.componentsChangeTotal;
    metrics.componentsChangeDetail ||= prior.componentsChangeTotal > 0;
    metrics.testsRun += prior.testsRun;
    metrics.testsTotal += prior.testsTotal;
  }
  await finishSmartReport(report, metrics, check, testlevel, branchConfig, commandThis, options, { label }, started);
  if (!check) {
    if (!report.success) throw new SfError(report.id + ' ' + report.status);
    await waitForDeploymentConditions(branchConfig.deploymentWaitFor, conn);
  }
  await executePrePostCommands('commandsPostDeploy', { success: true, checkOnly: check });
  await postDeploymentPullRequestComment(check, { defer });
  metrics.durationSeconds = Math.round((Date.now() - started) / 1000);
  return metrics;
}

async function finishSmartReport(report: any, metrics: DeploymentMetrics, check: boolean, testlevel: string,
  branchConfig: any, commandThis: any, options: any, deployment: any, started: number) {
  const summary = branchConfig?.skipCodeCoverage !== true;
  let formattedCoverage: string | undefined;
  if (report.done === true && testlevel !== 'NoTestRun' && (summary || process.env.COVERAGE_FORMATTER_JSON === 'true')) {
    try {
      const orgId = options.smartTarget?.org.getOrgId() || options.conn?.userInfo?.organizationId;
      const root = path.join(await getReportDirectory(), orgId?.slice(0, 15) || '', report.id);
      await fs.ensureDir(root);
      formattedCoverage = await formatSmartCoverage(report, options.targetUsername, root, summary, undefined, undefined, check);
    } catch {
      // Older CLIs may lack report formatters. The verified metadata response remains authoritative.
      uxLog('warning', commandThis, c.yellow(t('errorWhileGeneratingApexCoverageOutputFile', { message: report.id })));
    }
  }
  const response = { status: report.success ? 0 : 1, result: report };
  const output = { stdout: JSON.stringify(response), stderr: '' };
  // Cancellation and infrastructure failures can also have zero test and component errors.
  // Only a reported coverage warning may qualify for the project's non-blocking policy.
  const coverageFailure = report.status === 'Failed' && report.details?.runTestResult?.codeCoverageWarnings?.length > 0;
  const errorConfig = coverageFailure ? branchConfig : { ...branchConfig, testCoverageNotBlocking: false };
  const deployRes = report.success ? { ...response, ...output } :
    { ...await handleDeployError(output, check, errorConfig, commandThis, { ...options, isolatedJob: report.id }, deployment), result: report };
  return finishSmartResult(deployRes, metrics, check, metrics.quickDeploy, testlevel, branchConfig, commandThis, options, deployment, started, true, formattedCoverage);
}

async function finishSmartResult(deployRes: any, deploymentMetrics: DeploymentMetrics, check: boolean, quickDeploy: boolean,
  testlevel: string, branchConfig: any, commandThis: any, options: any, deployment: any, deployCommandStartTime: number,
  resumed = false, formattedCoverage?: string) {
  let message = '';
  // Accumulate deploy result metrics for this split deployment (before deployRes.stdout gets overwritten below)
  try {
    const deployResultJson = deployRes.result ?? JSON.parse(deployRes.stdout || '{}')?.result;
    if (deployResultJson) {
      deploymentMetrics.componentsDeployed += Number(deployResultJson.numberComponentsDeployed || 0);
      accumulateComponentChanges(deploymentMetrics, deployResultJson);
      recordDeployIdAndStatus(deploymentMetrics, deployResultJson);
      recordDeployedMetadataInPrData(deploymentMetrics, check, quickDeploy);
      recordDeployResult(deployResultJson, { quickDeploy });
      deploymentMetrics.componentsTotal += Number(deployResultJson.numberComponentsTotal || 0);
      deploymentMetrics.componentsFailed += Number(deployResultJson.numberComponentErrors || 0);
      deploymentMetrics.testsRun += Number(deployResultJson.numberTestsCompleted || 0);
      deploymentMetrics.testsFailed += Number(deployResultJson.numberTestErrors || 0);
      deploymentMetrics.testsTotal += Number(deployResultJson.numberTestsTotal || 0);
    }
  } catch {
    // Deploy result JSON not parseable for this split deployment: metrics for it are skipped
  }
  deploymentMetrics.success = deploymentMetrics.success && deployRes.status === 0;

  if (typeof deployRes === 'object') {
    deployRes.stdout = JSON.stringify(deployRes);
  }
  if (!resumed) await generateApexCoverageOutputFile();

  // Keep the complete deployment result available as a CI artifact, as it is not displayed in the console anymore
  const deployResultJsonForReport = deployRes.result
    ? { status: deployRes.status, result: deployRes.result }
    : findJsonInString(`${deployRes.stdout || ''}${deployRes.stderr || ''}`);
  const deployResultReportFile = await writeDeployResultReportFile(deployResultJsonForReport,
    resumed ? deployment.label + '-' + deployRes.result.id : deployment.label);

  // Set deployment id
  await getDeploymentId(deployRes.stdout + deployRes.stderr || '');
  // Stored so the Pull Request comment only promises Quick Deploy for validations that ran tests
  if (check) {
    setPullRequestData({ checkTestLevel: testlevel });
  }

  // The plugins get the result of this deployment as soon as Salesforce answered, before the
  // code coverage check that can throw an error
  await emitSalesforceRunEvent(commandThis, {
    event: getDeployRunEventName(check),
    checkOnly: check,
    status: deployRes.status === 0 ? 'success' : 'failed',
    deploymentLabel: deployment.label,
    // The plugin looks only in the shared directory, which can belong to another job.
    coverageExpected: !resumed && testlevel !== 'NoTestRun',
    targetUsername: options.targetUsername,
  });

  // Check org coverage if found in logs
  const orgCoveragePercent = resumed ? formattedCoverage ?? smartCoverage(deployRes.result.details?.runTestResult?.codeCoverage) :
    await extractOrgCoverageFromLog(deployRes.stdout + deployRes.stderr || '');

  // Display a readable summary of the deployment, before the code coverage check that can throw an error
  logDeployResultSummary(commandThis, deployResultJsonForReport, {
    check: check,
    label: deployment.label,
    delta: options.delta === true,
    quickDeploy: quickDeploy,
    orgCoveragePercent: orgCoveragePercent,
    durationMs: Date.now() - deployCommandStartTime,
    reportFile: deployResultReportFile,
  });

  if (orgCoveragePercent) {
    deploymentMetrics.codeCoveragePercent = Number(orgCoveragePercent);
    try {
      await checkDeploymentOrgCoverage(Number(orgCoveragePercent), { check: check, testlevel: testlevel, testClasses: options.testClasses });
    } catch (errCoverage) {
      await postDeploymentPullRequestComment(check);
      killBoringExitHandlers();
      throw errCoverage;
    }
  } else {
    // Handle notif message when there is no apex
    const prDataCodeCoverage: Partial<PullRequestData> = {
      ...buildDeploymentSuccessPrData(getPullRequestData(), { check: check, quickDeploy: quickDeploy }),
      testsNotRunReason: testlevel === 'NoTestRun' ? 'smart-tests' : branchConfig?.skipCodeCoverage === true ? 'coverage-skipped' : 'no-apex',
      codeCoverageMarkdownBody:
        testlevel === 'NoTestRun'
          ? '⚠️ Apex Tests has not been run thanks to useSmartDeploymentTests' :
          branchConfig?.skipCodeCoverage === true
            ? '✅⚠️ Code coverage has been skipped for this level'
            : '✅ No code coverage: It seems there is not Apex in this project',
    };
    setPullRequestData(prDataCodeCoverage);
  }

  let extraInfo = options?.delta === true ? 'DELTA Deployment' : 'FULL Deployment';
  if (quickDeploy === true) {
    extraInfo += ' (using Quick Deploy)';
  }

  // Display deployment status
  if (deployRes.status === 0) {
    message =
      `[sfdx-hardis] Successfully ${check ? 'checked deployment of' : 'deployed'} ${c.bold(
        deployment.label
      )} to target Salesforce org - ` + extraInfo;
    uxLog("success", commandThis, c.green(message));
    if (deployRes?.testCoverageNotBlockingActivated === true) {
      uxLog(
        "warning",
        commandThis,
        c.yellow(
          'There is a code coverage issue, but the check is passing by design because you configured testCoverageNotBlocking: true in your branch .sfdx-hardis.yml'
        )
      );
    }
  } else {
    message = `[sfdx-hardis] Unable to deploy ${c.bold(deployment.label)} to target Salesforce org - ` + extraInfo;
    uxLog("error", commandThis, c.red(c.bold(deployRes.errorMessage)));
    await displayDeploymentLink(deployRes.errorMessage, options);
  }
  return message;
}

async function handleDeployError(
  e: any,
  check: boolean,
  branchConfig: any,
  commandThis: any,
  options: any,
  deployment: any
) {
  const output: string = (e as any).stdout + (e as any).stderr;
  // The deploy output can weigh several MB: it is parsed once
  const jsonResult = findJsonInString(output);
  // A blocking CLI timeout can carry the exact accepted ID. It is still running,
  // so neither failure actions nor a failure comment are appropriate.
  const stillRunningDeployId = getClientTimeoutDeployId(jsonResult);
  if (stillRunningDeployId) {
    if (check && (isCI || isJenkins())) {
      const org = options.smartTarget?.org ?? directSmartCheckTarget(options.conn, options.targetUsername);
      if (org && org.getUsername() === options.targetUsername) {
        await trackSimulation({ file: RUNNING_DEPLOYMENT_SIMULATION_FILE, connection: () => org.getConnection() },
          stillRunningDeployId, options.targetUsername, false, org.getOrgId());
      }
    }
    throw SfError.create({
      name: 'DeploymentStillRunning',
      message: t('deploymentStillRunningAfterWait', { deployId: stillRunningDeployId }),
      data: { deployId: stillRunningDeployId },
    });
  }
  // Handle coverage error if ignored
  if (
    check === true &&
    branchConfig?.testCoverageNotBlocking === true
  ) {
    if (isDeployCheckCoverageOnlyFailure(jsonResult, commandThis)) {
      uxLog(
        "warning",
        commandThis,
        c.yellow(c.bold('Deployment status: Deploy check success & Ignored test coverage error'))
      );
      return { status: 0, stdout: (e as any).stdout, stderr: (e as any).stderr, testCoverageNotBlockingActivated: true };
    }
  }
  // The plugins get the result of this deployment as soon as Salesforce answered
  await emitSalesforceRunEvent(commandThis, {
    event: getDeployRunEventName(check),
    checkOnly: check,
    status: 'failed',
    deploymentLabel: deployment.label,
    coverageExpected: options.isolatedJob ? false : undefined,
    targetUsername: options.targetUsername,
  });
  // Keep the complete deployment result available as a CI artifact, as it is not displayed in the console anymore
  const deployResultReportFile = await writeDeployResultReportFile(jsonResult,
    options.isolatedJob ? deployment.label + '-' + options.isolatedJob : deployment.label);
  // Handle Effective error
  const { errLog, errorsAndTips: deployErrorsAndTips, failedTests: deployFailedTests } = await analyzeDeployErrorLogs(output, true, { check: check, label: deployment.label, deployResultReportFile: deployResultReportFile });
  uxLog("error", commandThis, c.red(c.bold(t('sadlyThereHasBeenDeploymentError'))));
  if (process.env?.SFDX_HARDIS_DEPLOY_ERR_COLORS === 'false') {
    uxLog("other", this, '\n' + errLog);
  } else {
    uxLog("error", this, c.red('\n' + errLog));
  }
  await displayDeploymentLink(output, options);
  // Try auto-fix with coding agent if enabled
  const autoFixResult = await autoFixDeployErrors(
    deployErrorsAndTips || [],
    deployFailedTests || [],
    { targetUsername: options.targetUsername, check },
  );
  if (autoFixResult?.pullRequestUrl) {
    setPullRequestData({ autoFixPullRequestUrl: autoFixResult.pullRequestUrl });
  }
  elapseEnd(`deploy ${deployment.label}`);
  await executePrePostCommands('commandsPostDeploy', { success: false, checkOnly: check });
  // A real deployment that failed was rolled back: only its failures say something about the org
  recordDeployResult(jsonResult?.result, { failuresOnly: check !== true });
  await postDeploymentPullRequestComment(check);
  killBoringExitHandlers();

  // Only the expected failure after all hooks completed is safe to release.
  throw definitiveCompletionFailure(new SfError('Deployment failure. Check messages above'));
}

/**
 * Returns true when a deploy-check (validate) failed only because of Apex code coverage.
 * This is used for branchConfig.testCoverageNotBlocking=true, to avoid masking real failures.
 */
export function isDeployCheckCoverageOnlyFailure(jsonResult: any, commandThis: any): boolean {
  if (!jsonResult?.result) {
    uxLog(
      "log",
      commandThis,
      c.grey('[testCoverageNotBlocking] No JSON result found in deploy output: cannot classify as coverage-only failure')
    );
    return false;
  }

  // When present, require the command to be a validation (deploy check)
  if (jsonResult.result.checkOnly === false) {
    uxLog(
      "log",
      commandThis,
      c.grey('[testCoverageNotBlocking] JSON result.checkOnly is false: not a deploy-check validation')
    );
    return false;
  }

  const details = jsonResult.result.details;
  if (!details) {
    uxLog(
      "log",
      commandThis,
      c.grey('[testCoverageNotBlocking] JSON result.details is missing: cannot validate failure reason')
    );
    return false;
  }

  // Do not ignore if we have real metadata/component failures
  if (details.componentFailures.length > 0) {
    uxLog(
      "log",
      commandThis,
      c.grey(
        `[testCoverageNotBlocking] Found component failures (${details.componentFailures.length}): not a coverage-only failure`
      )
    );
    return false;
  }

  if (jsonResult.result.numberComponentErrors > 0) {
    uxLog(
      "log",
      commandThis,
      c.grey(
        `[testCoverageNotBlocking] numberComponentErrors=${jsonResult.result.numberComponentErrors}: not a coverage-only failure`
      )
    );
    return false;
  }

  if (jsonResult.result.numberTestErrors > 0) {
    uxLog(
      "log",
      commandThis,
      c.grey(
        `[testCoverageNotBlocking] numberTestErrors=${jsonResult.result.numberTestErrors}: test errors detected, not a coverage-only failure`
      )
    );
    return false;
  }

  if (jsonResult.result.numberTestsTotal !== jsonResult.result.numberTestsCompleted) {
    uxLog(
      "log",
      commandThis,
      c.grey(
        `[testCoverageNotBlocking] numberTestsTotal (${jsonResult.result.numberTestsTotal}) != numberTestsCompleted (${jsonResult.result.numberTestsCompleted}): not a coverage-only failure`
      )
    );
    return false;
  }

  return true;
}

export function shortenLogLines(rawLog: string) {
  let rawLogCleaned = rawLog
    .replace(/(SOURCE PROGRESS \|.*\n)/gm, '')
    .replace(/(MDAPI PROGRESS \|.*\n)/gm, '')
    .replace(/(DEPLOY PROGRESS \|.*\n)/gm, '')
    .replace(/(Status: In Progress \|.*\n)/gm, '');
  // Truncate JSON if huge log
  if (rawLogCleaned.split("\n").length > 1000 && !(process.env?.NO_TRUNCATE_LOGS === "true")) {
    const msg = "Result truncated by sfdx-hardis. Define NO_TRUNCATE_LOGS=true to have full JSON logs";
    const jsonLog = findJsonInString(rawLogCleaned);
    if (jsonLog) {
      if (jsonLog?.result?.details?.componentSuccesses) {
        jsonLog.result.details.componentSuccesses = jsonLog.result.details.componentSuccesses.filter(item => item.changed === true);
        jsonLog.truncatedBySfdxHardis = msg;
      }
      if (jsonLog?.result?.details?.runTestResult) {
        delete jsonLog.result.details.runTestResult;
        jsonLog.truncatedBySfdxHardis = msg;
      }
      if (jsonLog?.result?.files) {
        jsonLog.result.files = jsonLog.result.files.filter(item => item.state === 'Changed');
        jsonLog.truncatedBySfdxHardis = msg;
      }
      rawLogCleaned = replaceJsonInString(rawLogCleaned, jsonLog);
    }
  }
  return rawLogCleaned;
}

async function getDeploymentId(rawLog: string) {
  // JSON Mode
  const jsonLog = findJsonInString(rawLog);
  if (jsonLog) {
    const deploymentId = jsonLog?.result?.id || null;
    if (deploymentId) {
      globalThis.pullRequestDeploymentId = deploymentId;
      return deploymentId;
    }
  }
  // Text mode
  const regex = /Deploy ID: (.*)/gm;
  if (rawLog && rawLog.match(regex)) {
    const deploymentId = (regex.exec(rawLog) || [])[1];
    globalThis.pullRequestDeploymentId = deploymentId;
    return deploymentId;
  }
  uxLog("warning", this, c.yellow(t('unableToFindDeploymentidInLogs', { rawLog: c.grey(rawLog) })));
  return null;
}

// Display deployment link in target org
async function displayDeploymentLink(rawLog: string, options: any) {
  if (process?.env?.SFDX_HARDIS_DISPLAY_DEPLOYMENT_LINK === 'true') {
    let deploymentUrl = 'lightning/setup/DeployStatus/home';
    const deploymentId = await getDeploymentId(rawLog);
    if (deploymentId) {
      const detailedDeploymentUrl =
        '/changemgmt/monitorDeploymentsDetails.apexp?' +
        encodeURIComponent(`retURL=/changemgmt/monitorDeployment.apexp&asyncId=${deploymentId}`);
      deploymentUrl = 'lightning/setup/DeployStatus/page?address=' + encodeURIComponent(detailedDeploymentUrl);
    }
    const openRes = await execSfdxJson(
      `sf org open -p ${deploymentUrl} --url-only` +
      (options.targetUsername ? ` --target-org ${options.targetUsername}` : ''),
      this,
      {
        fail: true,
        output: false,
      }
    );
    uxLog(
      "warning",
      this,
      c.yellowBright(`Open deployment status page in org with url: ${c.bold(c.greenBright(openRes?.result?.url))}`)
    );
  }
}

// In some case we can not deploy the whole package.xml, so let's split it before 😊
async function buildDeploymentPackageXmls(
  packageXmlFile: string,
  check: boolean,
  debugMode: boolean,
  options: any = {}
): Promise<any[]> {
  // Check for empty package.xml
  if (await isPackageXmlEmpty(packageXmlFile)) {
    uxLog("other", this, t('emptyPackageXmlNothingToDeploy'));
    return [];
  }
  const config = await getConfig('user');
  const skipSplitPackages = (process.env.SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES || 'true') !== 'false';
  // The split packages of the deployment plan are filtered by package-no-overwrite.xml too
  const packageXmlFilesToProtect = [packageXmlFile];
  if (config.deploymentPlan && !check && skipSplitPackages === false) {
    for (const deploymentItem of config.deploymentPlan.packages || []) {
      if (deploymentItem.packageXmlFile) {
        packageXmlFilesToProtect.push(path.resolve(deploymentItem.packageXmlFile));
      }
    }
  }
  const noOverwriteSourceFile = await resolvePackageNoOverwriteFile();
  const deployOncePackageXml = await buildDeployOncePackageXml(debugMode, { ...options, packageXmlFiles: packageXmlFilesToProtect, packageNoOverwrite: noOverwriteSourceFile });
  const deployOnChangePackageXml = await buildDeployOnChangePackageXml(debugMode, options);
  // Copy main package.xml so it can be dynamically updated before deployment
  const tmpDir = await createTempDir();
  const mainPackageXmlCopyFileName = path.join(tmpDir, 'calculated-package.xml');
  await fs.copy(packageXmlFile, mainPackageXmlCopyFileName);
  const mainPackageXmlItem = {
    label: 'calculated-package-xml',
    packageXmlFile: mainPackageXmlCopyFileName,
    order: 0,
  };
  // Build list of package.xml according to plan
  if (config.deploymentPlan && !check) {
    const deploymentItems = [mainPackageXmlItem];

    // Work on deploymentPlan packages before deploying them
    if (skipSplitPackages === true) {
      uxLog(
        "warning",
        this,
        c.yellow(
          'Do not split package.xml, as SFDX_HARDIS_DEPLOY_IGNORE_SPLIT_PACKAGES=false has not been found in ENV vars'
        )
      );
    } else {
      for (const deploymentItem of config.deploymentPlan.packages) {
        if (deploymentItem.packageXmlFile) {
          // Copy deployment in temp packageXml file so it can be updated using package-no-overwrite and packageDeployOnChange
          deploymentItem.packageXmlFile = path.resolve(deploymentItem.packageXmlFile);
          const splitPackageXmlCopyFileName = path.join(tmpDir, path.basename(deploymentItem.packageXmlFile));
          await fs.copy(deploymentItem.packageXmlFile, splitPackageXmlCopyFileName);
          deploymentItem.packageXmlFile = splitPackageXmlCopyFileName;
          // Remove split of packageXml content from main package.xml
          await removePackageXmlContent(mainPackageXmlCopyFileName, deploymentItem.packageXmlFile, false, {
            debugMode: debugMode,
            keepEmptyTypes: true,
          });
          await applyPackageXmlFiltering(
            deploymentItem.packageXmlFile,
            deployOncePackageXml,
            deployOnChangePackageXml,
            debugMode,
            noOverwriteSourceFile
          );
        }
        deploymentItems.push(deploymentItem);
      }
    }
    await applyPackageXmlFiltering(
      mainPackageXmlCopyFileName,
      deployOncePackageXml,
      deployOnChangePackageXml,
      debugMode,
      noOverwriteSourceFile
    );

    // Sort in requested order
    const deploymentItemsSorted = sortArray(deploymentItems, {
      by: ['order', 'label'],
      order: ['asc', 'asc'],
    });
    return deploymentItemsSorted;
  }
  // Return initial package.xml file minus deployOnce and deployOnChange items
  else {
    await applyPackageXmlFiltering(
      mainPackageXmlCopyFileName,
      deployOncePackageXml,
      deployOnChangePackageXml,
      debugMode,
      noOverwriteSourceFile
    );
    return [
      {
        label: 'calculated-package-xml',
        packageXmlFile: mainPackageXmlCopyFileName,
      },
    ];
  }
}

// Warn when a deployment package holds the same Report or Dashboard API name in several folders.
// Their API name is unique in the whole org, so the deployment moves a single component from folder to
// folder instead of creating one component per folder, and the component moves again at each deployment.
async function warnOnDuplicateFolderMetadataApiNames(packageXmlFile: string, commandThis: any) {
  const duplicates = await listDuplicateFolderMetadataApiNames(packageXmlFile);
  if (duplicates.length === 0) {
    return;
  }
  uxLog("warning", commandThis, c.yellow(t('duplicateFolderMetadataApiNames', { count: c.bold(duplicates.length) })));
  await uxLogTableWithReport(
    commandThis,
    duplicates.map((duplicate) => ({
      Type: duplicate.type,
      'API name': duplicate.apiName,
      Folders: duplicate.members.join(', '),
    })),
    ['Type', 'API name', 'Folders'],
    { fileNamePrefix: 'duplicate-folder-metadata-api-names', fileTitle: 'Duplicate folder metadata API names' }
  );
  uxLog("warning", commandThis, c.yellow(t('duplicateFolderMetadataApiNamesHint')));
}

// Apply packageXml filtering using deployOncePackageXml and deployOnChangePackageXml
async function applyPackageXmlFiltering(packageXml, deployOncePackageXml, deployOnChangePackageXml, debugMode, noOverwriteSourceFile: string | null = null) {
  // Items package-no-overwrite.xml protects, listed before the filtering so the report can tell which ones it removed
  const noOverwriteMatchingItems = noOverwriteSourceFile ? await listPackageXmlItemsMatchingNoOverwrite(packageXml, noOverwriteSourceFile) : [];
  // Main packageXml: Remove package-no-overwrite.xml items that are already present in target org
  if (deployOncePackageXml) {
    await removePackageXmlContent(packageXml, deployOncePackageXml, false, {
      debugMode: debugMode,
      keepEmptyTypes: true,
      context: 'no-overwrite-remove',
    });
  }
  // Recorded before the packageDeployOnChange.xml filtering, so what it removes is never reported as protected
  if (noOverwriteSourceFile && noOverwriteMatchingItems.length > 0) {
    const remainingContent = await parsePackageXmlFile(packageXml);
    const notOverwrittenItems = noOverwriteMatchingItems.filter((item) => !(remainingContent[item.type] || []).includes(item.member));
    await recordNoOverwriteFiltering(noOverwriteSourceFile, notOverwrittenItems);
  }
  //Main packageXml: Remove packageDeployOnChange.xml items that are not different in target org
  if (deployOnChangePackageXml) {
    await removePackageXmlContent(packageXml, deployOnChangePackageXml, false, {
      debugMode: debugMode,
      keepEmptyTypes: true,
    });
  }
  // Display the REALLY final package: the delta package shown earlier is displayed before this
  // filtering, so protected items can still have been removed from it since.
  if (deployOncePackageXml || deployOnChangePackageXml) {
    const finalNbItems = await countPackageXmlItems(packageXml);
    if (finalNbItems <= 100) {
      const finalContent = await fs.readFile(packageXml, 'utf8');
      uxLog("action", this, c.cyan(t('finalPackageXmlToDeploy', { count: finalNbItems, content: c.green(finalContent) })));
    } else {
      // A full deployment package can hold thousands of items: do not flood the log
      uxLog("log", this, c.grey(t('finalPackageXmlToDeployLarge', { count: finalNbItems, file: packageXml })));
    }
  }
}

// package-no-overwrite.xml items are deployed only if they are not in the target org
async function buildDeployOncePackageXml(debugMode = false, options: any = {}) {
  if (process.env.SKIP_PACKAGE_DEPLOY_ONCE === 'true') {
    uxLog(
      "warning",
      this,
      c.yellow("Skipped package-no-overwrite.xml management because of env variable SKIP_PACKAGE_DEPLOY_ONCE='true'")
    );
    return null;
  }
  const packageNoOverwrite: string | null = options.packageNoOverwrite || null;
  if (packageNoOverwrite) {
    uxLog("action", this, c.cyan(t('handlingPackageNoOverwriteXmlMetadataThat')));
    // If package-no-overwrite.xml is not empty, build target org package.xml and remove its content from packageOnce.xml
    if (!(await isPackageXmlEmpty(packageNoOverwrite))) {
      // Listing the target org takes minutes on a large org: skip it when no item of the
      // deployment packages matches package-no-overwrite.xml, as nothing could be removed from them anyway
      if (options.packageXmlFiles?.length > 0) {
        let nbMatchingItems = 0;
        for (const packageXmlFile of options.packageXmlFiles) {
          nbMatchingItems += (await listPackageXmlItemsMatchingNoOverwrite(packageXmlFile, packageNoOverwrite)).length;
        }
        if (nbMatchingItems === 0) {
          uxLog("log", this, c.grey('[NoOverwrite] ' + t('noOverwriteNoProtectedItemInPackage')));
          return null;
        }
        uxLog("log", this, c.grey('[NoOverwrite] ' + t('noOverwriteItemsMatchingInPackage', { count: nbMatchingItems })));
      }
      const tmpDir = await createTempDir();
      // Build target org package.xml
      uxLog("action", this, c.cyan('[NoOverwrite] ' + t('listingTargetOrgContentForNoOverwrite')));
      const targetOrgPackageXml = path.join(tmpDir, 'packageTargetOrg.xml');
      await buildOrgManifest(options.targetUsername, targetOrgPackageXml, options.conn);

      let calculatedPackageNoOverwrite = path.join(tmpDir, 'package-no-overwrite.xml');
      await fs.copy(packageNoOverwrite, calculatedPackageNoOverwrite);
      // Keep in deployOnce.xml only what is necessary to deploy
      await removePackageXmlContent(calculatedPackageNoOverwrite, targetOrgPackageXml, true, {
        debugMode: debugMode,
        keepEmptyTypes: false,
        context: 'no-overwrite-keep',
      });
      await fs.copy(calculatedPackageNoOverwrite, path.join(tmpDir, 'calculated-package-no-overwrite.xml'));
      calculatedPackageNoOverwrite = path.join(tmpDir, 'calculated-package-no-overwrite.xml');
      uxLog("log", this, c.grey('[NoOverwrite] ' + t('calculatedNoOverwriteFileInfo', { file: calculatedPackageNoOverwrite })));
      // Check if there is still something in calculated-package-no-overwrite.xml
      if (!(await isPackageXmlEmpty(calculatedPackageNoOverwrite))) {
        return calculatedPackageNoOverwrite;
      }
    }
  }
  return null;
}

// packageDeployOnChange.xml items are deployed only if they have changed in target org
export async function buildDeployOnChangePackageXml(debugMode: boolean, options: any = {}) {
  if (process.env.SKIP_PACKAGE_DEPLOY_ON_CHANGE === 'true') {
    uxLog(
      "warning",
      this,
      c.yellow(
        "Skipped packageDeployOnChange.xml management because of env variable SKIP_PACKAGE_DEPLOY_ON_CHANGE='true'"
      )
    );
    return null;
  }
  // Check if packageDeployOnChange.xml is defined
  const packageDeployOnChangePath = './manifest/packageDeployOnChange.xml';
  if (!fs.existsSync(packageDeployOnChangePath)) {
    return null;
  }

  // Retrieve sfdx sources in local git repo
  await execCommand(
    `sf project retrieve start --manifest "${packageDeployOnChangePath}"` +
    (options.targetUsername ? ` --target-org ${options.targetUsername}` : ''),
    this,
    {
      fail: true,
      output: true,
      debug: debugMode,
    }
  );

  // Do not call delta if no updated file has been retrieved
  const hasGitLocalUpdates = await gitHasLocalUpdates();
  if (hasGitLocalUpdates === false) {
    uxLog("log", this, c.grey(t('noDiffRetrievedFromPackagedeployonchangeXml')));
    return null;
  }

  // "Temporarily" commit updates so sfdx-git-delta can build diff package.xml
  await git().addConfig('user.email', 'bot@hardis.com', false, 'global');
  await git().addConfig('user.name', 'Hardis', false, 'global');
  await git().add('--all');
  await git().commit('chore(sfdx-hardis): temp commit for delta computation', ['--no-verify']);

  // Generate package.xml git delta
  const tmpDir = await createTempDir();
  const gitDeltaCommandRes = await callSfdxGitDelta('HEAD~1', 'HEAD', tmpDir, { debug: debugMode });

  // Now that the diff is computed, we can dump the temporary commit
  await git().reset(ResetMode.HARD, ['HEAD~1']);

  // Check git delta is ok
  const diffPackageXml = path.join(tmpDir, 'package', 'package.xml');
  if (gitDeltaCommandRes?.status !== 0 || !fs.existsSync(diffPackageXml)) {
    throw new SfError('Error while running sfdx-git-delta:\n' + JSON.stringify(gitDeltaCommandRes));
  }

  // Remove from original packageDeployOnChange the items that has not been updated
  const packageXmlDeployOnChangeToUse = path.join(tmpDir, 'packageDeployOnChange.xml');
  await fs.copy(packageDeployOnChangePath, packageXmlDeployOnChangeToUse);
  await removePackageXmlContent(packageXmlDeployOnChangeToUse, diffPackageXml, false, {
    debugMode: debugMode,
    keepEmptyTypes: false,
  });
  uxLog(
    "log",
    this,
    c.grey(
      `packageDeployOnChange.xml filtered to keep only metadatas that have changed: ${packageXmlDeployOnChangeToUse}`
    )
  );
  // Return result
  return packageXmlDeployOnChangeToUse;
}

// Remove content of a package.xml file from another package.xml file
export async function removePackageXmlContent(
  packageXmlFile: string,
  packageXmlFileToRemove: string,
  removedOnly = false,
  options: { debugMode: boolean; keepEmptyTypes: boolean; context?: string } = { debugMode: false, keepEmptyTypes: false }
) {
  // The context selects domain wording ("kept in the delta", "protected from overwrite"...)
  // instead of the generic filtering vocabulary, which users cannot relate to their deployment
  const contextMarker =
    options.context === 'delta' || options.context === 'delta-destructive' ? '[DeltaDeployment] ' :
      (options.context || '').startsWith('no-overwrite') ? '[NoOverwrite] ' : '';
  if (removedOnly === false) {
    const introKey = options.context === 'no-overwrite-remove' ? 'noOverwriteRemoveIntro' : 'removingFilterItemsFromPackage';
    uxLog(
      "action",
      this,
      c.cyan(contextMarker + t(introKey, {
        filterFile: c.green(path.basename(packageXmlFileToRemove)),
        packageFile: c.green(path.basename(packageXmlFile))
      }))
    );
  } else {
    const introKey =
      options.context === 'delta' ? 'deltaFilterIntro' :
        options.context === 'delta-destructive' ? 'deltaDestructiveFilterIntro' :
          options.context === 'no-overwrite-keep' ? 'noOverwriteKeepIntro' :
            'keepingMatchingItemsFromFilter';
    uxLog(
      "action",
      this,
      c.cyan(contextMarker + t(introKey, {
        packageFile: c.green(path.basename(packageXmlFile)),
        filterFile: c.green(path.basename(packageXmlFileToRemove))
      }))
    );
  }
  await removePackageXmlFilesContent(packageXmlFile, packageXmlFileToRemove, {
    outputXmlFile: packageXmlFile,
    logFlag: options.debugMode,
    removedOnly: removedOnly,
    keepEmptyTypes: options.keepEmptyTypes || false,
    context: options.context || '',
  });
}

// Deploy destructive changes
export async function deployDestructiveChanges(
  packageDeletedXmlFile: string,
  options: any = { debug: false, check: false },
  commandThis: any
) {
  // Create empty deployment file because of SF CLI limitation
  // cf https://gist.github.com/benahm/b590ecf575ff3c42265425233a2d727e
  uxLog("action", commandThis, c.cyan(t('deployingDestructiveChangesFromFile', { path: path.resolve(packageDeletedXmlFile) })));
  const tmpDir = await createTempDir();
  const emptyPackageXmlFile = path.join(tmpDir, 'package.xml');
  await fs.writeFile(
    emptyPackageXmlFile,
    `<?xml version="1.0" encoding="UTF-8"?>
    <Package xmlns="http://soap.sforce.com/2006/04/metadata">
        <version>${getApiVersion()}</version>
    </Package>`,
    'utf8'
  );
  await fs.copy(packageDeletedXmlFile, path.join(tmpDir, 'destructiveChanges.xml'));
  const deployDelete =
    `sf project deploy ${options.check ? 'validate' : 'start'} --metadata-dir "${tmpDir}"` +
    ` --wait ${getEnvVar("SFDX_DEPLOY_WAIT_MINUTES") || '120'}` +
    ` --test-level ${options.testLevel || 'NoTestRun'}` +
    ' --ignore-warnings' + // So it does not fail in case metadata is already deleted
    (options.targetUsername ? ` --target-org ${options.targetUsername}` : '') +
    (options.debug ? ' --verbose' : '') +
    ' --json';
  // Deploy destructive changes
  let deployDeleteRes: any = {};
  try {
    deployDeleteRes = await execCommand(deployDelete, commandThis, {
      output: true,
      debug: options.debug,
      fail: true,
    });
  } catch (e) {
    const { errLog } = await analyzeDeployErrorLogs((e as any).stdout + (e as any).stderr, true, { label: 'destructive-changes' });
    uxLog("error", this, c.red(t('sadlyThereHasBeenDestructionError')));
    uxLog("error", this, c.red('\n' + errLog));
    uxLog(
      "warning",
      this,
      c.yellow(
        c.bold(
          'That could be a false positive, as in real deployment, the package.xml deployment will be committed before the use of destructiveChanges.xml'
        )
      )
    );
    killBoringExitHandlers();
    throw new SfError('Error while deploying destructive changes');
  }
  await fs.remove(tmpDir);
  let deleteMsg = '';
  if (deployDeleteRes.status === 0) {
    deleteMsg = `[sfdx-hardis] Successfully ${options.check ? 'checked deployment of' : 'deployed'
      } destructive changes to Salesforce org`;
    uxLog("success", commandThis, c.green(deleteMsg));
  } else {
    deleteMsg = '[sfdx-hardis] Unable to deploy destructive changes to Salesforce org';
    uxLog("error", commandThis, c.red(deployDeleteRes.errorMessage));
  }
}

export async function deployMetadatas(
  options: any = {
    deployDir: '.',
    testlevel: 'RunLocalTests',
    check: false,
    debug: false,
    targetUsername: null,
    tryOnce: false,
    runTests: null,
  }
) {
  // Perform deployment
  let deployCommand =
    `sf project deploy ${options.check ? 'validate' : 'start'}` +
    ` --metadata-dir "${options.deployDir || '.'}"` +
    ` --wait ${getEnvVar("SFDX_DEPLOY_WAIT_MINUTES") || '120'}` +
    ` --test-level ${options.testlevel || 'RunLocalTests'}` +
    ` --api-version ${options.apiVersion || getApiVersion()}` +
    (options.targetUsername ? ` --target-org ${options.targetUsername}` : '') +
    (options.debug ? ' --verbose' : '') +
    ' --json';
  if (options.runTests && options.testlevel == 'RunSpecifiedTests') {
    deployCommand += ` --tests ${options.runTests.join(',')}`;
  }
  let deployRes;
  try {
    deployRes = await execCommand(deployCommand, this, {
      output: true,
      debug: options.debug,
      fail: true,
    });
  } catch (e) {
    // workaround if --soapdeploy is not available
    if (JSON.stringify(e).includes('--soapdeploy') && !options.tryOnce === true) {
      uxLog("warning", this, c.yellow("This may be a error with a workaround... let's try it 😊"));
      try {
        deployRes = await execCommand(deployCommand.replace(' --soapdeploy', ''), this, {
          output: true,
          debug: options.debug,
          fail: true,
        });
      } catch (e2) {
        if (JSON.stringify(e2).includes('NoTestRun')) {
          // Another workaround: try running tests
          uxLog("warning", this, c.yellow("This may be again an error with a workaround... let's make a last attempt 😊"));
          deployRes = await execCommand(
            deployCommand.replace(' --soapdeploy', '').replace('NoTestRun', 'RunLocalTests'),
            this,
            {
              output: true,
              debug: options.debug,
              fail: true,
            }
          );
        } else {
          killBoringExitHandlers();
          throw e2;
        }
      }
    } else {
      await checkDeploymentErrors(e, options);
    }
  }
  return deployRes;
}

// Keep the original bytes local to this submission, including any replacement rules.
async function replaceQuickActionsWithDummy(backups: Map<string, Buffer>) {
  uxLog("action", this, c.cyan(t('replacingQuickactionsContentWithDummyContentThat')));
  const files = await glob('force-app/**/quickActions/*__c.*.quickAction-meta.xml', { absolute: true, ignore: GLOB_IGNORE_PATTERNS });
  for (const quickActionFile of files) {
    backups.set(quickActionFile, await fs.readFile(quickActionFile));
    await fs.writeFile(quickActionFile, `<?xml version="1.0" encoding="UTF-8"?>
<QuickAction xmlns="http://soap.sforce.com/2006/04/metadata">
    <height>500</height>
    <label>Deployment in progress - ${Math.random()}</label>
    <lightningComponent>NoQuickAction</lightningComponent>
    <optionsCreateFeedItem>false</optionsCreateFeedItem>
    <type>LightningComponent</type>
    <width>100</width>
</QuickAction>`);
  }
}

async function restoreQuickActions(backups: Map<string, Buffer>) {
  for (const [file, bytes] of backups) {
    await fs.writeFile(file, bytes);
    backups.delete(file);
  }
}

// Build target org package.xml manifest
export async function buildOrgManifest(
  targetOrgUsernameAlias,
  packageXmlOutputFile: string | null = null,
  conn: any | null = null,
  options: { excludePackages?: boolean, logType?: 'action' | 'log' } = {},
) {
  // Manage file name
  if (packageXmlOutputFile === null) {
    const tmpDir = await createTempDir();
    uxLog(options.logType || 'action', this, c.cyan(t('generatingFullPackageXmlFromTargetOrg', { targetOrgUsernameAlias })));
    packageXmlOutputFile = path.join(tmpDir, 'packageTargetOrg.xml');
  }
  // Use forced file name, for development purposed only
  if (process.env.FULL_ORG_MANIFEST_PATH) {
    fs.copyFileSync(process.env.FULL_ORG_MANIFEST_PATH, packageXmlOutputFile);
    uxLog("warning", this, c.grey(t('usingForcedPackageXmlOutputPathFrom', { packageXmlOutputFile })));
    return process.env.FULL_ORG_MANIFEST_PATH;
  }
  const manifestName = path.basename(packageXmlOutputFile);
  const manifestDir = path.dirname(packageXmlOutputFile);
  // Get default org if not sent as argument (should not happen but better safe than sorry)
  if (targetOrgUsernameAlias == null || targetOrgUsernameAlias == '') {
    const currentOrg = await MetadataUtils.getCurrentOrg();
    if (currentOrg == null) {
      throw new SfError('You should call buildOrgManifest while having a default org set !');
    }
    targetOrgUsernameAlias = currentOrg.username;
  }
  const includePackagesFlag = options.excludePackages ? '' : ' --include-packages managed,unlocked';
  if (isSfdxProject()) {
    // Use sfdx manifest build in current project
    await execCommand(
      `sf project generate manifest` +
      ` --name ${manifestName}` +
      ` --output-dir "${path.resolve(manifestDir)}"` +
      includePackagesFlag +
      ` --from-org ${targetOrgUsernameAlias}`,
      this,
      {
        fail: true,
        debug: Boolean(process.env.DEBUG),
        output: true,
      }
    );
  } else {
    const tmpDirSfdxProject = await createTempDir();
    try {
      await createBlankSfdxProject(tmpDirSfdxProject);
      // Use sfdx manifest build in dummy project
      await execCommand(
        `sf project generate manifest` +
        ` --name ${manifestName}` +
        ` --output-dir "${path.resolve(manifestDir)}"` +
        includePackagesFlag +
        ` --from-org ${targetOrgUsernameAlias}`,
        this,
        {
          fail: true,
          cwd: path.join(tmpDirSfdxProject, 'sfdx-hardis-blank-project'),
          debug: Boolean(process.env.DEBUG),
          output: true,
        }
      );
    } finally {
      await removeTempDir(tmpDirSfdxProject);
    }
  }
  const packageXmlFull = packageXmlOutputFile;
  if (!fs.existsSync(packageXmlFull)) {
    throw new SfError(
      c.red(
        '[sfdx-hardis] Unable to generate package.xml. This is probably an auth issue or a Salesforce technical issue, please try again later'
      )
    );
  }
  // Add Elements that are not returned by SF CLI command
  if (conn) {
    uxLog("log", this, c.grey(t('lookingForPackageXmlElementsThatAre')));
    const mdTypes = [{ type: 'ListView' }, { type: 'CustomLabel' }];
    const mdList = await conn.metadata.list(mdTypes, getApiVersion());
    const parsedPackageXml = await parseXmlFile(packageXmlFull);
    for (const element of mdList) {
      const matchTypes = parsedPackageXml.Package.types.filter((type) => type.name[0] === element.type);
      if (matchTypes.length === 1) {
        // Add member in existing types
        const members = matchTypes[0].members || [];
        members.push(element.fullName);
        matchTypes[0].members = members;
        parsedPackageXml.Package.types = parsedPackageXml.Package.types.map((type) =>
          type.name[0] === matchTypes[0].name ? matchTypes[0] : type
        );
      } else {
        // Create new type
        const newType = {
          name: [element.type],
          members: [element.fullName],
        };
        parsedPackageXml.Package.types.push(newType);
      }
    }
    // Sort members only for the types that were potentially modified
    for (const mdType of mdTypes) { // mdTypes is [{ type: 'ListView' }, { type: 'CustomLabel' }]
      const typeName = mdType.type;
      const matchedType = parsedPackageXml.Package.types.find(t => t.name[0] === typeName);
      if (matchedType && matchedType.members && Array.isArray(matchedType.members)) {
        matchedType.members = sortCrossPlatform(matchedType.members);
      }
    }

    // Complete with missing WaveDataflow Ids build from WaveRecipe Ids
    const waveRecipeTypeList = parsedPackageXml.Package.types.filter((type) => type.name[0] === 'WaveRecipe');
    if (waveRecipeTypeList.length === 1) {
      const waveRecipeType = waveRecipeTypeList[0];
      const waveRecipeTypeMembers = waveRecipeType.members || [];
      const waveDataFlowTypeList = parsedPackageXml.Package.types.filter((type) => type.name[0] === 'WaveDataflow');
      let waveDataFlowType: any = { name: ['WaveDataflow'], members: [] };
      if (waveDataFlowTypeList.length === 1) {
        waveDataFlowType = waveDataFlowTypeList[0];
      }
      for (const recipeId of waveRecipeTypeMembers) {
        if (!waveDataFlowType.members.includes(recipeId)) {
          waveDataFlowType.members.push(recipeId);
          uxLog("log", this, c.grey(`- Added WaveDataflow ${recipeId} to match WaveRecipe ${recipeId}`));
        }
      }
      sortCrossPlatform(waveDataFlowType.members);
      // Update type
      if (waveDataFlowTypeList.length === 1) {
        parsedPackageXml.Package.types = parsedPackageXml.Package.types.map((type) =>
          type.name[0] === 'WaveDataflow' ? waveDataFlowType : type
        );
      }
      // Add type
      else {
        parsedPackageXml.Package.types.push(waveDataFlowType);
      }
    }

    // Delete stuff we don't want
    const filteredTypes = [
      'CustomLabels',
      'WorkflowFlowAutomation' // Added as a workaround for https://github.com/forcedotcom/cli/issues/3324
    ];
    const typesToRemove = parsedPackageXml.Package.types.filter(type => filteredTypes.includes(type.name[0]));

    if (typesToRemove.length > 0) {
      uxLog("log", this, c.grey(t('forceFilteringOutMetadataTypesFromOrg', { typesToRemove: typesToRemove.map(type => type.name[0]).join(', ') })));
      parsedPackageXml.Package.types = parsedPackageXml.Package.types.filter(
        (type) => !filteredTypes.includes(type.name[0])
      );
    }
    await writeXmlFile(packageXmlFull, parsedPackageXml);
  }

  const nbRetrievedItems = await countPackageXmlItems(packageXmlFull);
  uxLog("log", this, c.cyan(t('fullOrgPackageXmlContainsItems', { nbRetrievedItems: c.bold(nbRetrievedItems) })))
  return packageXmlFull;
}

/**
 * Creates an empty package.xml file in a temporary directory and returns its path
 * Useful for deployment scenarios requiring an empty package.xml (like destructive changes)
 * @returns {Promise<string>} Path to the created empty package.xml file
 */
export async function createEmptyPackageXml(): Promise<string> {
  // Create temporary directory for the empty package.xml
  const tmpDir = await createTempDir();
  const emptyPackageXmlPath = path.join(tmpDir, 'empty-package.xml');

  // Write empty package.xml with API version from constants
  await fs.writeFile(
    emptyPackageXmlPath,
    `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <version>${getApiVersion()}</version>
</Package>`,
    'utf8'
  );

  uxLog("log", this, c.grey(t('createdEmptyPackageXmlAt', { emptyPackageXmlPath })));
  return emptyPackageXmlPath;
}

export async function extractOrgCoverageFromLog(stdout) {
  let orgCoverage: number | null = null;

  // Get from output text
  const fromTest = /Org Wide Coverage *(.*)/.exec(stdout);
  if (fromTest && fromTest[1]) {
    orgCoverage = parseFloat(fromTest[1].replace('%', ''));
  }
  /* jscpd:ignore-start */
  try {
    if (orgCoverage && orgCoverage > 0.0) {
      return orgCoverage.toFixed(2);
    }
  } catch (e) {
    uxLog("warning", this, c.yellow(t('warningUnableToConvertIntoString', { orgCoverage })));
    uxLog("error", this, c.grey((e as Error).message));
  }
  /* jscpd:ignore-end */
  // Get from output file whose name has been found in text output
  const writtenToPath = /written to (.*coverage)/.exec(stdout);
  if (writtenToPath && writtenToPath[1]) {
    const jsonFile = path
      .resolve(process.cwd() + path.sep + writtenToPath[1].replace(/\\/g, '/') + path.sep + 'coverage-summary.json')
      .replace(/\\/g, '/');
    const result = getCoverageFromJsonFile(jsonFile);
    if (result) {
      return result;
    }
  }

  const reportDir = await getReportDirectory();
  const coverageFilesToTest = [
    path.join(reportDir, "coverage", "coverage-summary.json"),
    path.join(reportDir, "coverage", "coverage", "coverage-summary.json"),
    path.join(process.cwd(), "coverage", "coverage", "coverage-summary.json")
  ]

  // Get from output file (1)
  for (const coverageFile of coverageFilesToTest) {
    const resultFromDefaultFile = getCoverageFromJsonFile(coverageFile);
    if (resultFromDefaultFile) {
      return resultFromDefaultFile;
    }
  }

  // Get from JSON Mode (might be best to use output file)
  const jsonLog = findJsonInString(stdout);
  if (jsonLog && jsonLog?.result?.details?.runTestResult?.codeCoverage?.length > 0) {
    uxLog("warning", this, c.yellow("Code coverage has been calculated manually, if the number seems strange to you, you better use option \"--coverage-formatters json-summary\""));
    return smartCoverage(jsonLog.result.details.runTestResult.codeCoverage);
  }
  uxLog(
    "warning",
    this,
    c.italic(
      c.grey(
        'Unable to get org coverage from results. Maybe try to add --coverage-formatters json-summary to your call to sf project deploy start ?'
      )
    )
  );
  return null;
}

function getCoverageFromJsonFile(jsonFile) {
  if (fs.existsSync(jsonFile)) {
    const coverageInfo = JSON.parse(fs.readFileSync(jsonFile, 'utf-8'));
    const rawCoverage = coverageInfo?.total?.lines?.pct ?? null;
    // json-summary writes the string "Unknown" when there was nothing to measure, which is the
    // normal answer for a deployment that ran no Apex test. Calling toFixed on it threw, and the
    // catch below reported a plain situation as an error the reader had to make sense of.
    const orgCoverage = typeof rawCoverage === 'number' ? rawCoverage : Number(rawCoverage);
    if (rawCoverage === null || rawCoverage === '' || !Number.isFinite(orgCoverage)) {
      return null;
    }
    try {
      if (orgCoverage > 0.0) {
        return orgCoverage.toFixed(2);
      }
    } catch (e) {
      uxLog("warning", this, c.yellow(t('warningUnableToConvertIntoString', { orgCoverage: rawCoverage })));
      uxLog("error", this, c.grey((e as Error).message));
    }
  }
  return null;
}

// Check if min org coverage is reached
export async function checkDeploymentOrgCoverage(orgCoverage: number, options: any) {
  // RunSpecifiedTests will not return org wide coverage, using dynamic text
  const codeCoverageText =
    !options.testlevel || options.testlevel !== 'RunSpecifiedTests' ? 'code coverage (org wide)' : 'code coverage';

  const config = await getConfig('branch');

  // Parse and validate minimum coverage setting, defaults to 75%
  const minCoverageConf =
    process.env.APEX_TESTS_MIN_COVERAGE_ORG_WIDE ||
    process.env.APEX_TESTS_MIN_COVERAGE ||
    config.apexTestsMinCoverageOrgWide ||
    config.apexTestsMinCoverage ||
    '75.00';
  const minCoverage = parseFloat(minCoverageConf);
  if (isNaN(minCoverage)) {
    killBoringExitHandlers();
    throw definitiveCompletionFailure(new SfError(`[sfdx-hardis] Invalid minimum coverage configuration: ${minCoverageConf}`));
  }

  if (minCoverage < 75.0) {
    killBoringExitHandlers();
    throw definitiveCompletionFailure(new SfError(`[sfdx-hardis] Good try, hacker, but minimum ${codeCoverageText} can't be less than 75% 😊`));
  }

  if (orgCoverage < minCoverage) {
    if (config?.testCoverageNotBlocking === true) {
      await updatePullRequestResultCoverage('invalid_ignored', orgCoverage, minCoverage, options);
    } else {
      await updatePullRequestResultCoverage('invalid', orgCoverage, minCoverage, options);
      killBoringExitHandlers();
      throw definitiveCompletionFailure(new SfError(
        `[sfdx-hardis][apextest] Test run ${codeCoverageText} ${orgCoverage}% should be greater than ${minCoverage}%`
      ));
    }
  } else {
    await updatePullRequestResultCoverage('valid', orgCoverage, minCoverage, options);
    uxLog(
      "action",
      this,
      c.cyan(
        `[apextest] Test run ${codeCoverageText} ${c.bold(c.green(orgCoverage))}% is greater than ${c.bold(
          minCoverage
        )}%`
      )
    );
  }
}

async function checkDeploymentErrors(e, options, commandThis = null) {
  const { errLog } = await analyzeDeployErrorLogs((e as any).stdout + (e as any).stderr, true, Object.assign({ label: 'metadata-deployment' }, options));
  uxLog("error", commandThis, c.red(c.bold(t('sadlyThereHasBeenMetadataDeploymentError'))));
  uxLog("error", this, c.red('\n' + errLog));
  await displayDeploymentLink((e as any).stdout + (e as any).stderr, options);
  // Post pull requests comments if necessary
  await GitProvider.managePostPullRequestComment(options.check);
  killBoringExitHandlers();
  throw new SfError('Metadata deployment failure. Check messages above');
}

// This data will be caught later to build a pull request message
async function updatePullRequestResultCoverage(
  coverageStatus: string,
  orgCoverage: number,
  orgCoverageTarget: number,
  options: { check: boolean, testClasses?: string }
) {
  const existingPrData = getPullRequestData();
  const prDataCodeCoverage: Partial<PullRequestData> = {
    messageKey: existingPrData.messageKey ?? 'deployment',
    title: existingPrData.title ?? (options.check ? '✅ Deployment check success' : '✅ Deployment success'),
    codeCoverageMarkdownBody: 'Code coverage is valid',
    deployStatus: (coverageStatus === 'valid' || coverageStatus === 'invalid' || coverageStatus === 'unknown')
      ? coverageStatus
      : existingPrData.deployStatus ?? 'unknown',
  };
  // Code coverage failure
  if (coverageStatus === 'invalid') {
    prDataCodeCoverage.title =
      existingPrData.deployStatus === 'valid' ? '❌ Deployment failed: Code coverage error' : prDataCodeCoverage.title;
    prDataCodeCoverage.codeCoverageMarkdownBody = deployCodeCoverageToMarkdown(orgCoverage, orgCoverageTarget, options);
    prDataCodeCoverage.status = 'invalid';
  }
  // Code coverage failure but ignored thanks to config testCoverageNotBlocking
  else if (coverageStatus === 'invalid_ignored') {
    prDataCodeCoverage.title =
      existingPrData.deployStatus === 'valid'
        ? '✅⚠️ Deployment success with ignored Code coverage error'
        : prDataCodeCoverage.title;
    prDataCodeCoverage.codeCoverageMarkdownBody = deployCodeCoverageToMarkdown(orgCoverage, orgCoverageTarget, options);
  } else {
    prDataCodeCoverage.codeCoverageMarkdownBody = deployCodeCoverageToMarkdown(orgCoverage, orgCoverageTarget, options);
  }
  prDataCodeCoverage.coverage = { value: orgCoverage, target: orgCoverageTarget, status: coverageStatus };
  if (options.testClasses) {
    prDataCodeCoverage.testClasses = options.testClasses.split(' ').filter((testClass) => testClass !== '');
  }
  setPullRequestData(prDataCodeCoverage);
}

export async function generateApexCoverageOutputFile(): Promise<void> {
  try {
    const reportDir = await getReportDirectory();
    const coverageFileName = path.join(reportDir, "apex-coverage-results.json");
    let coverageObject: any = null;
    // Output from sf project deploy start or similar: get locally generated file
    if (fs.existsSync(path.join(reportDir, "coverage", "coverage.json"))) {
      coverageObject = JSON.parse(fs.readFileSync(path.join(reportDir, "coverage", "coverage.json"), 'utf8'));
    }
    // Output from apex run tests: get locally generated file
    else if (fs.existsSync(path.join(reportDir, "test-result-codecoverage.json"))) {
      coverageObject = JSON.parse(fs.readFileSync(path.join(reportDir, "test-result-codecoverage.json"), 'utf8'));
    }
    if (coverageObject !== null) {
      await fs.writeFile(coverageFileName, JSON.stringify(coverageObject, null, 2), 'utf8');
      uxLog("log", this, c.grey(t('writtenApexCoverageResultsInFile', { coverageFileName })));
      if (WebSocketClient.isAliveWithLwcUI()) {
        WebSocketClient.sendReportFileMessage(coverageFileName, t('coverageResultsJson'), "report")
      }
    }
  } catch (e: any) {
    uxLog("error", this, c.red(t('errorWhileGeneratingApexCoverageOutputFile', { message: e.message })));
  }
}

// ---------------------------------------------------------------------------
// Shared deployment record types & helpers
// ---------------------------------------------------------------------------

export interface DeployRecord {
  Type: 'Deployment' | 'Validation';
  Id: string;
  Status: string;
  DeployedBy: string;
  CreatedDate: string;
  StartDate: string;
  CompletedDate: string;
  PendingMinutes: number;
  DurationMinutes: number;
}

export function parseDatetime(dateStr: string | null | undefined): Date | null {
  if (!dateStr) return null;
  const parsed = Date.parse(dateStr);
  return Number.isNaN(parsed) ? null : new Date(parsed);
}

export function minutesBetween(start: Date | null, end: Date | null): number {
  if (!start || !end) return 0;
  return (end.getTime() - start.getTime()) / 60000;
}


// Augment globalThis types
declare global {
  // eslint-disable-next-line no-var
  var pendingDeploymentPackageXmlFiles: string[] | undefined;
}

/**
 * Post the Pull Request comment of the deployment flow, with the deployment components report written
 * first. Every post of the comment by smartDeploy goes through it, so the report sections cannot be
 * missing or stale. With defer, the report is still written, and the caller posts the comment later.
 */
async function postDeploymentPullRequestComment(check: boolean, options: { defer?: boolean } = {}): Promise<void> {
  await publishDeploymentComponentsReport(check);
  if (options.defer !== true) {
    await GitProvider.managePostPullRequestComment(check);
  }
}

/**
 * Apply the replacement rules to the files of the deployment plan, and give their summary to the
 * Pull Request comment. A failure is a warning: the deployment goes on with the files of git.
 */
async function startDeploymentReplacementRules(
  splitDeployments: any[],
  commandThis: any,
  options: { targetUsername: string; conn: any; replacementRules?: { targetBranch: string | null } | false }
): Promise<{ restore: () => number; changedFiles: number; possiblyEdited: boolean } | null> {
  try {
    const { applyReplacementRules } = await import('../replacementRules/engine/ruleEngine.js');
    const { buildReplacementRulesMarkdown } = await import('../replacementRules/engine/replacementReport.js');
    const session = await applyReplacementRules({
      targetBranch: options.replacementRules ? options.replacementRules.targetBranch : null,
      conn: options.conn,
      targetUsername: options.targetUsername,
      packageXmlFiles: splitDeployments.filter((deployment) => deployment.packageXmlFile).map((deployment) => deployment.packageXmlFile),
      write: true,
      commandThis,
    });
    setPullRequestData({ replacementRulesMarkdownBody: buildReplacementRulesMarkdown(session.report) });
    const changedFiles = new Set(session.report.results.filter(item => item.status === 'changed').map(item => item.file)).size;
    const possiblyEdited = changedFiles > 0 || session.report.warnings.some(item => item.kind === 'file-error');
    return { restore: session.restore, changedFiles, possiblyEdited };
  } catch (e: any) {
    uxLog("warning", commandThis, c.yellow(t('replacementRulesError', { message: e.message })));
    return null;
  }
}

/**
 * Write the deployment components report and give its Markdown to the Pull Request comment.
 * Called right before each post of the comment by the deployment flow.
 */
async function publishDeploymentComponentsReport(check: boolean): Promise<void> {
  try {
    const report = await finalizeDeploymentComponentsReport(check);
    setPullRequestData({
      deploymentComponentTypesMarkdownBody: report.componentTypesMarkdown,
      noOverwriteMarkdownBody: report.noOverwriteMarkdown,
    });
  } catch (e: any) {
    // The report must never fail a deployment
    uxLog("warning", this, c.yellow(t('deploymentComponentsReportError', { message: e.message })));
  }
}

// The package-no-overwrite.xml file of the deployment (or its legacy name packageDeployOnce.xml), possibly
// overridden for a branch with packageNoOverwritePath / PACKAGE_NO_OVERWRITE_PATH. Null when there is none
// or when SKIP_PACKAGE_DEPLOY_ONCE=true.
async function resolvePackageNoOverwriteFile(): Promise<string | null> {
  if (process.env.SKIP_PACKAGE_DEPLOY_ONCE === 'true') {
    return null;
  }
  let packageNoOverwrite = path.resolve('./manifest/package-no-overwrite.xml');
  if (!fs.existsSync(packageNoOverwrite)) {
    packageNoOverwrite = path.resolve('./manifest/packageDeployOnce.xml');
  }
  const config = await getConfig("branch");
  if (process.env?.PACKAGE_NO_OVERWRITE_PATH || config?.packageNoOverwritePath) {
    packageNoOverwrite = process.env.PACKAGE_NO_OVERWRITE_PATH || config?.packageNoOverwritePath;
    if (!fs.existsSync(packageNoOverwrite)) {
      throw new SfError(`packageNoOverwritePath property or PACKAGE_NO_OVERWRITE_PATH leads not existing file ${packageNoOverwrite}`);
    }
    uxLog("log", this, c.grey(t('usingCustomPackageNoOverwriteFileDefined', { packageNoOverwrite })));
  }
  return fs.existsSync(packageNoOverwrite) ? packageNoOverwrite : null;
}
