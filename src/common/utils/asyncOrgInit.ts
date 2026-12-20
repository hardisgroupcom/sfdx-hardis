import { UncertainReceipt } from './uncertainReceipt.js';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Connection, SfError } from '@salesforce/core';
import type { ActionResult, PrePostCommand } from '../actionsProvider/actionsProvider.js';
import { AsyncJob } from './asyncJob.js';
import { advanceInitPackages, initPackagePins, PackageProgress } from './asyncOrgInitPackages.js';
import type { runSilentCommand } from './silentCommandUtils.js';
import { t } from './i18n.js';
import {
  getOrgInitSteps, logOrgInitSummary, orgInitConnection, OrgInitRunOptions, OrgInitStepResult, resolveOrgInitSteps, runOneStep, runOrgInitSteps,
} from './orgInitUtils.js';
import { checkWaitForOnce, WaitForProgress } from './waitForUtils.js';

// Share the resource with resumable jobs, but keep ordinary action outputs and keys in memory.
// A separate operation prevents --resume from taking over an active foreground run.
export async function runOrgInitToCompletion(resource: string, options: OrgInitRunOptions, conn: Connection,
  root?: string, pause: (ms: number) => Promise<void> = delay) {
  const id = randomUUID();
  const job = new AsyncJob<null>(resource, 'org-init-foreground', value => value === id, root);
  await job.start(null, async () => {}, async () => id);
  let results: OrgInitStepResult[] = [];
  await job.resume(id, async () => {
    try {
      results = await runOrgInitSteps(options, { conn, pause });
      return { id, status: 'Succeeded', done: true, success: true };
    } catch (error) {
      return { id, status: 'Failed', done: true, success: false, error };
    }
  }, async outcome => {
    if ('error' in outcome) throw outcome.error;
  });
  return results;
}

type Plan = { id: string; digest: string; selection: number[] };
type Progress = {
  // The number of completed steps is the index of the next action.
  statuses: OrgInitStepResult['status'][];
  packages?: PackageProgress;
  wait?: WaitForProgress & { index: number };
};

async function advance(steps: PrePostCommand[], options: OrgInitRunOptions, progress: Progress, releaseClaim: () => void,
  run?: typeof runSilentCommand) {
  const { statuses } = progress;
  const step = steps[statuses.length];
  if (!step) return;
  const conn = await orgInitConnection(options).catch((error) => {
    // Connection setup failed before any action could start. Retrying is safe.
    releaseClaim();
    throw error;
  });
  let result: ActionResult = { statusCode: 'success' };
  if (!progress.wait && step.type === 'install-packages') {
    const state = progress.packages ??= { index: 0 };
    const status = await advanceInitPackages(initPackagePins(options), state, options.orgUsername, releaseClaim, conn, run);
    if (status === 'pending') return;
    delete progress.packages;
    if (status === 'failed') result = { statusCode: 'failed', output: 'PackageInstallRequest ERROR' };
    else if (step.waitFor?.length) {
      progress.wait = { index: 0, startedAt: Date.now() };
      return;
    }
  } else if (!progress.wait) {
    result = await runOneStep(step, options, true, { conn });
  }
  if (result.statusCode === 'success' && !result.dryRun && step.waitFor?.length) {
    const wait = progress.wait ??= { index: 0, startedAt: Date.now() };
    const outcome = await checkWaitForOnce(step.waitFor[wait.index], conn, wait, options.orgUsername);
    if (!outcome) return;
    if (outcome.met && wait.index + 1 < step.waitFor.length) {
      progress.wait = { index: wait.index + 1, startedAt: Date.now() };
      return;
    }
    delete progress.wait;
    if (!outcome.met) result = { statusCode: 'failed', output: outcome.message };
  }
  const failed = result.statusCode === 'failed';
  statuses.push(failed && step.allowFailure ? 'warning' : result.statusCode);
  if (failed && !step.allowFailure) {
    while (statuses.length < steps.length) statuses.push('skipped');
    return new SfError(t('orgInitStepFailedStop', { label: step.label, message: result.output || result.skippedReason || '' }));
  }
}

export async function runAsyncOrgInit(resource: string, options: OrgInitRunOptions, resume?: { id?: string },
  root = join(homedir(), '.sfdx-hardis', 'jobs'), run?: typeof runSilentCommand) {
  const job = new AsyncJob<Plan>(resource, 'org-init', (id) => /^[a-f0-9-]{36}$/.test(id), root);
  const all = getOrgInitSteps(options.config).steps;
  const { orgUsername, orgType, phase, config, projectScratchDef } = options;
  const digest = createHash('sha256').update(JSON.stringify([orgUsername, orgType, phase, config, projectScratchDef, all])).digest('hex');
  const file = (id: string) => join(root, `init-${id}.json`);
  if (!resume) {
    const selected = await resolveOrgInitSteps(options);
    if (selected.some(step => step.type === 'install-packages')) initPackagePins(options);
    const selection = selected.map((step) => all.findIndex((item) => item.id === step.id));
    const id = randomUUID();
    const start = await job.start({ id, digest, selection }, async () => {}, async () => {
      writeFileSync(file(id), JSON.stringify({ statuses: [] }), { flag: 'wx', mode: 0o600, flush: true });
      return id;
    });
    resume = { id: start.id };
  }
  return job.resume(resume.id, async (id, plan) => {
    if (id !== plan.id) throw new SfError(t('asyncJobMissing'));
    if (digest !== plan.digest) throw new SfError(t('asyncInitChanged'));
    const stepIds = plan.selection.map((index) => all[index].id);
    const steps = await resolveOrgInitSteps({ ...options, stepIds: options.stepIds ?? stepIds });
    if (JSON.stringify(steps.map((step) => step.id)) !== JSON.stringify(stepIds)) {
      throw new SfError(t('asyncInitStepsChanged'));
    }
    // Claim before any side effect. An interrupted action must be reconciled manually.
    const ready = file(id);
    const running = ready + '.running';
    try {
      renameSync(ready, running);
    } catch {
      throw new SfError(t('asyncInitInterrupted'));
    }
    const progress: Progress = JSON.parse(readFileSync(running, 'utf8'));
    const releaseClaim = () => renameSync(running, ready);
    const failure = await advance(steps, options, progress, releaseClaim, run).catch(error => {
      if (!(error instanceof UncertainReceipt)) throw error;
      error.save(running + '.candidate');
      throw new SfError(t('asyncInitUncertain'));
    });
    const done = progress.statuses.length === steps.length;
    writeFileSync(running, JSON.stringify(progress), { mode: 0o600, flush: true });
    if (!done) releaseClaim();
    const status = failure ? 'Failed' : done ? 'Succeeded' : progress.wait ? 'Waiting' : 'InProgress';
    return { id, status, done, success: done && !failure, steps, progress, failure };
  }, async ({ id, steps, progress, failure }) => {
    rmSync(file(id) + '.running');
    if (steps.length) {
      await logOrgInitSummary(steps.map(({ id, label, type }, index) => ({
        id, label, type: String(type), status: progress.statuses[index],
      })), orgUsername);
    }
    if (failure) throw failure;
  });
}
