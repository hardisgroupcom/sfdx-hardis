import type { Connection, Org } from '@salesforce/core';
import { acceptedReceipt, UncertainReceipt } from './uncertainReceipt.js';
import { AsyncJob } from './asyncJob.js';
import { withInstallationKey } from './installationKey.js';
import { samePackageId } from './packageId.js';
import { runSilentCommand, sfJsonEnv } from './silentCommandUtils.js';
import { t } from './i18n.js';

type Options = { version: string; interactive: boolean };
type Request = { Id: string; Status: string; SubscriberPackageVersionKey: string };
type Inventory = Array<{ SubscriberPackageVersionId: string }>;
export const versionId = /^04t[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;
const requestId = /^0Hf[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;
export const installed = (rows: Inventory, version: string) =>
  rows.some((row) => samePackageId(row?.SubscriberPackageVersionId, version));

export async function submitPackageInstall(username: string, version: string, run: typeof runSilentCommand,
  dir?: string, quiet?: NodeJS.ProcessEnv, securityType = 'AdminsOnly') {
  const args = ['package', 'install', '--package', version, '--target-org', username,
    '--security-type', securityType, '--no-prompt', '--wait', '0', '--publish-wait', '0', '--json'];
  const sf = process.platform === 'win32' ? 'sf.cmd' : 'sf';
  if (dir) args.push('--flags-dir', dir);
  const result = await run(sf, args, { env: sfJsonEnv(quiet), timeoutMs: 120000 });
  // AsyncJob discards all submission errors, including JSON parser excerpts containing secrets.
  UncertainReceipt.check(result, version);
  const response = JSON.parse(result.stdout);
  // Bind only the single request ID of a native receipt, never the last of duplicate keys.
  const id = acceptedReceipt(result, 'Id');
  if (!id || response.result?.Id !== id || !requestId.test(id)) throw new Error(t('asyncJobUnknown'));
  return response.result as Request;
}

export async function runAsyncPackageInstall(org: Org, flags: Record<string, any>, interactive: boolean,
  list: () => Promise<Inventory>, finish: (rows: Inventory, version: string, configure: boolean) => Promise<void>,
  root?: string, run = runSilentCommand) {
  const job = new AsyncJob<Options>(org.getOrgId().slice(0, 15), 'package:install',
    (id) => requestId.test(id), root);

  if (!flags.resume) {
    const version = flags.package?.trim();
    const username = org.getUsername();
    if (!username || !version || !versionId.test(version) || flags.approve !== true) {
      throw new Error(t('asyncPackageUsage'));
    }
    // Check under the org reservation so a concurrent completion cannot invalidate the inventory.
    const skipped = new Error();
    try {
      let status = 'UNKNOWN';
      const start = (dir?: string, quiet?: NodeJS.ProcessEnv) => job.start({ version, interactive }, async () => {
        if (installed(await list(), version)) throw skipped;
      }, async () => {
        const request = await submitPackageInstall(username, version, run, dir, quiet);
        if (['IN_PROGRESS', 'UNKNOWN', 'SUCCESS', 'ERROR'].includes(request.Status)) status = request.Status;
        return request.Id;
      });
      // Reject unsupported key formats before reserving a job that could never be submitted.
      const result = flags.installationkey ? await withInstallationKey(flags.installationkey, start) : await start();
      return { ...result, status };
    } catch (error) {
      if (error !== skipped) throw error;
      return { id: null, status: 'AlreadyInstalled', done: true, success: true };
    }
  }

  return job.resume(flags['job-id'], async (id, options) => {
    return observePackageInstall(org.getConnection(), id, options.version, list);
  }, async (report, options) => {
    if (report.success) await finish(report.rows, options.version, interactive && options.interactive === true);
  });
}

export async function observePackageInstall(connection: Connection, id: string, version: string, list: () => Promise<Inventory>) {
  if (!requestId.test(id) || !versionId.test(version)) throw new Error(t('asyncJobMissing'));
  // The CLI report command throws on ERROR. Read the same native record once to distinguish
  // a terminal failure from a transport error without storing its Password or Errors fields.
  const request = await connection.tooling.retrieve('PackageInstallRequest', id) as unknown as Request;
  if (!samePackageId(request.Id, id) || !samePackageId(request.SubscriberPackageVersionKey, version) ||
    !['IN_PROGRESS', 'UNKNOWN', 'SUCCESS', 'ERROR'].includes(request.Status)) {
    throw new Error(t('asyncJobMissing'));
  }
  const success = request.Status === 'SUCCESS';
  // Verify before claiming completion. An unavailable or stale inventory can be retried.
  const rows = success ? await list() : [];
  if (success && !installed(rows, version)) throw new Error(t('packageInstallVersionMissing'));
  return { id, status: request.Status, done: success || request.Status === 'ERROR', success, rows };
}
