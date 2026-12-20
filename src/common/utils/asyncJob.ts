import { UncertainReceipt } from './uncertainReceipt.js';
import { createHash, randomUUID } from 'node:crypto';
import fs, { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { runSilentCommand } from './silentCommandUtils.js';
import { commandSignal } from './asyncCommand.js';
import { t } from './i18n.js';
import { redactCommandOutput } from './secretMaskingUtils.js';

type Report = { id: string; status: string; done: boolean; success: boolean };

// Only submitters with proof that no remote job was accepted may signal this.
export class NoSubmission extends Error {}

// A local-only workflow finished all its actions without needing submission.
export class CompletedPreparation extends Error {}

// A split deployment can lose a later receipt even after the first job was recorded.
export class SmartStepUncertain extends Error {
  readonly #inFlight: boolean;
  constructor(message: string, inFlight: boolean) {
    super(message);
    this.#inFlight = inFlight;
  }
  get inFlight() {
    return this.#inFlight;
  }
}

// Only a settled local gate may mark its own rejection. An arbitrary hook error
// (including a timeout after sending a request) is not evidence of that.
const definitiveFailures = new WeakSet<Error>();
export function definitiveCompletionFailure<T extends Error>(error: T): T {
  definitiveFailures.add(error);
  return error;
}

// Operation keys can contain credentials or setup data. Persist only known labels.
const labels = ['start', 'validate', 'quick', 'smart', 'org-init', 'org-init-foreground', 'package:install', 'scratch:create-only', 'scratch:create'];
function operationLabel(operation: string): string | undefined {
  if (!operation.startsWith('[')) return labels.includes(operation) ? operation : undefined;
  const [kind, command] = JSON.parse(operation);
  if (kind === 'deploy' && ['start', 'validate', 'quick'].includes(command)) return command;
  if (kind === 'deploy:smart') return 'smart';
  if (kind === 'scratch:create') return kind;
  return undefined;
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

// A shared CI volume can contain another runner's identical hostname and PID.
// Compare boot and PID namespace where available. Never expire a lease by age.
async function readOwner() {
  let scope: string | undefined;
  if (process.platform === 'linux') {
    try {
      scope = digest(readFileSync('/proc/sys/kernel/random/boot_id', 'utf8') + fs.readlinkSync('/proc/self/ns/pid'));
    } catch { /* No proof of a shared PID namespace. */ }
  } else if (process.platform === 'darwin') {
    const boot = await runSilentCommand('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid']);
    if (boot.status === 0 && boot.stdout) scope = digest(boot.stdout);
  } else if (process.platform === 'win32' && process.env.SystemRoot) {
    const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const boot = await runSilentCommand(powershell, ['-NoProfile', '-NonInteractive', '-Command',
      '(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().Ticks'], { timeoutMs: 5000 });
    if (boot.status === 0 && /^\d+$/.test(boot.stdout.trim())) scope = digest(hostname() + boot.stdout.trim());
  }
  return { host: digest(hostname()), scope, pid: process.pid, started: Date.now() - Math.round(process.uptime() * 1000) };
}

type Owner = Awaited<ReturnType<typeof readOwner>>;
type Reservation = Owner & { token: string; operation: string; project: string; label?: string };
let currentOwner: Promise<Owner> | undefined;
function owner() {
  return currentOwner ??= readOwner();
}

function liveness(saved: Owner, local: Owner) {
  if (!saved || !local.scope || saved.scope !== local.scope || saved.host !== local.host ||
    !Number.isSafeInteger(saved.pid) || saved.pid < 1 || saved.pid > 0x7fffffff) return 'unknown';
  // A reused PID is not authority to take over. Flag a conflicting start for review.
  if (saved.pid === local.pid && saved.started !== local.started) return 'unknown';
  try {
    process.kill(saved.pid, 0);
    return 'alive';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM') return 'alive';
    return code === 'ESRCH' ? 'dead' : 'unknown';
  }
}

// Publish a complete file only if no writer won the race. A crash never exposes half a job id.
function publish(file: string, value: string) {
  const temp = file + '.' + randomUUID();
  writeFileSync(temp, value, { mode: 0o600, flush: true });
  try {
    linkSync(temp, file);
  } finally {
    // A successful link is authoritative. Generation cleanup also removes temporary names.
    try { rmSync(temp); } catch { /* Preserve the link outcome. */ }
  }
}

export class AsyncJob<Options> {
  private readonly pending: string;
  private submittedToken?: string;

  public constructor(resource: string, private readonly operation: string,
    private readonly validateId: (id: string) => boolean, root = join(homedir(), '.sfdx-hardis', 'jobs')) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    this.pending = join(root, digest(resource));
  }

  public async start(options: Options, prepare: (claimActions?: () => void) => Promise<void>, submit: () => Promise<string>) {
    const project = await this.project();
    const token = randomUUID();
    const staging = this.pending + '.' + token;
    mkdirSync(staging, { mode: 0o700 });
    let local: Owner;
    try {
      mkdirSync(join(staging, token));
      writeFileSync(join(staging, token, 'preparing'), '', { mode: 0o600, flush: true });
      local = await owner();
      writeFileSync(join(staging, 'state.json'), JSON.stringify({
        token, operation: digest(this.operation), label: operationLabel(this.operation), project, ...local,
      }), { mode: 0o600, flush: true });
      // A nonempty directory cannot replace another nonempty directory, even across processes.
      try {
        renameSync(staging, this.pending);
      } catch (error) {
        if (!existsSync(this.pending)) throw error;
        const state = this.state();
        await this.inspect(state, local, project);
        // Only an abandoned preparation can reach here. Compete for the slot anew.
        renameSync(staging, this.pending);
      }
    } catch (error) {
      rmSync(staging, { recursive: true });
      if (['ENOTEMPTY', 'EEXIST', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '') && existsSync(this.pending)) {
        throw new Error(t('asyncJobPending'));
      }
      throw error;
    }
    const dir = join(this.pending, token);
    let claimed = false;
    try {
      commandSignal.getStore()?.throwIfAborted();
      await prepare(() => {
        if (claimed) return;
        commandSignal.getStore()?.throwIfAborted();
        // Only 'preparing' can be reaped after owner death. Atomically leave
        // that phase before the first action, even when no job ID will exist.
        renameSync(join(dir, 'preparing'), join(dir, 'actions'));
        claimed = true;
      });
      commandSignal.getStore()?.throwIfAborted();
      // Preparation can select tests or resolve a plan. Commit that exact snapshot before
      // submission, so recovery never falls back to the caller's next set of flags.
      publish(join(dir, 'options.json'), JSON.stringify(options));
      rmSync(join(dir, claimed ? 'actions' : 'preparing'));
    } catch (error) {
      if (claimed && !(error instanceof CompletedPreparation)) {
        try { renameSync(join(dir, 'actions'), join(dir, 'uncertain')); } catch { /* The actions claim still blocks replay. */ }
        const detail = error instanceof Error ? redactCommandOutput(error.message) + '\n' : '';
        throw new Error(detail + this.reconcile(token).message, { cause: error });
      }
      await this.release(token, local);
      throw error;
    }
    let returned = false;
    try {
      const submitted = await submit();
      returned = true;
      const id = this.jobId(submitted);
      publish(join(dir, 'job'), id);
      this.submittedToken = token;
      return { id, status: 'Queued', done: false };
    } catch (error) {
      if (!returned && error instanceof NoSubmission) {
        await this.release(token, local);
        throw error;
      }
      // Keep the reservation even if the child died before returning an id.
      writeFileSync(join(dir, 'unknown'), '');
      if (error instanceof UncertainReceipt) error.save(join(dir, 'candidate'), this.validateId);
      throw new Error(t('asyncJobUnknown'));
    }
  }

  public async resume<T extends Report>(requested: string | undefined, report: (id: string, options: Options, beginTransition: () => void) => Promise<T>,
    complete: (result: T, options: Options) => Promise<void>,
    smartRecovery?: { requested?: string; readOnly: (options: Options) => boolean },
    onDefinitiveFailureReleased?: () => void) {
    const state = this.state();
    const { token, operation, project } = state;
    const changed = project !== await this.project();
    const label = operationLabel(this.operation);
    if (operation !== digest(this.operation)) throw this.reconcile(token);
    const dir = join(this.pending, token);
    const job = join(dir, 'job');
    // Only an explicit Smart resume can opt into status reads after drift.
    // Never inspect an abandoned preparation as a recoverable deployment.
    if (changed && label !== 'start' && label !== 'validate' && label !== 'quick' &&
      (label !== 'smart' || !smartRecovery || !existsSync(job))) {
      throw this.reconcile(token);
    }
    const snapshot = join(dir, 'options.json');
    const local = await owner();
    if (await this.inspect(state, local)) throw new Error(t('asyncJobMissing'));
    const options: Options = JSON.parse(readFileSync(snapshot, 'utf8'));
    if (changed && label === 'smart') {
      if (!smartRecovery?.readOnly(options)) throw this.reconcile(token);
      requested = smartRecovery.requested;
    }
    // Only the submitter can bind a job to this generation. A successful report
    // for a supplied ID (even a private candidate) cannot establish that link.
    if (!existsSync(job)) throw this.reconcile(token);
    const id = this.jobId(readFileSync(job, 'utf8'));
    // A foreground invocation passes its own ID straight back after submit.
    // Only a separate invocation can consent to reconciliation after drift.
    if (changed && requested && this.submittedToken === token) throw this.reconcile(token);
    if (requested !== undefined && requested !== id) throw new Error(t('asyncJobMissing'));
    // Concurrent observers hold the same private file open across the report.
    // Its handle survives unlink and cannot follow the slot to a new generation.
    const witness = fs.openSync(join(dir, 'completion'), 'a+', 0o600);
    try {
      const signal = commandSignal.getStore();
      signal?.throwIfAborted();
      // Stop waiting without allowing a late report to claim completion.
      let interrupt: () => void;
      const interrupted = new Promise<never>((_, reject) => {
        interrupt = () => reject(signal?.reason);
        signal?.addEventListener('abort', interrupt, { once: true });
      });
      let result: T;
      try {
        // A split report can become a writer. Once staging starts, wait for
        // restoration and any submission receipt before unwinding the command.
        const beginTransition = () => {
          signal?.throwIfAborted();
          signal?.removeEventListener('abort', interrupt);
        };
        result = await Promise.race([report(id, options, beginTransition), interrupted]);
      } catch (error) {
        if (!(error instanceof SmartStepUncertain)) throw error;
        // An empty receipt alone may belong to a live submitter. It already blocks replay.
        if (!error.inFlight) {
          try {
            publish(join(dir, 'uncertain'), '');
          } catch {
            // Another observer may have sealed this generation. Never expose filesystem errors.
          }
        }
        throw new Error(error.message + ' ' + this.reconcile(token).message);
      } finally {
        signal?.removeEventListener('abort', interrupt!);
      }
      if (result.id !== id || typeof result.status !== 'string' || typeof result.success !== 'boolean' || typeof result.done !== 'boolean') {
        throw new Error(t('asyncJobMissing'));
      }
      const outcome = { id, status: result.status, done: result.done, success: result.success };
      if (!result.done) return outcome;
      const proof = digest(JSON.stringify([token, outcome]));
      // A synchronous wait can span a checkout change. The ID passed internally
      // by start is not an operator request to abandon the original completion.
      if (!changed && (label === 'start' || label === 'validate' || label === 'quick' || label === 'smart') && project !== await this.project()) {
        throw this.reconcile(token);
      }
      if (changed && !['Succeeded', 'Failed', 'Canceled', 'SucceededPartial', 'FinalizingFailed'].includes(result.status)) {
        throw this.reconcile(token);
      }
      // A bare --resume may observe remote status, but the local lifecycle stays
      // pending until the operator explicitly identifies the job to reconcile.
      if (changed && !requested) {
        return { id, done: false, success: false, status: result.status,
          recoveryCommand: 'sf hardis:project:deploy:' + label + ' --resume --job-id ' + id };
      }
      signal?.throwIfAborted();
      // Only the winner may run side effects. A late observer cannot claim a newer attempt.
      try {
        publish(join(dir, 'completing'), JSON.stringify(local));
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'EEXIST' || code === 'ENOENT') {
          const remote = id + ' ' + outcome.status + ' - ';
          if (readFileSync(witness, 'utf8') === proof) throw new Error(remote + t('asyncJobReleased'));
          if (existsSync(join(dir, 'uncertain'))) throw this.reconcile(token);
          throw new Error(remote + t(code === 'EEXIST' ? 'asyncJobClaimed' : 'asyncJobUnverified'));
        }
        throw error;
      }
      if (changed) {
        await this.release(token, local, true);
        // Do not signal CI success when local coverage and hooks were skipped.
        throw new Error(id + ' ' + result.status + ' - ' + t('asyncJobSkipped') + ' ' + t('asyncJobReleased'));
      }
      try {
        await complete(result, options);
      } catch (error) {
        // A failed signup can be retried. An active org whose local setup threw
        // must remain reserved even after the completing process exits.
        const deployment = ['start', 'validate', 'quick', 'smart'].includes(label ?? '');
        const settled = deployment && error instanceof Error && definitiveFailures.has(error);
        if (!settled && (outcome.success || deployment)) {
          // The completing claim already blocks replay. A storage fault must not hide the hook
          // error, and its message can contain a private path, so report only its code.
          let storage = '';
          try {
            publish(join(dir, 'uncertain'), '');
          } catch (fault) {
            const code = String((fault as NodeJS.ErrnoException)?.code ?? '');
            storage = (/^E[A-Z0-9]{1,15}$/.test(code) ? code : 'EUNKNOWN') + '\n';
          }
          const detail = error instanceof Error && deployment
            ? redactCommandOutput(error.message) + '\n' : '';
          throw new Error(detail + storage + this.reconcile(token).message, { cause: error });
        }
        await this.release(token, local, true);
        if (settled) onDefinitiveFailureReleased?.();
        throw error;
      }
      await this.release(token, local, true);
      // A skipped or rejected callback also releases the slot. Only normal return
      // followed by successful release proves that this callback ended elsewhere.
      try { fs.writeSync(witness, proof); } catch { /* Observers must verify independently. */ }
      return outcome;
    } finally {
      fs.closeSync(witness);
    }
  }

  // A trusted CI job may restore the private reservation at a different checkout path
  // within the same pipeline. Only accept the same project, run and clean Git revision.
  private async project() {
    const git = await runSilentCommand('git', ['rev-parse', 'HEAD', '--abbrev-ref', 'HEAD']);
    const env = process.env;
    const pipeline = [
      ['github', env.GITHUB_REPOSITORY_ID, env.GITHUB_RUN_ID, env.GITHUB_REF],
      ['gitlab', env.CI_PROJECT_ID, env.CI_PIPELINE_ID, env.CI_COMMIT_REF_NAME],
      ['azure', env.BUILD_REPOSITORY_ID, env.BUILD_BUILDID, env.BUILD_SOURCEBRANCH],
    ].find(parts => parts.every(Boolean));
    if (pipeline && git.status === 0) {
      const status = await runSilentCommand('git', ['-c', 'core.fsmonitor=false', 'status', '--porcelain']);
      if (status.status === 0 && status.stdout === '') return digest(JSON.stringify([pipeline, git.stdout]));
    }
    return digest(JSON.stringify([pipeline, process.cwd(), git.status === 0 ? git.stdout : null]));
  }

  private jobId(value: unknown): string {
    if (typeof value !== 'string' || !this.validateId(value)) throw new Error(t('asyncJobUnknown'));
    return value;
  }

  private state(): Reservation {
    const file = join(this.pending, 'state.json');
    if (!existsSync(file)) throw new Error(t('asyncJobMissing'));
    const state = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof state?.token !== 'string' || !/^[a-f0-9-]{36}$/.test(state.token)) throw new Error(t('asyncJobMissing'));
    return state;
  }

  private reconcile(token: string) {
    const file = join(this.pending, token, 'job');
    let identity = '';
    try {
      const state = this.state();
      if (state.token === token) {
        const id = existsSync(file) ? readFileSync(file, 'utf8') : '';
        const label = state.operation === digest(this.operation) ? operationLabel(this.operation) : state.label;
        if (label && labels.includes(label)) identity += label + ' ';
        if (/^[A-Za-z0-9-]{1,36}$/.test(id)) {
          identity += id + ' ';
          if ((label === 'start' || label === 'validate') && !existsSync(join(this.pending, token, 'completing'))) {
            identity += '\nsf hardis:project:deploy:' + label + ' --resume --job-id ' + id + '\n';
          }
        }
      }
    } catch { /* Preserve the original generation's recovery instructions. */ }
    return new Error(identity + t('asyncJobReconcile', { pending: this.pending, token }));
  }

  private async inspect(state: Reservation, local: Owner, startingProject?: string) {
    const { token } = state;
    const dir = join(this.pending, token);
    // Probe BEFORE reading the directory. A live submitter may publish options and
    // exit between the two checks. A stale negative snapshot must never free a job.
    const status = liveness(state, local);
    const files = readdirSync(dir);
    if (files.includes('uncertain')) throw this.reconcile(token);
    if (files.includes('finished') && !files.includes('releasing')) {
      await this.release(token, local);
      throw new Error(t('asyncJobReleased'));
    }
    if (files.includes('completing') || files.includes('releasing')) {
      const claim = files.includes('releasing') ? 'releasing' : 'completing';
      let claimant: Owner;
      try {
        claimant = JSON.parse(readFileSync(join(dir, claim), 'utf8'));
      } catch {
        throw this.reconcile(token);
      }
      if (liveness(claimant, local) === 'alive') throw new Error(t('asyncJobPending'));
      throw this.reconcile(token);
    }
    if (!files.includes('job') && !files.includes('unknown')) {
      if (status === 'alive') throw new Error(t('asyncJobPending'));
      if (status !== 'dead') throw this.reconcile(token);
      if (files.includes('actions')) throw this.reconcile(token);
      if (files.includes('preparing')) {
        await this.release(token, local);
        return true;
      }
    }
    if (!files.includes('options.json')) throw this.reconcile(token);
    if (startingProject) {
      if (state.operation !== digest(this.operation) || this.operation === 'org-init-foreground' || state.project !== startingProject) {
        throw this.reconcile(token);
      }
      if (!files.includes('job')) throw new Error(t('asyncJobUnknown'));
      const id = this.jobId(readFileSync(join(dir, 'job'), 'utf8'));
      throw new Error(t('asyncJobPending') + ' ' + (operationLabel(this.operation) ?? '') + ' ' + id);
    }
    return false;
  }

  private async release(token: string, local: Owner, completed = false) {
    // Claim inside THIS generation. Two observers of a dead preparer must never
    // both rename the parent, which might already belong to another submission.
    const claim = join(this.pending, token, 'releasing');
    try {
      publish(claim, JSON.stringify(local));
      if (completed) publish(join(this.pending, token, 'finished'), '');
    } catch (error) {
      if (['EEXIST', 'ENOENT'].includes((error as NodeJS.ErrnoException).code ?? '')) throw new Error(t('asyncJobPending'));
      throw this.reconcile(token);
    }
    // Keep released generations distinct from unpublished staging directories.
    const finished = this.pending + '.released.' + token;
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(this.pending, finished);
        break;
      } catch (error) {
        if (attempt >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) {
          rmSync(claim);
          throw this.reconcile(token);
        }
        await delay(25 * 2 ** attempt);
      }
    }
    try {
      await fs.promises.rm(finished, { recursive: true, maxRetries: 4 });
    } catch {
      // Retry only our detached generation. A new submission may already own pending.
      try {
        await fs.promises.rm(finished, { recursive: true, maxRetries: 4, force: true });
      } catch {
        // The filesystem error can contain a private path. Never reattach or replay.
        throw Object.assign(new Error(t('asyncJobCleanupFailed')), { name: 'AsyncJobCleanupError' });
      }
    }
  }
}
