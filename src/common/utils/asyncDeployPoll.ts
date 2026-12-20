import { commandSignal } from './asyncCommand.js';
import type { Org } from '@salesforce/core';
import { setTimeout as delay } from 'node:timers/promises';
import { t } from './i18n.js';
import { retryAfterMs } from './adaptiveBatch.js';

// A disconnect or gateway timeout can leave the previous read running remotely.
// Only retry pre-connect failures or an explicit refusal. jsforce SOAP errors
// can lose both HTTP status and headers, so never infer a refusal from prose.
export function deployReadPause(error: unknown, interval: number): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const { code, errorCode, name, message, statusCode, cause } = error as Record<string, unknown>;
  const fields = [code, errorCode, name, message, (cause as NodeJS.ErrnoException)?.code];
  if (fields.some(value => typeof value === 'string' && /\bINVALID_(?:SESSION_ID|CROSS_REFERENCE_KEY)\b/i.test(value))) return undefined;
  if (statusCode !== undefined) {
    if (![429, 503].includes(Number(statusCode))) return undefined;
  } else if (!fields.some(value => value === 'EAI_AGAIN' || value === 'UND_ERR_CONNECT_TIMEOUT')) {
    return undefined;
  }
  const requested = retryAfterMs(error);
  // Round up past the minimum even when a platform timer fires slightly early.
  return requested === null ? interval : Math.max(interval, Math.ceil(requested) + 1);
}

type Target = Pick<Org, 'getConnection'>;

export async function readDeployStatus(org: Target, id: string, deadline: number, interval: number, checkOnly = true) {
  // Resume gets one detailed snapshot. Foreground waits need test and component data only at completion.
  const report = await readSnapshot(org, id, deadline, interval, !interval);
  if (!report) return undefined;
  if (report.id !== id || report.checkOnly !== checkOnly || typeof report.done !== 'boolean' ||
    typeof report.success !== 'boolean' || typeof report.status !== 'string' ||
    (report.done && !['Succeeded', 'Failed', 'Canceled', 'SucceededPartial', 'FinalizingFailed'].includes(report.status))) {
    throw new Error(t('asyncJobMissing'));
  }
  if (!interval || !report.done) return report;
  const full = await readSnapshot(org, id, deadline, interval, true);
  if (!full) return undefined;
  if (full.id !== id || full.checkOnly !== checkOnly || full.done !== true ||
    full.status !== report.status || full.success !== report.success) throw new Error(t('asyncJobMissing'));
  return full;
}

// Retry only rejected reads. A timed-out request may still be running, so never overlap it.
async function readSnapshot(org: Target, id: string, deadline: number, interval: number, includeDetails: boolean) {
  for (let attempt = 1; performance.now() < deadline; attempt++) {
    commandSignal.getStore()?.throwIfAborted();
    const timer = new AbortController();
    let pause: number | undefined;
    try {
      const report = await Promise.race([
        org.getConnection().metadata.checkDeployStatus(id, includeDetails),
        delay(Math.min(120000, deadline - performance.now()), undefined, { signal: timer.signal }),
      ]);
      commandSignal.getStore()?.throwIfAborted();
      return performance.now() < deadline ? report : undefined;
    } catch (error) {
      if (!interval || attempt >= 3) throw error;
      pause = deployReadPause(error, interval);
      if (pause === undefined) throw error;
    } finally {
      timer.abort();
    }
    const remaining = deadline - performance.now();
    if (remaining <= pause || pause > 120000) return undefined;
    await delay(pause, undefined, { signal: commandSignal.getStore() });
  }
  return undefined;
}
