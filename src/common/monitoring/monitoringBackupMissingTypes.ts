import c from 'chalk';
import fs from '../utils/fsUtils.js';
import { shouldRetainMember, uxLog } from '../utils/index.js';
import { t } from '../utils/i18n.js';
import { isManagedPackageMember, parsePackageXmlFile, writePackageXmlFile } from '../utils/xmlUtils.js';
import { CONSTANTS } from '../../config/index.js';
import { decodeName, ReadMetadata, readComponents } from './monitoringBackupDeletions.js';
import { describeDroppedTypes, PackageXmlContent } from './monitoringBackupTruncation.js';

// The Salesforce CLI can leave whole metadata types out of the list of the org, without any error
// (https://github.com/forcedotcom/cli/issues/3152): the backup then does not retrieve them. A type
// listed by the previous backup and not by this one is looked up in the org, to tell a type that the
// users emptied from a type that the CLI left out.

// The types left out, with their members of the last backup that listed them. The next backup compares
// with this file too: without it, a type left out twice in a row would only be reported once.
export const BACKUP_NOT_LISTED_ITEMS_FILE = 'manifest/package-backup-not-listed-items.xml';
export const BACKUP_NOT_LISTED_DOC_URL = `${CONSTANTS.DOC_URL_ROOT}/salesforce-monitoring-metadata-backup/#incomplete-list-of-the-org`;

// Members read when the org can not list a type directly (reports, email templates...): one that still
// exists is enough
const MEMBERS_SAMPLE_SIZE = 10;

export interface FindTypesNotListedOptions {
  previousManifest: PackageXmlContent | null;
  currentManifest: PackageXmlContent;
  // What the backup does not retrieve: missing from the list, it changes nothing
  ignoredTypes: string[];
  skipItems: PackageXmlContent;
  skipNamespaces: string[];
  // Throws when the org can not list the type
  listMetadata: (type: string) => Promise<any>;
  readMetadata: ReadMetadata;
  commandThis: any;
}

// Never throws: the metadata is retrieved, a check that fails must not fail the backup
export async function checkTypesNotListed(options: FindTypesNotListedOptions): Promise<PackageXmlContent> {
  const { commandThis } = options;
  try {
    const reportedBefore = fs.existsSync(BACKUP_NOT_LISTED_ITEMS_FILE) ? await parsePackageXmlFile(BACKUP_NOT_LISTED_ITEMS_FILE) : {};
    const { notListed, unknown } = await findTypesNotListed({
      ...options,
      previousManifest: { ...reportedBefore, ...(options.previousManifest || {}) },
    });
    await fs.remove(BACKUP_NOT_LISTED_ITEMS_FILE);
    if (unknown.length > 0) {
      uxLog("warning", commandThis, c.yellow(t('backupTypesNotListedUnknown', { types: unknown.join(', ') })));
    }
    const count = Object.keys(notListed).length;
    if (count > 0) {
      await writePackageXmlFile(BACKUP_NOT_LISTED_ITEMS_FILE, notListed);
      uxLog(
        "warning",
        commandThis,
        c.yellow(t('backupTypesNotListed', { count: String(count), types: describeDroppedTypes(notListed), docUrl: BACKUP_NOT_LISTED_DOC_URL }))
      );
    }
    return notListed;
  } catch (e: any) {
    uxLog("warning", commandThis, c.yellow(t('backupTypesNotListedCheckFailed', { message: e?.message || String(e) })));
    return {};
  }
}

// notListed: the types that the org still has. unknown: the ones the org could not be asked about.
// A type of which nothing is left in the org is in neither.
export async function findTypesNotListed(options: FindTypesNotListedOptions): Promise<{ notListed: PackageXmlContent; unknown: string[] }> {
  const notListed: PackageXmlContent = {};
  const unknown: string[] = [];
  for (const type of Object.keys(options.previousManifest || {}).sort()) {
    if ((options.currentManifest[type] || []).length > 0 || options.ignoredTypes.includes(type)) {
      continue;
    }
    const members = keepBackedUpMembers(type, options.previousManifest?.[type] || [], options);
    if (members.length === 0) {
      continue;
    }
    const exists = await isAnyMemberInOrg(type, members, options);
    if (exists === null) {
      unknown.push(type);
    } else if (exists) {
      notListed[type] = members;
    }
  }
  return { notListed, unknown };
}

function keepBackedUpMembers(type: string, members: string[], options: FindTypesNotListedOptions): string[] {
  const skipped = options.skipItems[type] || [];
  if (skipped.includes('*')) {
    return [];
  }
  return members.filter((member) => shouldRetainMember(skipped, member) && !isManagedPackageMember(member, options.skipNamespaces));
}

// null when the org could not answer. Only the known members count: the org can list items that the
// Salesforce CLI leaves out on purpose.
async function isAnyMemberInOrg(type: string, members: string[], options: FindTypesNotListedOptions): Promise<boolean | null> {
  try {
    const items = await options.listMetadata(type);
    const names = new Set(members.map(decodeName));
    if ([items].flat().some((item: any) => item?.fullName && names.has(decodeName(item.fullName)))) {
      return true;
    }
  } catch {
    // A type that the org does not list (no longer available, or a network error): try to read it
  }
  // The list is empty for the types stored in folders and a few others, even when the org has some
  const sample = members.slice(0, MEMBERS_SAMPLE_SIZE);
  const answers = await readComponents(type, sample, options.readMetadata);
  return answers === null ? null : [...answers.values()].some((exists) => exists);
}
