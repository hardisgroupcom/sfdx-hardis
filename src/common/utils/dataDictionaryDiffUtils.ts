import path from 'path';
import os from 'os';
import c from 'chalk';
import { git, uxLog } from './index.js';
import fs from './fsUtils.js';
import { t } from './i18n.js';
import { hasLocalCustomizations, ObjectDataDictionary } from './dataDictionaryUtils.js';
import { collectSourceDataDictionary } from './dataDictionarySourceUtils.js';

export const CHANGE_LOG_SHEET_NAME = 'Change Log';
export const CHANGE_LOG_SUMMARY_SHEET_NAME = 'Change Log Summary';
export const DEFAULT_CHANGE_LOG_TAG_PATTERN = 'v*.*.0';

export type DataDictionaryChangeType = 'ADDED' | 'MODIFIED' | 'REMOVED';

export interface DataDictionaryChangeLog {
  rows: Record<string, string>[];
  summaryRows: Record<string, string>[];
  baseRef: string;
  headRef: string;
}

export interface BuildChangeLogOptions {
  projectRoot: string;
  baseRef: string;
  // Label of the compared version, for the Head Ref column. The head dictionary is already built
  headRefLabel: string;
  // Every object read on the head side, before the customized-only filter
  headObjectDicts: ObjectDataDictionary[];
  objectsFilter?: string[] | null;
  // Compare only the objects with local customizations on either side (see keepCustomizedObjects)
  customizedOnly?: boolean;
}

// Field attributes a MODIFIED change is reported on, in the order they appear in the sheets
const TRACKED_FIELD_ATTRIBUTES = [
  'Label',
  'Type',
  'Required',
  'Unique',
  'External ID',
  'Length/Precision',
  'Reference To',
  'Picklist Values',
  'Default Value',
  'Formula',
  'Help Text',
  'Description',
  'Custom',
];

/**
 * Compares the documented dictionary with the one of a past git ref and returns the change log.
 * The base ref is materialized in a temporary git worktree and parsed into the same model, so the
 * comparison is semantic: a reformatted XML file produces no change, and a renamed attribute does.
 * Returns null when the base ref cannot be read, which leaves the workbook without a change log.
 */
export async function buildDataDictionaryChangeLog(
  options: BuildChangeLogOptions,
  commandThis: any
): Promise<DataDictionaryChangeLog | null> {
  if (!(await refExists(options.baseRef))) {
    uxLog('warning', commandThis, c.yellow(t('dataDictionaryBaseRefNotFound', { ref: options.baseRef })));
    return null;
  }
  try {
    const baseDicts = await withGitWorktree(options.baseRef, async (worktreeDir) => {
      const baseResult = await collectSourceDataDictionary(
        { projectRoot: worktreeDir, objectsFilter: options.objectsFilter },
        commandThis
      );
      return baseResult.objectDicts;
    });
    const compared = options.customizedOnly
      ? keepCustomizedObjects(baseDicts, options.headObjectDicts)
      : { baseDicts, headDicts: options.headObjectDicts };
    const rows = diffDataDictionaries(compared.baseDicts, compared.headDicts, options.baseRef, options.headRefLabel);
    return {
      rows,
      summaryRows: buildChangeLogSummary(rows),
      baseRef: options.baseRef,
      headRef: options.headRefLabel,
    };
  } catch (e) {
    uxLog(
      'warning',
      commandThis,
      c.yellow(t('dataDictionaryChangeLogFailed', { ref: options.baseRef, error: (e as Error).message }))
    );
    return null;
  }
}

/**
 * The customized-only filter of a change log, applied to both sides the same way: an object is
 * compared when it has local customizations on at least one side, and then with all its fields on
 * both sides. Filtering each side on its own would report every field of a standard object as
 * ADDED when its first custom field arrives, and as REMOVED when its last one goes. Here only that
 * custom field shows, and an object that lost its last custom field still shows the removal.
 */
export function keepCustomizedObjects(
  baseDicts: ObjectDataDictionary[],
  headDicts: ObjectDataDictionary[]
): { baseDicts: ObjectDataDictionary[]; headDicts: ObjectDataDictionary[] } {
  const customizedNames = new Set(
    [...baseDicts, ...headDicts].filter((dict) => hasLocalCustomizations(dict)).map((dict) => dict.apiName)
  );
  return {
    baseDicts: baseDicts.filter((dict) => customizedNames.has(dict.apiName)),
    headDicts: headDicts.filter((dict) => customizedNames.has(dict.apiName)),
  };
}

/**
 * Semantic diff of two dictionaries. A field present on one side only is ADDED or REMOVED (one
 * row), a field whose attributes changed is MODIFIED (one row per attribute). Rows are sorted by
 * object then field, so two runs on the same refs produce the same sheet.
 */
export function diffDataDictionaries(
  baseDicts: ObjectDataDictionary[],
  headDicts: ObjectDataDictionary[],
  baseRef: string,
  headRef: string
): Record<string, string>[] {
  const baseFields = indexFieldsByKey(baseDicts);
  const headFields = indexFieldsByKey(headDicts);
  const rows: Record<string, string>[] = [];
  const keys = Array.from(new Set([...baseFields.keys(), ...headFields.keys()])).sort();

  for (const key of keys) {
    const before = baseFields.get(key);
    const after = headFields.get(key);
    const separatorIndex = key.indexOf('.');
    const object = key.substring(0, separatorIndex);
    const fieldApiName = key.substring(separatorIndex + 1);
    if (before && !after) {
      rows.push(buildChangeRow(baseRef, headRef, object, fieldApiName, 'REMOVED', '', '', ''));
    } else if (!before && after) {
      rows.push(buildChangeRow(baseRef, headRef, object, fieldApiName, 'ADDED', '', '', ''));
    } else if (before && after) {
      for (const attribute of TRACKED_FIELD_ATTRIBUTES) {
        const oldValue = before[attribute] || '';
        const newValue = after[attribute] || '';
        if (oldValue !== newValue) {
          rows.push(
            buildChangeRow(baseRef, headRef, object, fieldApiName, 'MODIFIED', attribute, oldValue, newValue)
          );
        }
      }
    }
  }
  return rows;
}

/** One row per object with its counts of added, modified and removed fields, plus a total row */
export function buildChangeLogSummary(rows: Record<string, string>[]): Record<string, string>[] {
  if (rows.length === 0) {
    return [];
  }
  const counts: Record<string, { added: Set<string>; modified: Set<string>; removed: Set<string> }> = {};
  for (const row of rows) {
    const object = row['Object'] || '';
    const fieldApiName = row['API Name'] || '';
    counts[object] = counts[object] || { added: new Set(), modified: new Set(), removed: new Set() };
    if (row['Change'] === 'ADDED') {
      counts[object].added.add(fieldApiName);
    } else if (row['Change'] === 'REMOVED') {
      counts[object].removed.add(fieldApiName);
    } else {
      // A field changed on three attributes is one modified field, not three
      counts[object].modified.add(fieldApiName);
    }
  }
  const summaryRows = Object.keys(counts)
    .sort()
    .map((object) => ({
      'Object': object,
      'Added': String(counts[object].added.size),
      'Modified': String(counts[object].modified.size),
      'Removed': String(counts[object].removed.size),
    }));
  summaryRows.push({
    'Object': 'TOTAL',
    'Added': String(sumColumn(summaryRows, 'Added')),
    'Modified': String(sumColumn(summaryRows, 'Modified')),
    'Removed': String(sumColumn(summaryRows, 'Removed')),
  });
  return summaryRows;
}

/** True when the git ref (tag, branch or SHA) can be resolved to a commit of the repository */
export async function refExists(ref: string): Promise<boolean> {
  if (!ref) {
    return false;
  }
  try {
    await git({ output: false }).raw(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** Most recent tag reachable from HEAD matching the pattern, or null when there is none */
export async function findLatestTagMatching(pattern: string): Promise<string | null> {
  try {
    const result = await git({ output: false }).raw(['describe', '--tags', '--abbrev=0', '--match', pattern]);
    const tag = (result || '').trim();
    return tag === '' ? null : tag;
  } catch {
    return null;
  }
}

/**
 * Materializes a ref in a detached temporary worktree, runs fn on it and removes it. A worktree
 * (not a checkout) leaves the working tree of the job untouched, so a deployment job can build the
 * change log while its own checkout stays on the deployed commit.
 */
export async function withGitWorktree<T>(ref: string, fn: (worktreeDir: string) => Promise<T>): Promise<T> {
  const worktreeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sfdx-hardis-data-dictionary-'));
  try {
    await git({ output: false }).raw(['worktree', 'add', '--detach', worktreeDir, ref]);
    return await fn(worktreeDir);
  } finally {
    try {
      await git({ output: false }).raw(['worktree', 'remove', '--force', worktreeDir]);
    } catch {
      // The worktree was never added, or git refuses to remove it: drop the folder anyway
      await fs.remove(worktreeDir).catch(() => null);
    }
  }
}

function indexFieldsByKey(dicts: ObjectDataDictionary[]): Map<string, Record<string, string>> {
  const fieldsByKey = new Map<string, Record<string, string>>();
  for (const dict of dicts) {
    for (const field of dict.fields) {
      fieldsByKey.set(`${dict.apiName}.${field['API Name'] || ''}`, field);
    }
  }
  return fieldsByKey;
}

function buildChangeRow(
  baseRef: string,
  headRef: string,
  object: string,
  fieldApiName: string,
  changeType: DataDictionaryChangeType,
  attribute: string,
  oldValue: string,
  newValue: string
): Record<string, string> {
  return {
    'Base Ref': baseRef,
    'Head Ref': headRef,
    'Object': object,
    'API Name': fieldApiName,
    'Change': changeType,
    'Attribute': attribute,
    'Old Value': oldValue,
    'New Value': newValue,
  };
}

function sumColumn(rows: Record<string, string>[], column: string): number {
  return rows.reduce((total, row) => total + Number(row[column] || 0), 0);
}
