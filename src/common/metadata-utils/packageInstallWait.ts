import { setTimeout as delay } from 'node:timers/promises';
import { samePackageId } from '../utils/packageId.js';
import { runSilentCommand } from '../utils/silentCommandUtils.js';

// Each observation owns one short-lived process. Never repeat the submission on a
// timeout, an unreadable response or an unexpected request.
export async function waitForPackageInstall(sf: string, id: string, version: string, org: string | null,
  deadline: number, run = runSilentCommand, pause: (ms: number) => Promise<void> = delay, now = Date.now) {
  const args = ['package', 'install', 'report', '--request-id', id];
  if (org != null) args.push('--target-org', org);
  args.push('--json');
  for (let remaining = deadline - now(); remaining > 0; remaining = deadline - now()) {
    const result = await run(sf, args, { timeoutMs: Math.min(30_000, remaining), maxBuffer: 1024 * 1024 });
    // The request can contain Password and Errors. Never forward the raw report or a parser exception.
    let report;
    try {
      report = JSON.parse(result.stdout);
    } catch {
      break;
    }
    const request = report?.result;
    if (!samePackageId(request?.Id, id) || !samePackageId(request?.SubscriberPackageVersionKey, version)) break;
    if (request.Status === 'ERROR') return 'ERROR';
    if (result.status !== 0 || report.status !== 0) break;
    if (request.Status === 'SUCCESS') return 'SUCCESS';
    if (!['IN_PROGRESS', 'UNKNOWN'].includes(request.Status)) break;
    await pause(Math.min(5000, Math.max(0, deadline - now())));
  }
  return 'UNKNOWN';
}
