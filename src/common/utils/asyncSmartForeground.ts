import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { t } from './i18n.js';

type Workflow = { resource: string; root: string; token: string; claimed: boolean };
const foreground = new AsyncLocalStorage<Workflow>();
const jobs = () => join(homedir(), '.sfdx-hardis', 'jobs');

function receipt(resource: string) {
  const current = foreground.getStore();
  const owner = current?.resource === resource ? current : undefined;
  const pending = join(owner?.root ?? jobs(), createHash('sha256').update(resource).digest('hex') + '.foreground');
  const reconcile = (token: string, id = '') => new Error(
    (id ? 'smart ' + id + ' ' : '') + t('asyncJobReconcile', { pending, token })
  );
  return { pending, owner, reconcile };
}

// Check again inside the per-job reservation. Another process may have finished
// its report between command entry and acquisition of the next submission slot.
export function checkSmartForeground(resource: string) {
  const { pending, owner, reconcile } = receipt(resource);
  let state;
  if (!owner?.claimed && !lstatSync(pending, { throwIfNoEntry: false })) return;
  try {
    state = JSON.parse(readFileSync(join(pending, 'state.json'), 'utf8'));
  } catch {
    throw reconcile(owner?.token ?? '?');
  }
  if (!/^[a-f0-9-]{36}$/.test(state?.token) || !/^0Af[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(state?.id)) {
    throw reconcile('?');
  }
  if (!owner?.claimed || owner.token !== state.token) throw reconcile(state.token, state.id);
}

// Publish before AsyncJob releases its completion claim. Later split steps
// inherit the same owner, including a Quick Deploy followed by a normal step.
export function retainSmartForeground(resource: string, id: string) {
  const { pending, owner } = receipt(resource);
  if (!owner) return;
  checkSmartForeground(resource);
  if (owner.claimed) return;
  const staging = pending + '.' + owner.token;
  mkdirSync(staging, { mode: 0o700 });
  try {
    writeFileSync(join(staging, 'state.json'), JSON.stringify({ token: owner.token, id }), { mode: 0o600, flush: true });
    renameSync(staging, pending);
    owner.claimed = true;
  } finally {
    if (!owner.claimed) rmSync(staging, { recursive: true, force: true });
  }
}

export async function runSmartForeground<T>(orgId: string, work: () => Promise<T>, root = jobs()) {
  const resource = orgId.slice(0, 15);
  const owner = { resource, root, token: randomUUID(), claimed: false };
  return foreground.run(owner, async () => {
    checkSmartForeground(resource);
    // A throw or process death after a successful step leaves the receipt for
    // reconciliation. Only the normal return of the entire command releases it.
    const result = await work();
    if (owner.claimed) {
      checkSmartForeground(resource);
      const { pending } = receipt(resource);
      const finished = pending + '.' + owner.token;
      renameSync(pending, finished);
      rmSync(finished, { recursive: true });
    }
    return result;
  });
}
