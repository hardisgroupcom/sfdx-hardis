import { withDeployHookTarget } from './deployHookTarget.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { getConfig } from '../../config/index.js';
import { buildDeployResultSummaryLines } from './deployResultSummary.js';
import { analyzeDeployErrorLogs } from './deployTips.js';
import { redactCommandOutput, redactSecretsDeep } from './secretMaskingUtils.js';
import type { Org } from '@salesforce/core';
import { Flags as SfFlags, type SfCommand } from '@salesforce/sf-plugins-core';
import { readDeployStatus } from './asyncDeployPoll.js';
import { getSfDeployCacheFile } from './deployCancelUtils.js';
import { AsyncJob, NoSubmission } from './asyncJob.js';
import { acceptedReceipt, mentionsJob, nativeJson, UncertainReceipt } from './uncertainReceipt.js';
import { runSilentCommand, sfJsonEnv } from './silentCommandUtils.js';
import { t, tMaybe } from './i18n.js';
import { findJsonInString, uxLog } from './index.js';
import { GitProvider } from '../gitProvider/index.js';
import { emitDeploymentStartEvent, emitSalesforceRunEvent, getDeployRunEventName } from './pluginEventUtils.js';
import { executePrePostCommands } from './prePostCommandUtils.js';
import { buildCheckDeployCommitSummary, handlePostDeploymentNotifications, setPullRequestData } from './gitUtils.js';
import { buildDeploymentSuccessPrData, checkDeploymentOrgCoverage } from './deployUtils.js';

type Options = { checkOnly: boolean; mdapi?: boolean; coverage?: string | string[]; junit?: boolean; resultsDir?: string; testLevel?: string };
type Flags = Record<string, any>;
type Command = 'start' | 'validate';

export { AsyncCommand as AsyncDeployCommand } from './asyncCommand.js';

function apiVersion(value: string | number) {
  return String(value).replace(/^(\d+)$/, '$1.0');
}

export function deployApiVersionFlag() {
  const native = SfFlags.orgApiVersion();
  // Delegate validation to sf, but leave config defaults to the child command.
  return SfFlags.string({
    char: 'a', description: t('asyncDeployApiVersion'),
    parse: (input, context) => native.parse(apiVersion(input), context, native),
  });
}

// Use the resolved username even when the caller relied on a default org. Pass values as
// arguments, never as shell input. Only forward Salesforce submission flags.
export function submissionArgs(command: Command, flags: Flags, json = flags.json) {
  const args = [command, '--async', '--target-org', flags['target-org'].getUsername() as string];
  const level = flags['test-level'];
  if (flags.tests?.length) {
    if (level != null && level !== 'RunSpecifiedTests') throw new Error(tMaybe(!json, 'asyncDeployTestsRequireLevel'));
    // Native Start infers this level, but Validate otherwise defaults to RunLocalTests.
    if (level == null) args.push('--test-level', 'RunSpecifiedTests');
  } else if (level === 'RunSpecifiedTests') {
    throw new Error(tMaybe(!json, 'asyncDeploySpecifiedRequiresTests'));
  }
  if (command === 'validate' && level === 'NoTestRun') throw new Error(tMaybe(!json, 'asyncDeployValidateNoTestRun'));
  for (const key of ['api-version', 'dry-run', 'ignore-conflicts', 'ignore-errors', 'ignore-warnings',
    'manifest', 'metadata', 'metadata-dir', 'single-package', 'source-dir', 'tests', 'test-level',
    'purge-on-delete', 'pre-destructive-changes', 'post-destructive-changes']) {
    const value = key === 'api-version' && flags[key] != null ? apiVersion(flags[key]) : flags[key];
    if (value === true) args.push('--' + key);
    else if (value) {
      for (const item of [value].flat()) args.push('--' + key, String(item));
    }
  }
  return args;
}

class SubmissionError extends Error {
  public constructor(message: string, public readonly status: number) {
    super(message);
  }
}

class LocalDeploymentResult extends NoSubmission {
  public constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export async function runDeployJson(args: string[], warnings?: string[], execute = runSilentCommand) {
  const result = await execute(process.platform === 'win32' ? 'sf.cmd' : 'sf',
    ['project', 'deploy', ...args, '--json'], {
      env: sfJsonEnv(),
      timeoutMs: 1200000,
    });
  const submission = args[0] === 'start' || args[0] === 'validate';
  // A submission binds only the single ID of a native receipt. A receipt without any ID,
  // at any depth or behind duplicate keys, binds nothing and keeps its existing handling.
  const id = submission ? acceptedReceipt(result) : undefined;
  const unbound = submission && nativeJson(result.stdout) !== undefined && !mentionsJob(result.stdout);
  let json;
  try {
    json = JSON.parse(redactCommandOutput(result.stdout));
    if (result.status === 0 && json.status === 0 && !(json.result?.status === 'Nothing to deploy' && 'id' in json) &&
      (!submission || unbound || (id !== undefined && json.result?.id === id))) {
      if (Array.isArray(json.warnings)) warnings?.push(...json.warnings);
      return json.result;
    }
  } catch {
    // Never expose child output from a malformed response.
  }
  // A failed child without an ID can still have uploaded the deployment. Only
  // recognize specific local diagnostics, with no conflicting receipt or exit code.
  if (submission && result.status > 0 && json?.status === result.status &&
    (json.exitCode === undefined || json.exitCode === result.status) && typeof json.message === 'string' &&
    json.result === undefined && json.id === undefined && json.jobId === undefined && json.deployId === undefined &&
    nativeJson(result.stdout) !== undefined && !mentionsJob(result.stdout)) {
    const parserError = result.status === 2 && (
      (json.name === 'InvalidApiVersionError' && /^Parsing --api-version\s/.test(json.message)) ||
      (json.name === 'Error' && args.includes('--manifest') && /^Parsing --manifest\s+No file found at /.test(json.message)));
    const missingManifest = result.status === 1 && args.includes('--manifest') && json.name === 'SfError' &&
      json.message === 'The specified manifest file could not be found';
    if (parserError || missingManifest || json.name === 'NothingToDeploy') {
      throw new LocalDeploymentResult(json.message, result.status);
    }
  }
  if (submission) UncertainReceipt.check(result);
  if (submission && typeof json?.message === 'string' && !json.result?.id) {
    throw new SubmissionError(redactCommandOutput(json.message), result.status || 1);
  }
  throw new Error(t(submission ? 'asyncJobUnknown' : 'asyncJobMissing'));
}

// Unlike simulation polling, an unreadable cache must not look like a safe miss.
function readNativeCache(): Record<string, any> {
  try {
    const cache = JSON.parse(readFileSync(getSfDeployCacheFile(), 'utf8'));
    if (cache && typeof cache === 'object' && !Array.isArray(cache)) return cache;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
  }
  throw new Error(t('asyncJobMissing'));
}

// DeployCache.maybeGet uses exact long IDs but expands short IDs by prefix.
// Report prefers the cache over --target-org. Resume has no explicit target.
function verifyNativeTarget(cache: Record<string, any>, id: string, username: string, checkOnly: boolean, track: boolean) {
  if (id.length === 15 && Object.keys(cache).some(key => key !== id && key.startsWith(id))) {
    throw new Error(t('asyncJobMissing'));
  }
  if (!track && !Object.hasOwn(cache, id)) return;
  const entry = cache[id];
  if (entry?.['target-org'] !== username || (entry['dry-run'] ?? false) !== checkOnly || (track && entry.isMdapi)) {
    throw new Error(t('asyncJobMissing'));
  }
}

async function defaultResultsDir(org: Org, id: string) {
  const { reportDirectory } = await getConfig('project');
  // Preserve the case of both IDs even on case-insensitive filesystems.
  const scope = JSON.stringify([org.getOrgId().slice(0, 15), id]);
  return join(reportDirectory || 'hardis-report', createHash('sha256').update(scope).digest('hex'));
}

async function reportArgs(id: string, org: Org, options: Options, track: boolean) {
  // Native resume restores SDR tracking from the CLI cache. It accepts only the job ID
  // and forces dry-run off, so validations must always use the read-only report.
  const args = track ? ['resume', '--job-id', id] : ['report', '--job-id', id, '--target-org', org.getUsername() as string];
  for (const format of [options.coverage ?? []].flat()) args.push('--coverage-formatters', format);
  if (options.junit) args.push('--junit');
  if (options.resultsDir || options.coverage || options.junit) {
    args.push('--results-dir', options.resultsDir || await defaultResultsDir(org, id));
  }
  return args;
}

async function nativeReport(args: string[]) {
  return runSilentCommand(process.platform === 'win32' ? 'sf.cmd' : 'sf',
    ['project', 'deploy', ...args], {
      env: args.includes('--json') ? sfJsonEnv() : undefined,
      timeoutMs: 120000,
      maxBuffer: 100000000,
    });
}

// Bound even an unresponsive status request. A late response has no completion callback.
async function checkUntil(org: Org, id: string, checkOnly: boolean, deadline: number, interval: number, mdapi?: boolean) {
  const pending = { id, checkOnly, done: false, success: false, status: 'InProgress', details: undefined };
  while (performance.now() < deadline) {
    const report = await readDeployStatus(org, id, deadline, interval, checkOnly);
    if (!report) return pending;
    if (report.done || !interval) return { ...report, ...(checkOnly && mdapi ? { terminal: report } : {}),
      success: report.status === 'Succeeded' && report.success };
    await delay(Math.min(interval, Math.max(0, deadline - performance.now())));
  }
  return pending;
}

export async function runAsyncDeploy(commandThis: SfCommand<any>, command: Command, flags: Flags,
  job = new AsyncJob<Options>(flags['target-org'].getOrgId().slice(0, 15), JSON.stringify(['deploy', command,
    flags['target-org'].getUsername(), !!flags.agent, process.env.FORCE_SOURCE_BRANCH, process.env.FORCE_TARGET_BRANCH, process.env.CONFIG_BRANCH]),
    (id) => /^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id)),
  run: typeof runDeployJson = async (args, warnings) => {
    // Validate doesn't always check the manifest during flag parsing. Check after
    // pre-deploy commands, which may generate it, and before starting the child.
    if (args[0] === command && flags.manifest) {
      try {
        await stat(flags.manifest);
      } catch (error) {
        throw new LocalDeploymentResult(redactCommandOutput(error instanceof Error ? error.message : String(error)), 1);
      }
    }
    return runDeployJson(args, warnings);
  }, actions = {
    emitDeploymentStartEvent, executePrePostCommands, buildCheckDeployCommitSummary, setPullRequestData,
    emitSalesforceRunEvent, checkDeploymentOrgCoverage, handlePostDeploymentNotifications,
    comment: (checkOnly: boolean) => GitProvider.managePostPullRequestComment(checkOnly),
  }, render = nativeReport, _generateCoverage?: () => Promise<void>, interval = 5000,
  readCache = readNativeCache): Promise<any> {
  const org: Org = flags['target-org'];
  const targetUsername = org.getUsername() as string;
  if (!targetUsername) throw new Error(t('asyncJobMissing'));
  const runHooks = (...args: Parameters<typeof executePrePostCommands>) =>
    withDeployHookTarget({ username: targetUsername, connection: () => org.getConnection() },
      () => actions.executePrePostCommands(...args));
  const synchronous = !flags.async && !flags.resume;
  const json = flags.json || commandThis.argv?.includes('--json');
  let requested = flags['job-id'];
  let outputstring: any;
  const warnings: string[] = [];
  let receipt: { zipSize?: number; zipFileCount?: number; deployUrl?: string } = {};
  const recovery = (id: string) => 'sf hardis:project:deploy:' + command + ' --resume --job-id ' + id;
  if (!flags.resume) {
    const args = submissionArgs(command, flags, json);
    const checkOnly = command === 'validate' || flags['dry-run'] === true;
    const options: Options = { checkOnly, mdapi: !!flags['metadata-dir'], coverage: flags['coverage-formatters'], junit: flags.junit, resultsDir: flags['results-dir'] };
    if (checkOnly && options.mdapi) options.testLevel = flags['test-level'] ?? (flags.tests?.length ? 'RunSpecifiedTests' : undefined);
    if (options.resultsDir && !options.junit && !options.coverage?.length) {
      throw new Error(tMaybe(!json, 'asyncDeployResultsDirRequiresFormatter'));
    }
    let rejection: SubmissionError | undefined;
    const result = await job.start(options, async () => {
      await actions.emitDeploymentStartEvent(commandThis, { checkOnly, targetUsername });
      if (synchronous && checkOnly) await actions.buildCheckDeployCommitSummary();
      await runHooks('commandsPreDeploy', { success: true, checkOnly });
    }, async () => {
      try {
        const submitted = await run(args, warnings);
        // Only an implicit source-tracking start can return this native success without an ID.
        if (command === 'start' && !flags.manifest && !flags.metadata && !flags['source-dir'] && !flags['metadata-dir'] &&
          submitted?.status === 'Nothing to deploy' && Array.isArray(submitted.files) && !submitted.files.length &&
          Object.keys(submitted).length === 2) {
          throw new LocalDeploymentResult(t('asyncDeployEmpty'), 0);
        }
        const { zipSize, zipFileCount, deployUrl } = submitted;
        receipt = { zipSize, zipFileCount, deployUrl };
        return submitted.id;
      } catch (error) {
        if (error instanceof SubmissionError) rejection = error;
        throw error;
      }
    }).catch(async error => {
      if (error instanceof LocalDeploymentResult) {
        process.exitCode = error.status;
        const success = error.status === 0;
        if (!synchronous && !success) throw error;
        if (success) {
          outputstring = json ? { status: 0, result: { status: 'Nothing to deploy', files: [] }, warnings }
            : { status: 0, stdout: error.message, stderr: '' };
          outputstring.stdout = JSON.stringify(outputstring);
          if (!json) uxLog('log', commandThis, error.message);
        } else {
          outputstring = error.message;
          uxLog('error', commandThis, error.message);
        }
        if (synchronous) {
          await actions.emitSalesforceRunEvent(commandThis, { event: getDeployRunEventName(checkOnly), checkOnly,
            targetUsername, status: success ? 'success' : 'failed' });
          await runHooks('commandsPostDeploy', { success, checkOnly });
          await actions.comment(checkOnly);
          if (success && !checkOnly) await actions.handlePostDeploymentNotifications(org, targetUsername, false, false, flags.debug);
        }
        return undefined;
      }
      // AsyncJob deliberately retains uncertain submissions. Preserve the native diagnostic
      // and exit code without assuming that a failed child means Salesforce saw no request.
      if (!rejection) throw error;
      process.exitCode = rejection.status;
      if (!synchronous) throw new SubmissionError(rejection.message + '\n' + error.message, rejection.status);
      const { errLog } = await analyzeDeployErrorLogs(JSON.stringify({ message: rejection.message }), true,
        { check: checkOnly, label: 'metadata-deployment' });
      outputstring = (errLog || rejection.message) + '\n' + error.message;
      uxLog('error', commandThis, outputstring);
      return undefined;
    });
    if (!result) return synchronous ? { outputstring } : { deployStatus: 'Nothing to deploy', done: true, success: true, checkOnly };
    requested = result.id;
    uxLog('log', commandThis, result.id + ' ' + result.status + ' (' + recovery(result.id) + ')');
    if (flags.async) return { deployId: result.id, deployStatus: result.status, done: false, success: null, checkOnly };
  }

  const deadline = performance.now() + (synchronous ? (flags.wait ?? 33) * 60000 : 120000);
  type ReportDetails = NonNullable<Awaited<ReturnType<typeof checkUntil>>['details']>;
  let componentFailures: ReportDetails['componentFailures'] = [];
  let reportError: string | undefined;
  const result = await job.resume(requested, (id, options) =>
    checkUntil(org, id, options.checkOnly, deadline, synchronous ? interval : 0, options.mdapi), async (report, options) => {
    const { checkOnly, success } = report;
    const track = success && !checkOnly && !options.mdapi && await org.tracksSource();
    const local = checkOnly && options.mdapi === true;
    const native = !local && (synchronous || track || options.coverage || options.junit);
    if (native) verifyNativeTarget(readCache(), report.id, targetUsername, checkOnly, track);
    if (!success && report.details?.componentFailures) {
      const failures = report.details.componentFailures;
      componentFailures = redactSecretsDeep(Array.isArray(failures) ? failures : [failures]);
    }
    process.exitCode = success ? 0 : synchronous && report.status === 'SucceededPartial' ? 68 : 1;
    if (!synchronous && checkOnly) await actions.buildCheckDeployCommitSummary();
    actions.setPullRequestData(success ? buildDeploymentSuccessPrData({}, { check: checkOnly }) : {
      messageKey: 'deployment', status: 'invalid', deployStatus: 'invalid', title: '❌ ' + report.status,
    });
    const args = local ? [] : await reportArgs(report.id, org, options, track);
    const renderLocal = async () => {
      if (!('terminal' in report) || !report.terminal?.done || report.terminal.id !== report.id || !report.terminal.checkOnly) {
        throw new Error(t('asyncJobMissing'));
      }
      const messages: string[] = [];
      let resultsDir = options.resultsDir || '';
      let result;
      try {
        if (!resultsDir && (options.junit || options.coverage?.length)) resultsDir = await defaultResultsDir(org, report.id);
        const { verifiedReport } = await import('./verifiedReport.js');
        result = await verifiedReport(redactSecretsDeep(report.terminal), {
          resultsDir,
          coverage: [options.coverage ?? []].flat(), junit: options.junit, testLevel: options.testLevel,
          apiVersion: Number(org.getConnection().getApiVersion()),
          warn: async message => { messages.push(redactCommandOutput(message)); },
        });
      } catch {
        // Only local formatting failed. Verification and lifecycle errors still escape to AsyncJob.
        return { status: 1, stdout: '', stderr: t('asyncJobLocalReportFailed') };
      }
      if (!synchronous || !json) for (const message of messages) uxLog('warning', commandThis, message);
      const stdout = json || !success
        ? JSON.stringify({ status: success ? 0 : process.exitCode, result, warnings: messages })
        : [
          ...buildDeployResultSummaryLines({ result }, { check: true }),
          ...result.files.map(file => [file.state, file.type, file.fullName, file.filePath].filter(Boolean).join(' ')),
          ...(options.coverage?.length ? [join(resultsDir, 'coverage')] : []),
          ...(options.junit && Number(result.details?.runTestResult?.numTestsRun) > 0 ? [join(resultsDir, 'junit', 'junit.xml')] : []),
        ].join('\n');
      return { status: 0, stdout, stderr: '' };
    };
    // Recheck after hooks. Native sf still reads its own cache after spawn.
    const verifyCache = () => verifyNativeTarget(readCache(), report.id, targetUsername, checkOnly, track);
    const runNative = async () => {
      verifyCache();
      if ((await run(args))?.id !== report.id) throw new Error(t('asyncJobMissing'));
      verifyCache();
    };
    try {
      if (synchronous) {
        // report has no --wait and exits zero even for a failed deployment. Keep the
        // deploy exit code and the wrapper's outputstring contract in both output modes.
        if (json) args.push('--json');
        if (!local) verifyCache();
        const rendered = local ? await renderLocal() : await render(args);
        if (!local) verifyCache();
        if (track && rendered.status) throw new Error(t('asyncJobMissing'));
        const stdout = redactCommandOutput(rendered.stdout);
        const stderr = redactCommandOutput(rendered.stderr);
        if (rendered.status && !process.exitCode) process.exitCode = rendered.status;
        if (process.exitCode) {
          // A broken formatter must not hide the actual metadata or test failures.
          const fallback = !success && rendered.status !== 0;
          const diagnostic = stdout + stderr;
          let log = fallback ? redactCommandOutput(JSON.stringify({ status: process.exitCode, result: report }))
            : diagnostic || report.id + ' ' + report.status;
          // The tips formatter expects an array even when SOAP returns a single failure.
          if (/"componentFailures"\s*:\s*\{/.test(log)) {
            const envelope = findJsonInString(log);
            const details = envelope?.result?.details;
            if (details?.componentFailures && !Array.isArray(details.componentFailures)) {
              details.componentFailures = [details.componentFailures];
              log = JSON.stringify(envelope) + (fallback ? '' : stderr);
            }
          }
          const { errLog } = await analyzeDeployErrorLogs(log, true, { check: checkOnly, label: 'metadata-deployment' });
          const rawFailure = local && !json && !success && !report.details?.runTestResult?.failures && (!errLog || errLog.trim() === log.trim());
          const message = rawFailure ? buildDeployResultSummaryLines({ result: redactSecretsDeep(report) }, { check: true })
            .concat(componentFailures.map(f => [f.fullName, f.problem].filter(Boolean).join(': ')), 'errorMessage' in report && report.errorMessage || '').join('\n') : errLog || log;
          outputstring = (rawFailure ? redactCommandOutput(message) : message) + (fallback && diagnostic ? '\n' + diagnostic : '');
          uxLog('error', commandThis, t('unfortunatelyThereWereErrors') + '\n' + outputstring);
        } else {
          outputstring = json ? JSON.parse(stdout) : { status: 0, stdout, stderr };
          if (json && (outputstring.status !== 0 || outputstring.result?.id !== report.id)) throw new Error(t('asyncJobMissing'));
          if (json) outputstring.result = { ...receipt, ...outputstring.result };
          if (json && warnings.length) outputstring.warnings = [...new Set([...warnings, ...(outputstring.warnings ?? [])])];
          if (json && stderr.trim()) uxLog('warning', commandThis, stderr);
          outputstring.stdout = JSON.stringify(outputstring);
          if (!json) uxLog('other', commandThis, stdout);
        }
      }
      if (!synchronous && track) await runNative();
      let coverageFile: string | undefined;
      // Native destinations can contain another target's files. Use only the verified status response.
      if (synchronous && options.coverage?.length && options.resultsDir && report.details) {
        try {
          const { verifiedPluginCoverage } = await import('./verifiedReport.js');
          coverageFile = await verifiedPluginCoverage(redactSecretsDeep(report), Number(org.getConnection().getApiVersion()));
        } catch (error) {
          uxLog('warning', commandThis, t('errorWhileGeneratingApexCoverageOutputFile', { message: redactCommandOutput(String(error)) }));
        }
      }
      await actions.emitSalesforceRunEvent(commandThis, {
        event: getDeployRunEventName(checkOnly), checkOnly, targetUsername,
        status: process.exitCode === 0 ? 'success' : 'failed', coverageExpected: !!coverageFile,
        ...(coverageFile ? { coverageFile } : {}),
      });
      if (!synchronous && !track && (options.coverage || options.junit)) {
        if (local) {
          const rendered = await renderLocal();
          if (rendered.status) {
            process.exitCode = rendered.status;
            reportError = rendered.stderr;
            uxLog('error', commandThis, reportError);
          }
        } else await runNative();
      }
      // Only the current response may count. Files from an earlier job can still exist.
      const rows = report.details?.runTestResult?.codeCoverage ?? [];
      const coverage = local ? [rows].flat().map(row => ({ ...row,
        numLocations: Number(row.numLocations), numLocationsNotCovered: Number(row.numLocationsNotCovered) })) : rows;
      if (process.exitCode === 0 && options.coverage && coverage.length) {
        const total = coverage.reduce((sum, row) => sum + row.numLocations, 0);
        const missed = coverage.reduce((sum, row) => sum + row.numLocationsNotCovered, 0);
        if (total) await actions.checkDeploymentOrgCoverage(100 * (total - missed) / total, { check: checkOnly });
      }
      await runHooks('commandsPostDeploy', { success: process.exitCode === 0, checkOnly });
    } finally {
      await actions.comment(checkOnly);
    }
    if (process.exitCode === 0 && !checkOnly) await actions.handlePostDeploymentNotifications(org, targetUsername, false, false, flags.debug);
  });
  const outcome = { deployId: result.id, deployStatus: result.status, done: result.done, success: result.done ? result.success : null,
    ...(reportError ? { reportError } : {}),
    ...(componentFailures.length ? { details: { componentFailures } } : {}) };
  if (synchronous) {
    if (!result.done) {
      process.exitCode = 69;
      outputstring = result.id + ' ' + result.status + ' (' + recovery(result.id) + ')';
      uxLog('error', commandThis, outputstring);
    }
    // Keep the legacy diagnostic string and expose the verified terminal snapshot alongside it.
    return json && result.done && !result.success ? { outputstring, ...outcome } : { outputstring };
  }
  const hint = 'recoveryCommand' in result ? ' - ' + t('asyncJobPending') + ' ' + result.recoveryCommand : '';
  uxLog('log', commandThis, result.id + ' ' + result.status + hint);
  for (const failure of componentFailures) {
    const component = [failure.componentType, failure.fullName || failure.fileName].filter(Boolean).join(' ');
    uxLog('error', commandThis, [component, failure.problem].filter(Boolean).join(': '));
  }
  return outcome;
}
