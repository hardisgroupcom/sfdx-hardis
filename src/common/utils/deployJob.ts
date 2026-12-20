import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { ExecCommandRetryOptions } from './index.js';
import type { Org } from '@salesforce/core';
import { DEPLOY_JOB_ID, matchesDeployTarget, readSfDeployCache, getSfDeployCacheFile, RUNNING_DEPLOYMENT_SIMULATION_FILE } from './deployCancelUtils.js';
import { restoreLeftoverReplacementFiles } from '../replacementRules/engine/fileBackup.js';
import { buildCmdCommand, runSilentCommand } from './silentCommandUtils.js';
import { findSfExecutable } from './whichUtils.js';

const terminalStatuses = ['Succeeded', 'Failed', 'Canceled', 'SucceededPartial', 'FinalizingFailed'];
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

// Keep one owner through every split step and its post-actions. A killed process
// leaves its reservation for inspection. Age alone cannot prove a job stopped.
export async function reserveOrg(org: Pick<Org, 'getOrgId' | 'getConnection'>, root = join(homedir(), '.sfdx-hardis', 'deployments')) {
  const orgId = org.getOrgId();
  if (!orgId) throw new Error('Missing deployment org');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const path = join(root, digest(orgId.slice(0, 15)));
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    // Only explicit --async has no foreground owner left to run completion hooks.
    const id = readdirSync(path).find(file => DEPLOY_JOB_ID.test(file));
    const report = id && await org.getConnection().metadata.checkDeployStatus(id, false);
    if (!report || report.id !== id || report.done !== true || !terminalStatuses.includes(report.status)) throw new Error('Check the reserved deployment before retrying: ' + path);
    // Only the caller that removed this exact receipt may release its directory.
    unlinkSync(join(path, id!));
    rmdirSync(path);
    mkdirSync(path, { mode: 0o700 });
  }
  let pending = false;
  let released = false;
  return {
    record(id: string) {
      pending = true;
      writeFileSync(join(path, 'job'), id, { mode: 0o600 });
    },
    complete() { pending = false; },
    detach(id: string) { renameSync(join(path, 'job'), join(path, id)); },
    [Symbol.dispose]() {
      if (!pending && !released) {
        rmSync(path, { recursive: true });
        released = true;
      }
    },
  };
}

// Source files belong to the checkout, not the org. Serialize only packaging,
// including temporary rewrites. A failed restore deliberately leaves the lock.
export async function withDeploySources<T>(submit: () => Promise<T>, restore?: () => Promise<void>) {
  const dir = join(process.cwd(), '.cache', 'sfdx-hardis');
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, 'packaging');
  const deadline = Date.now() + 20 * 60_000;
  for (;;) {
    try {
      mkdirSync(lock, { mode: 0o700 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      let stopped = false;
      try {
        const owner = JSON.parse(readFileSync(join(lock, 'owner.json'), 'utf8'));
        if (owner.host === hostname() && Number.isSafeInteger(owner.pid) && owner.pid > 0) process.kill(owner.pid, 0);
      } catch (cause) {
        stopped = (cause as NodeJS.ErrnoException).code === 'ESRCH';
      }
      if (stopped || Date.now() >= deadline) {
        throw new Error('Verify the owner and all packaging children have stopped before clearing ' + lock + '. Preserve source backups.');
      }
      await delay(250);
    }
  }
  try {
    writeFileSync(join(lock, 'owner.json'), JSON.stringify({ host: hostname(), pid: process.pid }), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    // No source files have been touched yet. A partial owner file cannot identify us.
    rmSync(lock, { recursive: true });
    throw error;
  }
  // A previous owner may have been stopped during a file write. Only recover under the checkout lock.
  restoreLeftoverReplacementFiles();
  try {
    return await submit();
  } finally {
    await restore?.();
    rmSync(lock, { recursive: true });
  }
}

export type Reservation = Awaited<ReturnType<typeof reserveOrg>>;

type Deployment = {
  username: string;
  check: boolean;
  wait: number;
  reservation: Reservation;
  prepare?: () => Promise<void>;
  submit: () => Promise<any>;
  restore?: () => Promise<void>;
  reportArgs?: string[];
  track?: boolean;
  retry?: ExecCommandRetryOptions;
  simulation?: boolean;
  detached?: boolean;
  progress: (message: string) => void;
};

// Only errors raised before deploy.start() are safe to release. CLI failures
// after upload (including cache writes) may have no job ID.
export function localRejection(error: any, expectedName?: string) {
  try {
    const body = JSON.parse(error.stdout);
    if (expectedName && body.name !== expectedName) return false;
    if (!Number.isInteger(body.status) || body.status <= 0 || body.status !== error.code || body.result || body.id || body.jobId || body.deployId ||
      /0Af[a-zA-Z0-9]{12}/.test(error.stdout)) return false;
    return ['NothingToDeploy', 'SourceConflictError'].includes(body.name) ||
      (body.status === 2 && /^Parsing --(manifest|source-dir|metadata-dir|api-version)\s/.test(body.message));
  } catch {
    return false;
  }
}

export class QuickRejected extends Error {}
class DeploymentFailed extends Error {}

// Only Smart can switch to a full deployment. Standalone Quick must still fail.
export async function trySmartQuickDeploy(job: Deployment, run = runSilentCommand) {
  try {
    return await deployJob(job, run);
  } catch (error) {
    if (error instanceof QuickRejected || error instanceof DeploymentFailed) return null;
    throw error;
  }
}

export async function deployJob(job: Deployment, run = runSilentCommand, attempt = 1): Promise<any> {
  const { username, check, reservation, progress } = job;
  if (!username || !Number.isFinite(job.wait) || job.wait <= 0) throw new Error('Invalid deployment target or timeout');
  const track = job.track && !check;
  const args = ['project', 'deploy', ...(track ? ['resume'] : ['report', '--target-org', username])];
  const reportArgs = job.reportArgs ?? [];
  const sf = findSfExecutable();
  // Check polling arguments before starting a deployment we could not follow.
  if (!job.detached) buildCmdCommand(sf, [...args, ...reportArgs]);
  const receipt = await withDeploySources(async () => {
    await job.prepare?.();
    reservation.record('submitting');
    let submitted;
    try {
      submitted = await job.submit();
    } catch (error) {
      if (error instanceof QuickRejected || localRejection(error)) reservation.complete();
      throw error;
    }
    const id = submitted.result?.id;
    if (submitted.status === 0 && !id && submitted.result?.status === 'Nothing to deploy') return submitted;
    if (submitted.status !== 0 || typeof id !== 'string' || !DEPLOY_JOB_ID.test(id)) {
      throw new Error('Deployment submission unconfirmed. Check Deployment Status before retrying.');
    }
    reservation.record(id);
    progress('sf project deploy report --job-id ' + id + ' --target-org ' + username);
    if (job.simulation) {
      writeFileSync(RUNNING_DEPLOYMENT_SIMULATION_FILE + '.' + id, JSON.stringify({
        jobId: id, targetUsername: username, dryRun: true, startedAt: new Date().toISOString(),
      }), { flag: 'wx', mode: 0o600 });
    }
    return submitted;
  }, job.restore);
  const id = receipt.result.id;
  if (!id || job.detached) {
    if (id) reservation.detach(id);
    else reservation.complete();
    return receipt;
  }

  // Report prefers its cached org to --target-org. Resume needs the cache to
  // update source tracking and forces dry-run off, so never resume a check.
  const deadline = Date.now() + job.wait * 60_000;
  args.push('--job-id', id, '--json', ...reportArgs, '--wait', String(track ? job.wait : 1));
  while (Date.now() < deadline) {
    let cache: Record<string, any> = {};
    try {
      cache = JSON.parse(readFileSync(getSfDeployCacheFile(), 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (!matchesDeployTarget(cache, id, username, track)) {
      throw new Error('Cannot verify deployment target for ' + id);
    }
    const response = await run(sf, args,
      { timeoutMs: Math.max(1, deadline - Date.now() + 30000), maxBuffer: 100000000 });
    let envelope;
    try { envelope = JSON.parse(response.stdout); } catch { /* Handle missing reports below. */ }
    const result = envelope?.result;
    if (result?.id !== id || result.checkOnly !== check || typeof result.done !== 'boolean') {
      throw Object.assign(new Error('Cannot confirm deployment ' + id), { code: response.status || 1 });
    }
    progress(id + ' ' + result.status);
    if (result.done && terminalStatuses.includes(result.status)) {
      if (job.simulation) rmSync(RUNNING_DEPLOYMENT_SIMULATION_FILE + '.' + id, { force: true });
      reservation.complete();
      const confirmed = response.status === 0 && envelope.status === 0;
      if (confirmed && result.status === 'Succeeded' && result.success === true) return envelope;
      const retry = job.retry;
      const output = response.stdout + response.stderr;
      const failed = result.status === 'Failed' && result.success === false;
      if (failed && retry && attempt <= (retry.retryMaxAttempts || 1) &&
        (!retry.retryStringConstraint || output.includes(retry.retryStringConstraint)) && (!retry.retryIf || retry.retryIf(output))) {
        progress('Retrying after failed deployment ' + id);
        if (retry.retryDelay) await delay(retry.retryDelay * 1000);
        return deployJob(job, run, attempt + 1);
      }
      const Failure = failed && confirmed ? DeploymentFailed : Error;
      throw Object.assign(new Failure(id + ' ' + result.status), { code: response.status || 1, stdout: response.stdout, stderr: response.stderr });
    }
    if (result.done || response.status || envelope.status) throw new Error('Cannot confirm deployment ' + id);
    if (track) break;
    await delay(Math.max(0, Math.min(1000, deadline - Date.now())));
  }
  throw Object.assign(new Error('Deployment still running: ' + id), { code: 69, data: { deployId: id } });
}

function recentValidation(username: string) {
  const entries = Object.entries(readSfDeployCache()).filter(([, entry]) =>
    entry?.['target-org'] === username && entry['dry-run'] === true);
  return entries.sort(([, a], [, b]) => String(b.timestamp).localeCompare(String(a.timestamp)))[0]?.[0];
}

// A Quick Deploy uses the resolved connection. The CLI otherwise prefers the
// validation cache's org, even when a different --target-org was supplied.
export function quickValidationId(username: string, requested?: string, latest = false) {
  const validation = latest ? recentValidation(username) : requested;
  if (!validation || !DEPLOY_JOB_ID.test(validation)) throw new Error('Missing validation ID');
  return validation;
}

export async function quickSubmission(metadata: any, validation: string) {
  try {
    const id = await metadata.deployRecentValidation({ id: validation, rest: process.env.SF_ORG_METADATA_REST_DEPLOY === 'true' });
    return { status: 0, result: { id, done: false, status: 'Queued' } };
  } catch (error: any) {
    // jsforce exposes the SOAP fault code as errorCode. Generic server faults and
    // transport errors do not establish whether Salesforce accepted the job.
    const code = String(error.errorCode ?? error.faultcode ?? '').split(':').pop();
    if (code && ['INVALID_CROSS_REFERENCE_KEY', 'INVALID_ID_FIELD', 'INVALID_OPERATION'].includes(code)) {
      throw new QuickRejected('Salesforce rejected validation ' + validation);
    }
    throw error;
  }
}
