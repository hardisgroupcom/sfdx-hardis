import { commandSignal } from './commandSignal.js';
import { UncertainReceipt } from './uncertainReceipt.js';
import { Connection, SfError } from '@salesforce/core';
import { t } from './i18n.js';
import { MetadataUtils } from '../metadata-utils/index.js';
import { installed, observePackageInstall, submitPackageInstall, versionId } from './asyncPackageInstall.js';
import { withInstallationKey } from './installationKey.js';
import type { OrgInitRunOptions } from './orgInitUtils.js';
import { runSilentCommand } from './silentCommandUtils.js';

export type PackageProgress = { index: number; request?: string };
type Pin = { version: string; securityType: string; key: string };

// Validate the entire selected list before any earlier init action can mutate the org.
export function initPackagePins(options: OrgInitRunOptions): Pin[] {
  const packages = options.config.installedPackages ?? [];
  if (!Array.isArray(packages)) throw new SfError(t('asyncInitPackages'));
  return packages.filter(pkg => options.orgType !== 'scratch' || pkg?.installOnScratchOrgs !== false).map(pkg => {
    const version = pkg?.SubscriberPackageVersionId;
    const securityType = pkg?.SecurityType || 'AdminsOnly';
    const key = String(pkg?.installationkey ?? '');
    if (typeof version !== 'string' || !versionId.test(version) || !['AdminsOnly', 'AllUsers'].includes(securityType)) {
      throw new SfError(t('asyncInitVersion'));
    }
    // Match withInstallationKey without creating secret files for later or already installed pins.
    if (key.trim() !== key || /[\r\n]|^(#|\/\/)/.test(key) || key.includes('\0') || Buffer.from(key).toString() !== key) {
      throw new SfError(t('asyncInitKey'));
    }
    return { version, securityType, key };
  });
}

// The caller owns the init claim. Release it only while submission is known not to have started.
export async function advanceInitPackages(pins: Pin[], state: PackageProgress, username: string,
  releaseClaim: () => void, conn: Connection, run = runSilentCommand): Promise<'pending' | 'success' | 'failed'> {
  const list = () => MetadataUtils.listInstalledPackages(username, MetadataUtils, { failOnListError: 'refresh' });
  if (!pins.length) return 'success';
  let rows: Awaited<ReturnType<typeof list>>;
  const requestId = state.request;
  const signal = commandSignal.getStore();
  try {
    signal?.throwIfAborted();
    if (requestId !== undefined) {
      const report = await observePackageInstall(conn, requestId, pins[state.index].version, list);
      if (!report.done) return 'pending';
      if (!report.success) return 'failed';
      rows = report.rows;
      delete state.request;
      state.index++;
    } else {
      rows = await list();
      signal?.throwIfAborted();
    }
    while (state.index < pins.length && installed(rows, pins[state.index].version)) state.index++;
  } catch (error) {
    releaseClaim();
    throw error;
  }
  if (state.index === pins.length) return 'success';
  if (requestId !== undefined) return 'pending';

  const { version, key, securityType } = pins[state.index];
  let dispatched = false;
  const submit = (dir?: string, quiet?: NodeJS.ProcessEnv) => {
    // Key preparation may have yielded since the inventory check.
    signal?.throwIfAborted();
    dispatched = true;
    return submitPackageInstall(username, version, run, dir, quiet, securityType);
  };
  try {
    const request = key ? await withInstallationKey(key, submit) : await submit();
    state.request = request.Id;
    return 'pending';
  } catch (error) {
    if (!dispatched) {
      releaseClaim();
      throw error;
    }
    if (error instanceof UncertainReceipt) throw error;
    // A timeout or malformed reply may follow an accepted request. Never replay it.
    throw new SfError(t('asyncInitUncertain'));
  }
}
