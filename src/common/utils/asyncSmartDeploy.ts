import { type Org, SfError } from '@salesforce/core';
import { setTimeout as delay } from 'node:timers/promises';
import { lstatSync, readdirSync, readlinkSync, renameSync, unlinkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrCommentActionsRun } from '../gitProvider/index.js';
import type { ActionResult } from '../actionsProvider/actionsProvider.js';
import { readSfDeployCache, type SimulationTracking, trackSimulation } from './deployCancelUtils.js';
import { deployReadPause, readDeployStatus } from './asyncDeployPoll.js';
import { commandSignal } from './asyncCommand.js';
import { AsyncJob, CompletedPreparation, NoSubmission } from './asyncJob.js';
import { checkSmartForeground, retainSmartForeground } from './asyncSmartForeground.js';
import { acceptedReceipt, mentionsJob, nativeJson, UncertainReceipt } from './uncertainReceipt.js';
import { runSilentCommand, sfJsonEnv } from './silentCommandUtils.js';
import { t } from './i18n.js';
import { checkSmartRevision, currentSmartStep, SmartSteps, StageStep, StepCounts } from './asyncSmartSteps.js';

type Flags = Record<string, any>;
type ActionFact = { statusCode: ActionResult['statusCode']; allowFailure: boolean };
export type SmartContext = {
  testlevel: string; testClasses: string; delta: boolean; label: string; started: number;
  preActions?: ActionFact[];
  real?: boolean;
  revision?: string;
  binding?: string;
  quick?: boolean;
  steps?: SmartSteps;
  previous?: StepCounts[];
  stepOnly?: boolean;
  skipPost?: boolean;
  config?: string;
};

// Labels can default to command text. Only the outcome and ordering cross the process boundary.
export function smartActionFacts(run?: PrCommentActionsRun): ActionFact[] | undefined {
  return run?.commands.map(cmd => ({ statusCode: cmd.result?.statusCode ?? 'skipped', allowFailure: cmd.allowFailure === true }));
}

export function smartActionSummary(facts?: ActionFact[]): PrCommentActionsRun | undefined {
  if (!Array.isArray(facts)) return undefined;
  return { commands: facts.flatMap(({ statusCode, allowFailure }, index) =>
    ['success', 'failed', 'skipped', 'manual', 'not-run'].includes(statusCode) ? [{
      id: 'pre-' + index, label: t('preDeploymentActionsLabel') + ' #' + (index + 1),
      type: 'command', command: '', context: 'check-deployment-only' as const,
      result: { statusCode }, allowFailure: allowFailure === true,
    }] : []) };
}

// The CLI prefers its cached target over --target-org, including short ID matches.
function matchesTarget(id: string, username: string, cache: Record<string, any>, checkOnly = true) {
  return Object.entries(cache).every(([key, value]) => key.slice(0, 15) !== id.slice(0, 15) ||
    (value?.['target-org'] === username && (value['dry-run'] ?? false) === checkOnly));
}

export async function formatSmartCoverage(report: any, username: string, root: string, summary: boolean,
  run = runSilentCommand, cache = readSfDeployCache(), checkOnly = true) {
  if (report.done !== true || report.checkOnly !== checkOnly || !matchesTarget(report.id, username, cache, checkOnly)) return;
  const temp = mkdtempSync(join(root, '.smart-'));
  try {
    const args = ['project', 'deploy', 'report', '--job-id', report.id, '--target-org', username,
      '--json', '--results-dir', temp, '--coverage-formatters', 'json'];
    if (summary) args.push('--coverage-formatters', 'json-summary');
    const child = await run(process.platform === 'win32' ? 'sf.cmd' : 'sf', args, {
      env: sfJsonEnv(), timeoutMs: 120000, maxBuffer: 64 * 1024 * 1024,
    });
    // Failed checks can return a nonzero exit code with valid test results.
    const result = JSON.parse(child.stdout).result;
    if (result?.id !== report.id || result.checkOnly !== checkOnly || result.done !== true || result.status !== report.status) return;
    const dir = join(root, 'coverage');
    mkdirSync(dir, { recursive: true });
    for (const name of summary ? ['coverage.json', 'coverage-summary.json'] : ['coverage.json']) {
      const data = readFileSync(join(temp, 'coverage', name), 'utf8');
      const coverage = JSON.parse(data);
      writeFileSync(join(dir, name), data);
      if (name === 'coverage.json') writeFileSync(join(root, 'apex-coverage-results.json'), JSON.stringify(coverage, null, 2));
      if (name === 'coverage-summary.json') {
        const pct = coverage?.total?.lines?.pct;
        if (typeof pct === 'number' && Number.isFinite(pct) && pct >= 0 && pct <= 100) return pct.toFixed(2);
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// Paths, user names, PR text and action outputs stay in memory.
export type SmartPlan = {
  claimActions?: () => void;
  context?: SmartContext;
  args?: string[];
  quickValidation?: string;
  restore?: () => unknown;
  finish?: (report: any) => Promise<string>;
  destructive?: boolean;
};

// Hostnames alone do not distinguish runners sharing a temporary volume.
async function checkoutScope() {
  try {
    let boot: string | undefined;
    if (process.platform === 'linux') {
      boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() + readlinkSync('/proc/self/ns/pid');
    } else if (process.platform === 'darwin') {
      const result = await runSilentCommand('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid']);
      if (result.status === 0) boot = result.stdout.trim();
    } else if (process.platform === 'win32' && process.env.SystemRoot) {
      const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const result = await runSilentCommand(shell, ['-NoProfile', '-NonInteractive', '-Command',
        '(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().Ticks'], { timeoutMs: 5000 });
      if (result.status === 0 && /^\d+$/.test(result.stdout.trim())) boot = result.stdout.trim();
    }
    if (boot) return createHash('sha256').update(hostname() + ':' + boot).digest('hex');
  } catch { /* Without a local scope only the original holder can release. */ }
  return 'unknown';
}

// Only unlink the observed generation. A competing reaper or late release cannot
// remove the next holder's marker, and rmdir never removes a nonempty directory.
function releaseCheckout(lock: string, marker: string) {
  try {
    unlinkSync(join(lock, marker));
    rmdirSync(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export async function reserveSmartSources(root = process.cwd(), waitMs = 1200000, parent = tmpdir()) {
  const key = createHash('sha256').update(realpathSync(root)).digest('hex');
  const lock = join(parent, 'hardis-smart-' + key);
  const scope = await checkoutScope();
  const signal = commandSignal.getStore();
  const deadline = performance.now() + waitMs;
  let emptySeen = false;
  const blocked = () => new SfError(t('asyncSmartSourcesLocked', {
    defaultValue: 'Smart checkout locked. Stop the owning runner and restore any staged files before moving {{lock}} aside.',
    lock,
  }));
  for (;;) {
    signal?.throwIfAborted();
    try {
      mkdirSync(lock, { mode: 0o700 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    try {
      if (!lstatSync(lock).isDirectory()) throw blocked();
      const entries = readdirSync(lock);
      const marker = entries[0];
      const match = entries.length === 1 && /^([a-f0-9]{64})-([1-9]\d{0,9})-([a-f0-9]{32})\.(clean|staging)$/.exec(marker);
      if (match && match[1] === scope && Number(match[2]) <= 0x7fffffff && lstatSync(join(lock, marker)).isFile()) {
        try {
          process.kill(Number(match[2]), 0);
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'ESRCH' && match[4] === 'clean') {
            releaseCheckout(lock, marker);
            continue;
          }
          if (code !== 'EPERM') throw blocked();
        }
      } else {
        // Retry once across the mkdir/marker gap. Never remove an ownerless directory.
        if (entries.length || emptySeen) throw blocked();
        emptySeen = true;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    if (performance.now() >= deadline) throw blocked();
    try {
      await delay(100, undefined, { signal });
    } catch (error) {
      // Node wraps cancellation in AbortError. AsyncCommand recognises the original reason.
      signal?.throwIfAborted();
      throw error;
    }
  }
  const token = scope + '-' + process.pid + '-' + randomUUID().replaceAll('-', '');
  let marker = token + '.clean';
  writeFileSync(join(lock, marker), '', { flag: 'wx', mode: 0o600 });
  function staging(dirty = true) {
    const next = token + (dirty ? '.staging' : '.clean');
    if (next !== marker) renameSync(join(lock, marker), join(lock, next));
    marker = next;
  }
  return Object.assign(() => releaseCheckout(lock, marker), { staging, blocked });
}

export function assertSmartFlags(flags: Flags) {
  if (!flags.async && !flags.resume) return;

  if (flags.resume && (flags.async || flags.packagexml || flags.delta || flags.testlevel || flags.runtests)) {
    throw new Error(t('asyncSmartResumeFlags'));
  }
  if (['pre-deploy-actions-only', 'post-deploy-actions-only', 'skip-pre-deploy-actions', 'skip-post-deploy-actions']
    .some(key => flags[key]) || (flags.async && process.env.CI_DEPLOY_QUICK_ACTIONS_DUMMY === 'true') || process.env.SFDX_DEPLOY_DEV_DEBUG) {
    throw new Error(t('asyncSmartUnsupported'));
  }
}

export function smartArgs(manifest: string, testlevel: string, options: {
  targetUsername: string; testClasses: string; preDestructiveChanges?: string;
  postDestructiveChanges?: string; destructiveChangesAfterDeployment?: boolean;
}, checkOnly = true) {
  const args = ['project', 'deploy', 'start', '--async', ...(checkOnly ? ['--dry-run'] : []), '--json', '--ignore-warnings', '--ignore-conflicts',
    '--target-org', options.targetUsername, '--manifest', manifest, '--test-level', testlevel];
  if (testlevel !== 'NoTestRun' && options.testClasses) {
    for (const name of options.testClasses.split(/\s+/).filter(Boolean)) {
      if (name.startsWith('-')) throw new Error(t('asyncSmartUnsupported'));
      args.push('--tests', name);
    }
  }
  if (options.preDestructiveChanges) args.push('--pre-destructive-changes', options.preDestructiveChanges);
  if (options.postDestructiveChanges && !options.destructiveChangesAfterDeployment) {
    args.push('--post-destructive-changes', options.postDestructiveChanges);
  }
  return args;
}

// Never read a previous deployment's coverage files when finishing a check.
export function smartCoverage(rows: { numLocations: number; numLocationsNotCovered: number }[] = []) {
  let total = 0;
  let missed = 0;
  for (const row of rows) {
    if (!Number.isInteger(row.numLocations) || !Number.isInteger(row.numLocationsNotCovered) ||
      row.numLocationsNotCovered < 0 || row.numLocations < row.numLocationsNotCovered) throw new Error(t('asyncJobMissing'));
    total += row.numLocations;
    missed += row.numLocationsNotCovered;
  }
  return total ? (100 * (total - missed) / total).toFixed(2) : null;
}

class EmptyPlan extends CompletedPreparation {
  public constructor(public readonly result: any) { super(); }
}

type SmartOrg = Pick<Org, 'getOrgId' | 'getUsername' | 'getConnection'>;

// Only an ineligible validation found during preparation permits ordinary foreground fallback.
export class QuickDeployIneligible extends Error {}

// Metadata API deployRecentValidation allows ten days from successful validation.
// Compare absolute instants, never local calendar days. A future completion means the clocks
// disagree, so we cannot establish eligibility. Salesforce still decides at submission time.
export function recentValidation(completedDate: unknown, now: number): boolean {
  return !validationTimeError(completedDate, now);
}

function validationTimeError(completedDate: unknown, now: number) {
  if (typeof completedDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(completedDate)) return 'asyncQuickInvalid';
  const date = completedDate.slice(0, 10);
  const end = Date.parse(completedDate);
  // Date.parse normalizes some impossible dates (e.g. February 30).
  if (!Number.isFinite(now) || !Number.isFinite(end) || new Date(date).toISOString().slice(0, 10) !== date) return 'asyncQuickInvalid';
  const age = now - end;
  if (age < 0) return 'asyncQuickFuture';
  return age >= 10 * 24 * 60 * 60 * 1000 ? 'asyncQuickExpired' : undefined;
}

async function requireQuickValidation(org: SmartOrg, validation: string) {
  const guidance = (reason: string) => t('asyncQuickRefused', { validation, reason });
  const unverified = () => new SfError(guidance(t('asyncQuickUnverified')));
  const deadline = performance.now() + 120000;
  let check;
  // Keep one detailed snapshot per attempt. Never retry a timeout with a request still in flight.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      check = await readDeployStatus(org, validation, deadline, 0);
      break;
    } catch (error) {
      const pause = deployReadPause(error, attempt * 250);
      if (attempt === 3 || pause === undefined || performance.now() + pause >= deadline) throw unverified();
      await delay(pause, undefined, { signal: commandSignal.getStore() });
    }
  }
  const reason = quickValidationError(check);
  if (reason === 'asyncQuickUnverified') throw unverified();
  if (reason) throw new QuickDeployIneligible(guidance(t(reason)));
}

// Callers verify the target, ID and checkOnly before evaluating eligibility.
export function quickValidationError(check?: { done?: boolean; success?: boolean; status?: string; completedDate?: unknown }) {
  if (check?.done !== true) return 'asyncQuickUnverified';
  if (check.success === false && check.status === 'Failed') return 'asyncQuickFailed';
  if (check.success === false && check.status === 'Canceled') return 'asyncQuickCanceled';
  if (check.success !== true || check.status !== 'Succeeded') return 'asyncQuickUnverified';
  return validationTimeError(check.completedDate, Date.now());
}

// Direct CI callers can use the submission path only with a verified connection.
// Never infer an org or a job from changes in the shared CLI cache.
export function directSmartCheckTarget(conn: any, username: string): SmartOrg | undefined {
  if (!username || conn?.getUsername?.() !== username || typeof conn.metadata?.checkDeployStatus !== 'function') return;
  const orgId = conn.getAuthInfoFields?.()?.orgId ?? conn.userInfo?.organizationId;
  if (typeof orgId !== 'string' || !/^00D[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(orgId)) return;
  return { getOrgId: () => orgId, getUsername: () => username, getConnection: () => conn };
}

// Salesforce canceled the job. Keep a nonzero exit, and identify the job and its status for automation.
function smartCanceled(deployId: string, cause?: unknown) {
  return SfError.create({
    name: 'DeploymentCanceled',
    message: deployId + ' Canceled',
    exitCode: 1,
    data: { deployId, deployStatus: 'Canceled' },
    cause,
  });
}

export async function runSmartCheck(org: SmartOrg, flags: Flags, prepare: (plan: SmartPlan) => Promise<any>,
  complete: (report: any, context: SmartContext) => Promise<void>,
  job = new AsyncJob<{ context?: SmartContext }>(org.getOrgId().slice(0, 15),
    JSON.stringify(['deploy:smart', org.getUsername(), !!flags.agent, !!flags['major-branch-check'],
      process.env.FORCE_SOURCE_BRANCH, process.env.FORCE_TARGET_BRANCH, process.env.CONFIG_BRANCH]),
    id => /^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id)),
  run = runSilentCommand, tracking?: SimulationTracking, interval = 5000, stageStep?: StageStep,
  revision = checkSmartRevision) {
  const orgId = org.getOrgId();
  const username = org.getUsername();
  if (!username) throw new Error(t('asyncJobMissing'));
  // Completion reads the branch configuration again. Bind every saved plan to the
  // configuration it was prepared with, including validations that have no revision.
  // Snapshots saved before this check have no fingerprint. They keep exact-job status
  // recovery, but cannot prove their configuration, so they never complete.
  const config = (smartConfig?: string) => createHash('sha256').update(JSON.stringify(smartConfig ?? null)).digest('hex');
  const binding = (context: SmartContext, smartConfig?: string) => createHash('sha256').update(JSON.stringify([
    orgId, username, smartConfig, { ...context, binding: undefined },
  ])).digest('hex');
  const submitMetadata = async (args: string[]) => {
    const child = await run(process.platform === 'win32' ? 'sf.cmd' : 'sf', args, { env: sfJsonEnv(), timeoutMs: 1200000 });
    const json = JSON.parse(child.stdout);
    if (child.status > 0 && json?.status === child.status && json.name === 'NothingToDeploy' &&
      typeof json.message === 'string' && json.result === undefined && !child.stderr.trim() &&
      (json.exitCode === undefined || json.exitCode === child.status)) {
      // Parsing can hide an ID behind duplicate keys. Only release for an unambiguous
      // sf diagnostic, allowing formatting whitespace but preserving string contents.
      if (nativeJson(child.stdout) !== undefined && !mentionsJob(child.stdout)) {
        throw new NoSubmission(t('noDeploymentToPerform'));
      }
    }
    UncertainReceipt.check(child);
    const id = acceptedReceipt(child);
    if (!id) throw new Error(t('asyncJobUnknown'));
    return id;
  };
  const finish = async (requested?: string) => {
    let active: string | undefined;
    let step: ReturnType<typeof currentSmartStep> | undefined;
    const removePlan = () => {
      if (step) rmSync(step.dir, { recursive: true, force: true });
    };
    let interruptedStep = false;
    let unproven = false;
    // The claimed job ID when Salesforce reported it as Canceled, and whether a
    // definitive completion failure released its reservation.
    let canceled: string | undefined;
    let released = false;
    // Set only when the checkout changed. Recovery then reports without completing.
    let drifted = false;
    const minutes = Number(flags.wait ?? (process.env.SFDX_DEPLOY_WAIT_MINUTES || 120));
    const deadline = performance.now() + (flags.resume ? 120000 : (Number.isFinite(minutes) ? minutes : 120) * 60000);
    // A split plan keeps its first reservation for the whole chain. Only the active ID
    // is accepted from the caller. An unknown first submission cannot start a chain.
    const resumed = job.resume(undefined, async (first, options, beginTransition) => {
      if (!options.context?.testlevel || !options.context.label) throw new Error(t('asyncJobMissing'));
      const context = options.context;
      const checkOnly = context.real !== true;
      const smartConfig = flags.resume && flags.resolveSmartConfig ? await flags.resolveSmartConfig(checkOnly) : flags.smartConfig;
      if (context.revision && (context.binding !== binding(context, smartConfig) || !requested || flags.check || flags.agent || flags['major-branch-check'] ||
        context.revision !== await revision(!!context.steps))) throw new Error(t('asyncJobMissing'));
      // Refuse before the completion claim, so restoring the configuration can still finish the job.
      // Revision-bound plans already include the configuration in their binding. Resumed
      // real or split steps only report and never complete here.
      if (!drifted && !(context.real || context.stepOnly) && context.config !== undefined && context.config !== config(smartConfig)) {
        throw new Error(t('asyncJobMissing'));
      }
      step = context.steps ? currentSmartStep(context.steps, first) : undefined;
      const id = step?.id ?? first;
      if (requested !== undefined && requested !== id) throw new Error(t('asyncJobMissing'));
      active = id;
      while (performance.now() < deadline) {
        const report = await readDeployStatus(org, id, deadline, flags.resume ? 0 : interval, checkOnly);
        if (!report) break;
        if (report.done && !report.details) throw new Error(t('asyncJobMissing'));
        const success = report.status === 'Succeeded' && report.success;
        if (report.done && success && step?.manifest) {
          if (!stageStep) throw new Error(t('asyncSmartUnsupported'));
          beginTransition();
          active = await step.advance(report, stageStep, file => submitMetadata(smartArgs(file, context.testlevel,
            { targetUsername: username, testClasses: context.testClasses }, false)));
          return { ...report, id: first, status: 'Queued', done: false, success: false };
        }
        if (flags.resume || report.done) return { ...report, id: first, success };
        await delay(Math.min(interval, Math.max(0, deadline - performance.now())));
      }
      throw SfError.create({
        name: 'DeploymentStillRunning',
        message: t('asyncSmartStillRunning', { deployId: id }),
        data: { deployId: id },
      });
    }, async (report, options) => {
      if (report.done && report.status === 'Canceled' && !report.success) canceled = active ?? report.id;
      if (!options.context?.real) await trackSimulation(tracking, report.id, username, true, orgId);
      // A resumed process cannot reconstruct the remaining plan or safely replay real actions.
      if (flags.resume && !options.context?.revision && (options.context?.real || options.context?.stepOnly)) {
        interruptedStep = true;
        return;
      }
      // A validation saved without a fingerprint may complete with different commands.
      // Claim and release it with its exact outcome, so it never runs them or replays.
      if (!options.context?.revision && options.context?.config === undefined) {
        unproven = true;
        return;
      }
      if (step) options.context!.previous = step.previous;
      await complete({ ...report, id: active }, options.context!);
      if (!flags.resume && options.context?.real && report.success) retainSmartForeground(orgId.slice(0, 15), report.id);
    }, flags.resume ? {
      requested,
      // A split plan can submit its next step inside report. Revision-bound
      // plans must retain the original checkout and pipeline for completion.
      readOnly: ({ context }) => {
        drifted = true;
        return !!context && context.steps === undefined && context.revision === undefined;
      },
    } : undefined, () => {
      released = true;
      try { removePlan(); } catch { /* Preserve the definitive completion error. */ }
    });
    let result: Awaited<typeof resumed>;
    try {
      result = await resumed;
    } catch (error) {
      // Completion reports a canceled job like any failure. Once the reservation is
      // released, state the cancellation and the job ID instead. Unreleased errors keep
      // their reconciliation guidance.
      if (canceled && released) throw smartCanceled(canceled, error);
      throw error;
    }
    if (result.done) removePlan();
    if (interruptedStep) throw new Error(result.id + ' ' + result.status + ' - ' + t('asyncSmartStepReleased'));
    if (unproven) throw new Error(result.id + ' ' + result.status + ' - ' + t('asyncJobSkipped') + ' ' + t('asyncJobReleased'));
    return { orgId, deployId: active ?? result.id, deployStatus: result.status, done: result.done,
      success: result.done ? result.success : null, ...('recoveryCommand' in result && { recoveryCommand: result.recoveryCommand }) };
  };
  checkSmartForeground(orgId.slice(0, 15));
  if (flags.resume) return finish(flags['job-id']);

  const plan: SmartPlan = {};
  const options: { context?: SmartContext } = {};
  let submitted: string | undefined;
  let validation: string | undefined;
  try {
    const result = await job.start(options, async claimActions => {
      checkSmartForeground(orgId.slice(0, 15));
      const real = flags.async && !(flags.check || flags.agent || flags['major-branch-check']);
      const before = real ? await revision(false) : undefined;
      plan.claimActions = claimActions;
      const response = await prepare(plan);
      // Smart already completed its no-metadata path. Release the reservation without submitting.
      if (!plan.args && !plan.quickValidation && response?.deployId === null) throw new EmptyPlan(response);
      validation = plan.quickValidation;
      if (validation !== undefined) {
        if (plan.args || flags.check || !plan.context?.real || typeof validation !== 'string' ||
          !/^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(validation)) {
          throw new Error(t('asyncSmartUnsupported'));
        }
      } else if (!plan.args || plan.context?.quick) throw new Error(t('asyncSmartUnsupported'));
      if (!plan.context?.testlevel) throw new Error(t('asyncSmartUnsupported'));
      plan.context.config = config(flags.smartConfig);
      if (flags.async && plan.context.real) {
        if (flags.check || flags.agent || flags['major-branch-check'] || (plan.context.steps && !stageStep)) {
          throw new Error(t('asyncSmartUnsupported'));
        }
        plan.context.revision = await revision(!!plan.context.steps);
        if (!before || before !== plan.context.revision) throw new Error(t('asyncSmartUnsupported'));
        plan.context.quick = !!validation;
        plan.context.binding = binding(plan.context, flags.smartConfig);
      }
      if (validation) await requireQuickValidation(org, validation);
      options.context = flags['skip-post-deploy-actions'] ? { ...plan.context, skipPost: true } : plan.context;
    }, async () => {
      // Use the resolved connection directly. The CLI can redirect quick deploy to its cached org.
      if (validation) return org.getConnection().metadata.deployRecentValidation({
        id: validation, rest: process.env.SF_ORG_METADATA_REST_DEPLOY === 'true',
      });
      return submitMetadata(plan.args!);
    });
    if (!options.context?.real && tracking) {
      await trackSimulation({ ...tracking, connection: () => org.getConnection() }, result.id, username, false, orgId);
    }
    if (flags.async) return { orgId, deployId: result.id, deployStatus: result.status, done: false, success: null };
    submitted = result.id;
  } catch (error) {
    if (error instanceof EmptyPlan) return { ...error.result, done: true, success: true };
    if (!(error instanceof NoSubmission && plan.destructive && !flags.async)) throw error;
  } finally {
    await plan.restore?.();
  }
  // Preserve Smart's destructive-only no-op when the CLI positively confirms no submission.
  if (!submitted) {
    await complete({ id: 'destructiveChangesOnly', success: true, details: { componentSuccesses: [] } }, options.context!);
    return { orgId, deployId: null, deployStatus: null, done: true, success: true };
  }
  return finish(submitted);
}
