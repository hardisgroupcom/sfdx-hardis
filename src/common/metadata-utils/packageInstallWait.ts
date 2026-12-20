import { setTimeout as delay } from 'node:timers/promises';
import { samePackageId } from '../utils/packageId.js';
import { runSilentCommand } from '../utils/silentCommandUtils.js';

const ignoredErrors = [
  'Une version plus récente de ce package est installée.',
  'A newer version of this package is currently installed.',
];
export function classifyInstallFailure(message: string): 'invalidKey' | 'newerVersion' | 'failed' {
  if (message.includes('Installation key not valid')) return 'invalidKey';
  return ignoredErrors.some(msg => message.includes(msg)) ? 'newerVersion' : 'failed';
}

function installError(message: string) {
  const reason = classifyInstallFailure(message);
  return reason === 'failed' ? 'ERROR' : reason;
}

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
    // The CLI can throw PackageInstallError instead of returning the failed request.
    if (result.status !== 0 && report?.status === result.status && report.name === 'PackageInstallError' &&
      !report.result && typeof report.message === 'string') return installError(report.message);
    const request = report?.result;
    if (!samePackageId(request?.Id, id) || !samePackageId(request?.SubscriberPackageVersionKey, version)) break;
    if (request.Status === 'ERROR') {
      const errors = request.Errors?.errors;
      return installError(Array.isArray(errors) ? errors.map(error => error?.message).join('\n') : '');
    }
    if (result.status !== 0 || report.status !== 0) break;
    if (request.Status === 'SUCCESS') return 'SUCCESS';
    if (!['IN_PROGRESS', 'UNKNOWN'].includes(request.Status)) break;
    await pause(Math.min(5000, Math.max(0, deadline - now())));
  }
  return 'UNKNOWN';
}
