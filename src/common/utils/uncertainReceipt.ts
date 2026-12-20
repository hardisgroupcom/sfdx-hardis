import { linkSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { SilentCommandResult } from './silentCommandUtils.js';
import { t } from './i18n.js';

// The native async formatter can repeat the ID in a setup link. Never follow or save it.
function matchesDeployUrl(url: unknown, id: string) {
  if (typeof url !== 'string') return false;
  const path = '/lightning/setup/DeployStatus/page?address=%2Fchangemgmt%2FmonitorDeploymentsDetails.apexp%3FasyncId%3D' +
    id + '%26retURL%3D%252Fchangemgmt%252FmonitorDeployment.apexp';
  return url.endsWith(path) && /^https:\/\/[a-zA-Z0-9.-]+$/.test(url.slice(0, -path.length));
}

// JSON.parse keeps only the last duplicate key. Return the document only when it is the
// original sf serialization, ignoring JSON whitespace outside strings.
export function nativeJson(stdout: string): any {
  try {
    const json = JSON.parse(stdout);
    const compact = stdout.replace(/"(?:[^"\\]|\\.)*"|[ \t\r\n]+/g, token => token.startsWith('"') ? token : '');
    return JSON.stringify(json) === compact ? json : undefined;
  } catch { return undefined; }
}

// Any job or request ID, or an ID-named key, anywhere in the raw output.
export const mentionsJob = (stdout: string) =>
  /"(?:job|deploy|deployment|request)?id"\s*:|0(?:Af|Hf)[a-zA-Z0-9]{12}/i.test(stdout);

// The only ID a successful submission may bind: a native receipt whose every job or
// request ID equals its own result ID, and that does not also claim there was nothing to do.
export function acceptedReceipt(child: SilentCommandResult, key: 'id' | 'Id' = 'id') {
  if (child.status !== 0 || child.incomplete) return;
  const json = nativeJson(child.stdout);
  const id = json?.status === 0 && json.result && typeof json.result === 'object' ? json.result[key] : undefined;
  const pattern = key === 'id' ? /^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/ : /^0Hf[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;
  if (typeof id !== 'string' || !pattern.test(id) || json.result.status === 'Nothing to deploy') return;
  const ids = child.stdout.match(/0(?:Af|Hf)[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?/g) ?? [];
  return ids.every(value => value === id) ? id : undefined;
}

// Only a closed child with an otherwise successful, unambiguous receipt can
// leave a private hint. No recovery path reads this file or the error's ID.
export class UncertainReceipt extends Error {
  readonly #id: string;

  private constructor(id: string) {
    super(t('asyncJobUnknown'));
    this.#id = id;
  }

  // Throws only for a complete success receipt from a failed child. Never a release gate.
  public static check(child: SilentCommandResult, version?: string) {
    if (!Number.isSafeInteger(child.status) || child.status <= 0 || child.incomplete || child.stderr?.trim()) return;
    const json = nativeJson(child.stdout);
    if (json?.status !== 0 || !json.result || Object.keys(json).some(key => !['status', 'result', 'warnings'].includes(key))) return;
    if (json.warnings !== undefined && (!Array.isArray(json.warnings) ||
      json.warnings.some((w: unknown) => typeof w !== 'string' || /0(?:Af|Hf)[a-zA-Z0-9]{12}/.test(w)))) return;
    const result = json.result;
    const id = version === undefined ? result.id : result.Id;
    if (typeof id !== 'string') return;
    if (version === undefined) {
      if (!/^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id) ||
        Object.keys(result).some(key => !['id', 'status', 'done', 'files', 'deployUrl', 'zipSize', 'zipFileCount'].includes(key)) ||
        (result.done !== undefined && result.done !== false) ||
        (result.files !== undefined && (!Array.isArray(result.files) || result.files.length !== 0)) ||
        (result.deployUrl !== undefined && !matchesDeployUrl(result.deployUrl, id)) ||
        (result.status !== undefined && !['Queued', 'Pending', 'InProgress'].includes(result.status)) ||
        [result.zipSize, result.zipFileCount].some(n => n !== undefined && (!Number.isSafeInteger(n) || n < 0))) return;
    } else if (!/^0Hf[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id) ||
      Object.keys(result).some(key => !['Id', 'Status', 'SubscriberPackageVersionKey'].includes(key)) ||
      (result.SubscriberPackageVersionKey !== undefined && result.SubscriberPackageVersionKey !== version) ||
      (result.Status !== undefined && !['IN_PROGRESS', 'UNKNOWN', 'SUCCESS', 'ERROR'].includes(result.Status))) return;
    throw new UncertainReceipt(id);
  }

  public save(file: string, accept?: (id: string) => boolean) {
    const temp = file + '.' + randomUUID();
    try {
      if (!/^0(?:Af|Hf)[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(this.#id) || (accept && !accept(this.#id))) return;
      writeFileSync(temp, this.#id, { flag: 'wx', mode: 0o600, flush: true });
      try {
        linkSync(temp, file);
      } finally {
        rmSync(temp);
      }
    } catch { /* A hint must never replace a claim or mask the original failure. */ }
  }
}
