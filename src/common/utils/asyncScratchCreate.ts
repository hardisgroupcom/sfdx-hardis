import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { Org, ScratchOrgCache, scratchOrgResume } from '@salesforce/core';
import { Duration } from '@salesforce/kit';
import { AsyncJob } from './asyncJob.js';
import { t } from './i18n.js';

export type ScratchMode = {
  async?: boolean; resume?: boolean; 'job-id'?: string; waitMinutes?: number;
  ordinary?: { definition: Record<string, unknown>; duration: number; setup: unknown; aliasOwner: () => Promise<string | null | undefined> };
};

export class ScratchSignupRejected extends Error {}

export async function asyncScratchCreate<T>(
  mode: ScratchMode,
  hub: Org,
  alias: string,
  submit: () => Promise<string>,
  finish: (result: Awaited<ReturnType<typeof scratchOrgResume>>) => Promise<T>,
  root?: string,
  resume = scratchOrgResume
) {
  const username = hub.getUsername();
  const hubId = hub.getOrgId();
  if (!username || !hubId) throw new Error(t('scratchCreateOnlyHub'));
  const resource = JSON.stringify(['scratch', hubId, alias]);
  // AsyncJob persists only the digest. Never save the definition or setup credentials.
  const ordinary = mode.ordinary;
  const operation = ordinary ? JSON.stringify(['scratch:create', username, ordinary.definition, ordinary.duration, ordinary.setup]) : 'scratch:create-only';
  const job = new AsyncJob<null>(resource, operation, (id) => /^2SR[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id), root);
  const minutes = mode.waitMinutes ?? 15;
  if (!Number.isSafeInteger(minutes) || minutes < 0) throw new Error(t('scratchCreateOnlyInvalid'));
  let requested = mode['job-id'];
  if (!mode.resume) {
    const queued = await job.start(null, async () => {}, submit);
    if (mode.async) return queued;
    requested = queued.id;
  }

  let identity: T | undefined;
  const deadline = performance.now() + minutes * 60000;
  // An ordinary recovery must have a saved native ID. Never adopt a supplied ID for an unknown submission.
  const outcome = await job.resume(ordinary ? undefined : requested, async (id) => {
    if (ordinary && id !== requested) throw new Error(t('scratchCreateOnlyInvalid'));
    // Only the alias reservation survives a wait. Native resume writes auth and settings,
    // so run it once under the completion claim after the hub confirms Active.
    for (;;) {
      const cached = (await ScratchOrgCache.create()).get(id);
      if (cached?.hubUsername !== username || cached.alias !== alias || cached.setDefault !== false ||
        (ordinary && mode.resume && (!isDeepStrictEqual(cached.definitionjson, ordinary.definition) ||
          cached.signupTargetLoginUrlConfig || cached.clientSecret || cached.tracksSource === false || await ordinary.aliasOwner()))) {
        throw new Error(t('scratchCreateOnlyInvalid'));
      }
      const fields = ordinary && mode.resume ? ', Username, SignupUsername, ScratchOrg' : '';
      const { records } = await hub.getConnection().query<{
        Id: string; Status: string; ErrorCode?: string; Username?: string; SignupUsername?: string; ScratchOrg?: string;
      }>(
        `SELECT Id, Status, ErrorCode${fields} FROM ScratchOrgInfo WHERE Id = '${id}'`
      ).catch(() => { throw new Error(t('scratchCreateOnlyUncertain')); });
      const record = records[0];
      if (records.length !== 1 || record.Id !== id || !['New', 'Creating', 'Active', 'Error', 'Deleted'].includes(record.Status)) {
        throw new Error(t('scratchCreateOnlyInvalid'));
      }
      const done = !['New', 'Creating'].includes(record.Status);
      if (ordinary && mode.resume && record.Status === 'Active' &&
        (!ordinary.definition.username || (record.Username ?? record.SignupUsername) !== ordinary.definition.username ||
          !/^00D[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(record.ScratchOrg ?? '') ||
          !isDeepStrictEqual((await ScratchOrgCache.create()).get(id), cached) || await ordinary.aliasOwner())) {
        throw new Error(t('scratchCreateOnlyInvalid'));
      }
      if (done || mode.resume) {
        return { id, status: record.Status, done, success: record.Status === 'Active', errorCode: record.ErrorCode, orgId: record.ScratchOrg };
      }
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new Error(`${t('scratchCreateOnlyUncertain')} ${ordinary ? `--alias ${alias} --resume --job-id ` : ''}${id}`);
      await delay(Math.min(5000, remaining));
    }
  }, async ({ id, success, errorCode, orgId }) => {
    if (!success) {
      if (!mode.resume && errorCode && /^[A-Z]+-\d+$/.test(errorCode)) throw new ScratchSignupRejected(`error code: ${errorCode}`);
      return;
    }
    try {
      const result = await resume(id, Duration.minutes(0));
      if (result.scratchOrgInfo?.Id !== id || result.scratchOrgInfo.Status !== 'Active') throw new Error();
      if (ordinary && mode.resume && (result.username !== ordinary.definition.username ||
        result.authFields?.orgId?.slice(0, 15) !== orgId?.slice(0, 15) ||
        (result.scratchOrgInfo.Username ?? result.scratchOrgInfo.SignupUsername) !== result.username ||
        result.authFields?.username !== result.username || result.authFields?.devHubUsername !== username ||
        await ordinary.aliasOwner() !== result.username)) throw new Error();
      identity = await finish(result);
    } catch {
      throw new Error(t('scratchCreateOnlyCreated'));
    }
  });
  return { ...outcome, ...identity };
}
