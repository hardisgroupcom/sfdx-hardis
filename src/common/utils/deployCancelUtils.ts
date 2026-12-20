import { createHash, randomUUID } from 'node:crypto';
import { Global, Org } from '@salesforce/core';
import c from 'chalk';
import * as path from 'path';
import fs from './fsUtils.js';
import { execSfdxJson, uxLog } from './index.js';
import { t } from './i18n.js';

// Written in the working tree, not in the home folder: on some CI executors (GitLab Docker executor),
// the cancellation hook (after_script) runs in a new container where the home folder of the job is lost
export const RUNNING_DEPLOYMENT_SIMULATION_FILE = path.join('.cache', 'sfdx-hardis', 'running-deployment-simulation.json');

// Match @salesforce/plugin-deploy-retrieve DeployCache.getDefaultOptions().ttl.
const DEPLOY_CACHE_TTL = 3 * 24 * 60 * 60 * 1000;
const JOB = /^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;
const ORG = /^00D[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;
const USERNAME = /^[a-zA-Z0-9_][a-zA-Z0-9_.+@-]*$/;

export interface RunningDeploymentSimulation {
  jobId: string;
  targetUsername: string;
  dryRun: boolean;
  startedAt: string;
  orgId?: string;
  owner?: string;
  requiresReceipt?: true;
  cacheOnly?: true;
}

export type CancelDeploymentSimulationStatus =
  | 'cancel-requested'
  | 'canceled'
  | 'nothing-to-cancel'
  | 'already-completed'
  | 'skipped-not-simulation'
  | 'failed';

const COMPLETED_DEPLOYMENT_STATUSES = ['Succeeded', 'SucceededPartial', 'Failed', 'Canceled', 'FinalizingFailed'];

export interface CancelDeploymentSimulationResult {
  status: CancelDeploymentSimulationStatus;
  jobId?: string;
  targetUsername?: string;
  message?: string;
}

// The hook may run in a fresh container. Bind automatic lookup to the same CI job.
function ciOwner(): string | undefined {
  const env = process.env;
  const identity = [
    ['gitlab', env.CI_SERVER_HOST, env.CI_PROJECT_ID, env.CI_JOB_ID],
    ['github', env.GITHUB_REPOSITORY, env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT, env.GITHUB_JOB, env.RUNNER_NAME],
    ['azure', env.SYSTEM_TEAMPROJECTID, env.SYSTEM_JOBID, env.SYSTEM_JOBATTEMPT],
    ['jenkins', env.JENKINS_URL, env.BUILD_TAG],
  ].find(parts => parts.every(Boolean));
  return identity && createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

type SubmitConnection = {
  getUsername(): string | undefined;
  identity(): Promise<{ username: string; organization_id: string; user_id: string }>;
};

export type SimulationTracking = {
  file: string;
  readCache?: typeof readSfDeployCache;
  connection?: () => SubmitConnection;
};

const USER = /^005[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;

function warnReceipt(reasonKey: string) {
  uxLog('warning', null, c.yellow(t('gitlabReceiptUnavailable', { reason: t(reasonKey) })));
}

// The runner operator provisions this directory exclusively for trusted jobs.
function receiptPath(marker: RunningDeploymentSimulation) {
  const { HARDIS_GITLAB_SIMULATION_DIR: dir, CI_PROJECT_DIR: project, CI_SERVER_HOST, CI_PROJECT_ID, CI_JOB_ID } = process.env;
  if (process.platform === 'win32' || !process.getuid) {
    warnReceipt('gitlabReceiptOwnership');
    return;
  }
  if (!dir || !path.isAbsolute(dir) || !project || !CI_SERVER_HOST || !CI_PROJECT_ID || !CI_JOB_ID ||
    !marker.owner || marker.owner !== ciOwner()) {
    warnReceipt('gitlabReceiptConfiguration');
    return;
  }
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700) {
    warnReceipt('gitlabReceiptDirectory');
    return;
  }
  const root = fs.realpathSync(dir);
  for (const workspace of [project, process.cwd()]) {
    const relative = path.relative(fs.realpathSync(workspace), root);
    if (relative !== '..' && !relative.startsWith('..' + path.sep)) {
      warnReceipt('gitlabReceiptLocation');
      return;
    }
  }
  return path.join(root, marker.owner + '-' + marker.jobId + '.json');
}

function markerPath(base: string, orgId: string, jobId: string) {
  return base.replace(/\.json$/, '') + '-' + orgId.slice(0, 15) + '-' + jobId + '.json';
}

function fresh(value: unknown) {
  if (typeof value !== 'string') return false;
  const age = Date.now() - Date.parse(value);
  return age >= 0 && age < DEPLOY_CACHE_TTL && new Date(value).toISOString() === value;
}

function matchesCache(cache: Record<string, any>, jobId: string, username: string) {
  const entry = cache[jobId];
  return entry?.['dry-run'] === true && entry['target-org'] === username &&
    (entry.status === undefined || ['Pending', 'InProgress'].includes(entry.status)) &&
    (entry.timestamp === undefined || fresh(entry.timestamp)) &&
    !Object.keys(cache).some(key => key !== jobId && key.slice(0, 15) === jobId.slice(0, 15));
}

// Only the submitter knows the accepted id. A new entry in a shared cache alone proves no ownership.
export async function trackSimulation(tracking: SimulationTracking | undefined, jobId: string, targetUsername: string,
  done: boolean, orgId: string) {
  if (!tracking || typeof targetUsername !== 'string' || !JOB.test(jobId) || !ORG.test(orgId) || !USERNAME.test(targetUsername)) return;
  const scoped = path.basename(tracking.file) === path.basename(RUNNING_DEPLOYMENT_SIMULATION_FILE);
  const file = scoped ? markerPath(tracking.file, orgId, jobId) : tracking.file;
  try {
    if (done) {
      const current = readRunningDeploymentSimulation(file);
      if (current?.jobId === jobId && current.orgId === orgId.slice(0, 15) &&
        current.targetUsername === targetUsername && current.dryRun === true) fs.unlinkSync(file);
      return;
    }
    const cache = (tracking.readCache ?? readSfDeployCache)();
    const requested = process.env.HARDIS_GITLAB_SIMULATION_DIR !== undefined;
    if (!matchesCache(cache, jobId, targetUsername)) {
      if (requested) warnReceipt('gitlabReceiptCacheMiss');
      return;
    }
    const marker: RunningDeploymentSimulation = {
      jobId, targetUsername, orgId: orgId.slice(0, 15), owner: ciOwner(), dryRun: true, startedAt: new Date().toISOString(),
    };
    fs.ensureDirSync(path.dirname(file));
    if (requested) {
      const timestamp = cache[jobId].timestamp;
      if (!fresh(timestamp) || Date.parse(timestamp) > Date.parse(marker.startedAt)) {
        warnReceipt('gitlabReceiptTimestamp');
        return;
      }
      let reason = 'gitlabReceiptStorage';
      try {
        const proof = scoped && receiptPath(marker);
        if (proof) {
          reason = 'gitlabReceiptConnection';
          const conn = tracking.connection?.();
          const identity = conn?.getUsername() === targetUsername ? await conn.identity() : undefined;
          if (identity?.username === targetUsername && ORG.test(identity.organization_id) &&
            identity.organization_id.slice(0, 15) === marker.orgId && USER.test(identity.user_id)) {
            reason = 'gitlabReceiptWrite';
            const temp = proof + '.' + randomUUID();
            fs.writeFileSync(temp, JSON.stringify({ marker: { ...marker, requiresReceipt: true },
              timestamp, userId: identity.user_id.slice(0, 15) }), { flag: 'wx', mode: 0o600 });
            try {
              fs.linkSync(temp, proof);
              marker.requiresReceipt = true;
            } finally {
              fs.unlinkSync(temp);
            }
          } else warnReceipt(reason);
        }
      } catch (error) {
        warnReceipt(reason);
        // A pre-existing proof may already have been claimed.
        if (marker.requiresReceipt || (error as NodeJS.ErrnoException).code === 'EEXIST') return;
      }
      if (!marker.requiresReceipt) {
        marker.cacheOnly = true;
        warnReceipt('gitlabReceiptOriginalCache');
      }
    }
    const temp = file + '.' + randomUUID();
    fs.writeFileSync(temp, JSON.stringify(marker), { flag: 'wx', mode: 0o600 });
    try {
      fs.linkSync(temp, file);
    } finally {
      fs.unlinkSync(temp);
    }
    // The existing GitLab template checks this path before launching the hook. Never read it as a job.
    if (scoped && process.env.CI_JOB_ID && !fs.existsSync(tracking.file)) fs.writeFileSync(tracking.file, '{}', { flag: 'wx', mode: 0o600 });
  } catch {
    if (process.env.HARDIS_GITLAB_SIMULATION_DIR !== undefined) warnReceipt('gitlabReceiptMarker');
  }
}

// This cache-only watcher has no submitting connection and cannot issue receipts.
export function startDeployJobIdWatcher(
  targetUsername: string | undefined,
  dryRun: boolean,
  options: { cacheFile?: string; outputFile?: string; intervalMs?: number; orgId?: string; jobId?: string } = {}
) {
  const { orgId, jobId } = options;
  const tracking = { file: options.outputFile || RUNNING_DEPLOYMENT_SIMULATION_FILE, readCache: () => readSfDeployCache(options.cacheFile) };
  const poll = () => {
    if (dryRun && targetUsername && orgId && jobId) trackSimulation(tracking, jobId, targetUsername, false, orgId);
  };
  const timer = dryRun && targetUsername && orgId && jobId ? setInterval(poll, options.intervalMs ?? 1000) : undefined;
  timer?.unref();
  poll();
  return {
    stop: async (stopOptions: { removeFile?: boolean } = {}) => {
      clearInterval(timer);
      if (!dryRun || !targetUsername || !orgId || !jobId) return;
      if (stopOptions.removeFile === false) poll();
      else trackSimulation(tracking, jobId, targetUsername, true, orgId);
    },
  };
}

interface CancelOptions {
  cacheFile?: string;
  connect?: (username: string) => Promise<{
    identity(): Promise<{ organization_id: string; username: string; user_id: string }>;
    metadata: {
      checkDeployStatus(id: string, details: boolean): Promise<{ id: string; createdBy: string; checkOnly: boolean; done: boolean; status: string }>;
      cancelDeploy(id: string): Promise<{ id: string; done: boolean }>;
    };
  }>;
  resolveTarget?: typeof resolveTarget;
  file?: string;
  orgId?: string;
  jobId?: string;
  targetUsername?: string;
  debug?: boolean;
  readCache?: typeof readSfDeployCache;
  execSfdxJsonFn?: typeof execSfdxJson;
}

async function resolveTarget(username: string) {
  const org = await Org.create({ aliasOrUsername: username });
  return { orgId: org.getOrgId(), username: org.getUsername() };
}

function selectSimulation(options: CancelOptions) {
  const base = options.file ?? RUNNING_DEPLOYMENT_SIMULATION_FILE;
  const owner = ciOwner();
  if (!owner && !(options.orgId && options.jobId)) return;
  const dir = path.dirname(base);
  const prefix = path.basename(base, '.json') + '-';
  try {
    const candidates: { file: string; record: RunningDeploymentSimulation }[] = [];
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith(prefix) || !name.endsWith('.json')) continue;
      const file = path.join(dir, name);
      const record = readRunningDeploymentSimulation(file);
      if (typeof record?.orgId !== 'string' || record.orgId.length !== 15 || !ORG.test(record.orgId) ||
        typeof record.jobId !== 'string' || !JOB.test(record.jobId) ||
        file !== markerPath(base, record.orgId, record.jobId) || record.owner !== owner ||
        (options.orgId !== undefined && (!ORG.test(options.orgId) || record.orgId !== options.orgId.slice(0, 15))) ||
        (options.jobId !== undefined && record.jobId !== options.jobId) ||
        (options.targetUsername !== undefined && record.targetUsername !== options.targetUsername)) continue;
      candidates.push({ file, record });
    }
    if (candidates.length === 1) return candidates[0];
  } catch {
    // No accessible record.
  }
}

// Only a missing file permits recovery. A broken link, unreadable file or parse error is a refusal.
function cacheState(file: string, marker: RunningDeploymentSimulation, timestamp: string) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    throw error;
  }
  if (!stat.isFile()) return;
  const cache = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (cache?.[marker.jobId]?.timestamp === timestamp && matchesCache(cache, marker.jobId, marker.targetUsername)) return 'matching';
}

async function cancelWithReceipt(options: CancelOptions, file: string, marker: RunningDeploymentSimulation):
Promise<CancelDeploymentSimulationResult> {
  const skip = { status: 'nothing-to-cancel' } as const;
  const proof = receiptPath(marker);
  if (!proof) return skip;
  const { jobId, targetUsername } = marker;
  const readProof = () => {
    const stat = fs.lstatSync(proof);
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) return;
    return fs.readFileSync(proof, 'utf8');
  };
  const saved = readProof();
  if (!saved) return skip;
  const { userId, timestamp, marker: accepted } = JSON.parse(saved);
  if (JSON.stringify(accepted) !== JSON.stringify(marker) || typeof userId !== 'string' ||
    userId.length !== 15 || !USER.test(userId) || !fresh(timestamp) || Date.parse(timestamp) > Date.parse(marker.startedAt)) return skip;
  const cache = options.cacheFile ?? getSfDeployCacheFile();
  const state = cacheState(cache, marker, timestamp);
  if (!state) return skip;
  const conn = options.connect ? await options.connect(targetUsername) :
    (await Org.create({ aliasOrUsername: targetUsername })).getConnection();
  const identity = await conn.identity();
  if (identity.username !== targetUsername || !ORG.test(identity.organization_id) ||
    identity.organization_id.slice(0, 15) !== marker.orgId || !USER.test(identity.user_id) ||
    identity.user_id.slice(0, 15) !== userId) return skip;
  const report = await conn.metadata.checkDeployStatus(jobId, false);
  if (report.id !== jobId || report.checkOnly !== true || !USER.test(report.createdBy) ||
    report.createdBy.slice(0, 15) !== userId) return skip;
  const terminal = report.done === true && COMPLETED_DEPLOYMENT_STATUSES.includes(report.status);
  if (!terminal && (report.done !== false || !['Pending', 'InProgress'].includes(report.status))) return skip;
  const current = selectSimulation(options);
  if (current?.file !== file || JSON.stringify(current.record) !== JSON.stringify(marker) ||
    receiptPath(marker) !== proof || !fresh(timestamp) || !fresh(marker.startedAt) ||
    cacheState(cache, marker, timestamp) !== state || readProof() !== saved) return skip;
  // Atomic no-replace claim on the private volume. Keep it even on transport failure or marker replay.
  fs.linkSync(proof, proof + '.claimed');
  fs.unlinkSync(file);
  if (terminal) return { status: 'already-completed', jobId, targetUsername, message: report.status };
  let acknowledged = false;
  try {
    const response = await conn.metadata.cancelDeploy(jobId);
    acknowledged = response.id === jobId;
  } catch {
    // The request may already have reached Salesforce.
  }
  try {
    const latest = await conn.metadata.checkDeployStatus(jobId, false);
    if (latest.id === jobId && latest.checkOnly === true && latest.createdBy === report.createdBy &&
      latest.done === true && COMPLETED_DEPLOYMENT_STATUSES.includes(latest.status)) {
      if (latest.status === 'Canceled') return { status: 'canceled', jobId, targetUsername };
      return { status: 'already-completed', jobId, targetUsername, message: latest.status };
    }
  } catch {
    // Keep the claim even if the follow-up report fails.
  }
  if (acknowledged) return { status: 'cancel-requested', jobId, targetUsername };
  warnReceipt('gitlabReceiptClaimed');
  return { status: 'failed', jobId, targetUsername };
}

// Never throw from a cleanup hook.
export async function cancelRunningDeploymentSimulation(
  commandThis: any, options: CancelOptions = {}
): Promise<CancelDeploymentSimulationResult> {
  const execFn = options.execSfdxJsonFn || execSfdxJson;
  const selected = selectSimulation(options);
  if (!selected) {
    uxLog('action', commandThis, c.cyan(t('noRunningDeploymentSimulationToCancel')));
    return { status: 'nothing-to-cancel' };
  }
  const { record: running, file } = selected;
  const { jobId, targetUsername } = running;
  if (running.dryRun !== true) {
    uxLog('warning', commandThis, c.yellow(t('deploymentIsNotASimulationNotCancelled', { jobId })));
    return { status: 'skipped-not-simulation', jobId, targetUsername };
  }

  try {
    if (!fresh(running.startedAt) || typeof targetUsername !== 'string' || !USERNAME.test(targetUsername)) {
      return { status: 'nothing-to-cancel' };
    }
    if (running.requiresReceipt || (process.env.HARDIS_GITLAB_SIMULATION_DIR !== undefined && !running.cacheOnly)) {
      try {
        const result = await cancelWithReceipt(options, file, running);
        if (result.status === 'nothing-to-cancel') warnReceipt('gitlabReceiptVerification');
        return result;
      } catch {
        warnReceipt('gitlabReceiptAccess');
        return { status: 'nothing-to-cancel' };
      }
    }
    if (running.cacheOnly) warnReceipt('gitlabReceiptCacheOnly');
    const readCache = options.readCache ?? readSfDeployCache;
    const cache = readCache();
    const timestamp = cache[jobId]?.timestamp;
    if (!fresh(timestamp) || Date.parse(timestamp) > Date.parse(running.startedAt) ||
      !matchesCache(cache, jobId, targetUsername)) return { status: 'nothing-to-cancel' };
    const target = await (options.resolveTarget ?? resolveTarget)(targetUsername);
    if (target.username !== targetUsername || !ORG.test(target.orgId) || target.orgId.slice(0, 15) !== running.orgId) {
      return { status: 'nothing-to-cancel' };
    }
    const status = await getSimulationStatus(jobId, targetUsername, commandThis, execFn, options.debug === true);
    if (!status) return { status: 'nothing-to-cancel' };
    // Another hook may have consumed the marker or the CLI may now resolve a different target.
    const current = selectSimulation(options);
    const latest = readCache();
    if (current?.file !== file || JSON.stringify(current.record) !== JSON.stringify(running) ||
      latest[jobId]?.timestamp !== timestamp || !matchesCache(latest, jobId, targetUsername)) {
      return { status: 'nothing-to-cancel' };
    }
    fs.unlinkSync(file);
    if (COMPLETED_DEPLOYMENT_STATUSES.includes(status)) {
      return { status: 'already-completed', jobId, targetUsername, message: status };
    }
  } catch {
    return { status: 'nothing-to-cancel' };
  }
  uxLog('action', commandThis, c.cyan(t('cancellingDeploymentSimulation', { jobId, username: targetUsername || '-' })));
  const cancelCommand =
    `sf project deploy cancel --job-id ${jobId} --async` + (targetUsername ? ` --target-org ${targetUsername}` : '');
  let message = '';
  let acknowledged = false;
  try {
    const cancelRes = await execFn(cancelCommand, commandThis, {
      fail: false,
      output: false,
      debug: options.debug === true,
    });
    acknowledged = cancelRes?.status === 0;
    if (!acknowledged) message = cancelRes?.message || cancelRes?.name || JSON.stringify(cancelRes);
  } catch (e) {
    message = (e as Error).message;
  }
  // An asynchronous acknowledgement does not establish the final deployment status.
  const completedStatus = await getSimulationStatus(jobId, targetUsername, commandThis, execFn, options.debug === true);
  if (completedStatus === 'Canceled') {
    uxLog('success', commandThis, c.green(t('deploymentSimulationCancelled', { jobId, username: targetUsername || '-' })));
    return { status: 'canceled', jobId, targetUsername };
  }
  if (completedStatus && COMPLETED_DEPLOYMENT_STATUSES.includes(completedStatus)) {
    uxLog('action', commandThis, c.cyan(t('deploymentSimulationAlreadyCompleted', { jobId, status: completedStatus })));
    return { status: 'already-completed', jobId, targetUsername, message: completedStatus };
  }
  if (acknowledged) return { status: 'cancel-requested', jobId, targetUsername };
  uxLog('warning', commandThis, c.yellow(t('unableToCancelDeploymentSimulation', { jobId, message })));
  return { status: 'failed', jobId, targetUsername, message };
}

// Salesforce CLI keeps one entry per deployment it started, keyed by job id, written as soon as the deployment is accepted by the org
export function getSfDeployCacheFile(): string {
  return path.join(Global.SF_DIR, 'deploy-cache.json');
}

export function readSfDeployCache(cacheFile: string = getSfDeployCacheFile()): Record<string, any> {
  try {
    if (!fs.existsSync(cacheFile)) {
      return {};
    }
    const content = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    return content && typeof content === 'object' && !Array.isArray(content) ? content : {};
  } catch {
    // File being written by the Salesforce CLI, or format changed: next poll will try again
    return {};
  }
}

// Returns the id of the deployment that appeared in the Salesforce CLI deploy cache since the "before" snapshot
export function findNewDeployJobId(
  before: Record<string, any>,
  after: Record<string, any>,
  targetUsername: string | undefined,
  dryRun: boolean
): string | null {
  if (!targetUsername || !dryRun) return null;
  const candidates = Object.keys(after).filter(id => !(id in before) &&
    after[id]?.['dry-run'] === true && after[id]['target-org'] === targetUsername);
  return candidates.length === 1 ? candidates[0] : null;
}

export function readRunningDeploymentSimulation(file: string = RUNNING_DEPLOYMENT_SIMULATION_FILE): RunningDeploymentSimulation | null {
  try {
    if (!fs.existsSync(file)) {
      return null;
    }
    const content = JSON.parse(fs.readFileSync(file, 'utf8'));
    return content?.jobId ? (content as RunningDeploymentSimulation) : null;
  } catch {
    return null;
  }
}

// Only an exact check-only report with consistent state can authorize cancellation or cleanup.
async function getSimulationStatus(
  jobId: string,
  targetUsername: string,
  commandThis: any,
  execFn: typeof execSfdxJson,
  debug: boolean
): Promise<string | null> {
  const reportCommand = `sf project deploy report --job-id ${jobId} --target-org ${targetUsername}`;
  try {
    const reportRes = await execFn(reportCommand, commandThis, { fail: false, output: false, debug });
    const report = reportRes?.result;
    if (reportRes?.status !== 0 || report?.id !== jobId || report.checkOnly !== true) return null;
    if (report.done === true && COMPLETED_DEPLOYMENT_STATUSES.includes(report.status)) return report.status;
    if (report.done === false && ['Pending', 'InProgress'].includes(report.status)) return report.status;
    return null;
  } catch {
    return null;
  }
}
