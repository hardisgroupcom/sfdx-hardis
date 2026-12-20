import { commandSignal } from './commandSignal.js';
import { SmartStepUncertain } from './asyncJob.js';
import { UncertainReceipt } from './uncertainReceipt.js';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSilentCommand } from './silentCommandUtils.js';
import { t } from './i18n.js';
import { countDeployComponentChanges } from './deployResultSummary.js';

function counts(report: any) {
  const changes = countDeployComponentChanges(report);
  return {
    componentsDeployed: Number(report.numberComponentsDeployed || 0),
    componentsTotal: Number(report.numberComponentsTotal || 0),
    testsRun: Number(report.numberTestsCompleted || 0),
    testsTotal: Number(report.numberTestsTotal || 0),
    componentsCreated: changes.created, componentsUpdated: changes.updated, componentsDeleted: changes.deleted,
    componentsUnchanged: changes.unchanged, componentsChangeTotal: changes.total,
  };
}

export type StepCounts = ReturnType<typeof counts>;

export type SmartSteps = { token: string; hashes: string[] };
export type StageStep = (manifest: string) => Promise<() => unknown>;

function directory(token: string) {
  if (!/^[a-f0-9-]{36}$/.test(token)) throw new Error(t('asyncJobMissing'));
  return join(tmpdir(), 'hardis-smart-plan-' + token);
}

function digest(file: string) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

// Keep the computed manifests in place. Never serialize source, action output or CLI arguments.
export async function checkSmartRevision(clean: boolean) {
  const head = await runSilentCommand('git', ['rev-parse', '--verify', 'HEAD']);
  if (head.status !== 0 || !/^[a-f0-9]{40,64}$/.test(head.stdout.trim())) throw new Error(t('asyncSmartUnsupported'));
  if (clean) {
    const status = await runSilentCommand('git', ['status', '--porcelain']);
    if (status.status !== 0 || status.stdout) throw new Error(t('asyncSmartUnsupported'));
  }
  return head.stdout.trim();
}

export function smartSteps(files: string[]): SmartSteps {
  const token = randomUUID();
  if (!files.length || new Set(files).size !== files.length) throw new Error(t('asyncSmartUnsupported'));
  const hashes = files.map(digest);
  const dir = directory(token);
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, 'paths'), JSON.stringify(files), { mode: 0o600 });
  return { token, hashes };
}

// The initial deployment is step 1. A candidate is only a private hint.
function uncertainStep(receipt: string, transition: number, inFlight = false) {
  const candidate = t(existsSync(receipt + '.candidate') ? 'choiceYes' : 'choiceNo');
  return new SmartStepUncertain(t('asyncSmartStepUnknown', { step: transition + 1, candidate }) + ' ' + t('asyncJobUnknown'), inFlight);
}

// A create-only receipt claims each transition before submission. A missing response
// leaves a permanently uncertain step, never an invitation to submit again.
export function currentSmartStep(steps: SmartSteps, first: string) {
  const dir = directory(steps.token);
  let paths: string;
  try {
    paths = readFileSync(join(dir, 'paths'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error(t('asyncSmartPlanMissing', { token: steps.token }));
  }
  const files: string[] = JSON.parse(paths);
  if (files.length !== steps.hashes.length) throw new Error(t('asyncJobMissing'));
  const ids = [first];
  const previous: StepCounts[] = [];
  while (ids.length <= files.length) {
    const receipt = join(dir, String(ids.length));
    if (!existsSync(receipt)) break;
    let saved, raw;
    try {
      raw = readFileSync(receipt, 'utf8');
      saved = JSON.parse(raw);
    } catch {
      throw uncertainStep(receipt, ids.length, raw === '');
    }
    const { id, totals, parent } = saved ?? {};
    if (parent !== ids.at(-1) || typeof id !== 'string' || !/^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id) ||
      ids.includes(id) || Object.keys(counts({})).some(key => !Number.isSafeInteger(totals?.[key]) || totals[key] < 0)) {
      throw uncertainStep(receipt, ids.length);
    }
    previous.push(totals);
    ids.push(id);
  }
  const index = ids.length - 1;
  const manifest = files[index];
  return {
    id: ids[index], manifest, dir, previous,
    async advance(report: any, stage: StageStep, submit: (file: string) => Promise<string>) {
      if (!manifest || digest(manifest) !== steps.hashes[index]) throw new Error(t('asyncJobMissing'));
      const restore = await stage(manifest);
      try {
        if (digest(manifest) !== steps.hashes[index]) throw new Error(t('asyncJobMissing'));
        const receipt = join(dir, String(index + 1));
        commandSignal.getStore()?.throwIfAborted();
        try {
          writeFileSync(receipt, '', { flag: 'wx', mode: 0o600, flush: true });
        } catch (error) {
          // Another runner may already have a trusted receipt. Never expose the filesystem error.
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            throw Object.assign(new Error(t('asyncJobPending')), { code: 'EEXIST' });
          }
          throw new Error(t('asyncJobMissing'));
        }
        try {
          const id = await submit(manifest);
          if (typeof id !== 'string' || !/^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id) || ids.includes(id)) {
            throw new Error(t('asyncJobUnknown'));
          }
          const saved = JSON.stringify({ id, parent: ids[index], totals: counts(report) });
          writeFileSync(receipt + '.next', saved, { flag: 'wx', mode: 0o600, flush: true });
          renameSync(receipt + '.next', receipt);
          return id;
        } catch (error) {
          if (error instanceof UncertainReceipt) error.save(receipt + '.candidate', value => !ids.includes(value));
          throw uncertainStep(receipt, index + 1);
        }
      } finally {
        await restore();
      }
    },
  };
}
