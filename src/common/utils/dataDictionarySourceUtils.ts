import fs from './fsUtils.js';
import path from 'path';
import c from 'chalk';
import { glob } from './globUtils.js';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { uxLog } from './index.js';
import { t } from './i18n.js';
import { MAX_PICKLIST_VALUES_IN_CELL, ObjectDataDictionary } from './dataDictionaryUtils.js';

/** Everything a source-format data dictionary run produces, plus what it could not read */
export interface SourceDataDictionaryResult {
  objectDicts: ObjectDataDictionary[];
  validationRules: Record<string, string>[];
  recordTypes: Record<string, string>[];
  warnings: string[];
}

export interface CollectSourceDictionaryOptions {
  // Repository root to read (a git worktree root when a past ref is documented)
  projectRoot: string;
  // API names to keep. Empty or null documents every object found
  objectsFilter?: string[] | null;
}

const NAME_FIELD_API_NAME = 'Name';
const DEFAULT_PACKAGE_DIRECTORY = 'force-app';

// parseTagValue:false keeps every value a string: no type coercion, and a stable diff between refs
const xmlParser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  isArray: (name: string) => ['value', 'customValue', 'referenceTo', 'summaryFilterItems'].includes(name),
});

/**
 * Builds the data dictionary of a source-format repository: one entry per object folder found in
 * the package directories, with its fields, validation rules and record types. No org connection
 * and no authentication: the metadata files are the only source. Standard fields that were never
 * retrieved are therefore absent, which is the accepted trade-off of the source mode.
 */
export async function collectSourceDataDictionary(
  options: CollectSourceDictionaryOptions,
  commandThis: any
): Promise<SourceDataDictionaryResult> {
  const warnings: string[] = [];
  const objectsPaths = await listObjectsDirectories(options.projectRoot, warnings);
  const objectsFilter = options.objectsFilter?.length ? new Set(options.objectsFilter) : null;

  const objectDicts: ObjectDataDictionary[] = [];
  const validationRules: Record<string, string>[] = [];
  const recordTypes: Record<string, string>[] = [];

  for (const objectsPath of objectsPaths) {
    if (!(await fs.pathExists(objectsPath))) {
      continue;
    }
    const valueSets = await loadValueSets(objectsPath, warnings);
    const objectNames = (await glob('*/', { cwd: objectsPath }))
      .map((entry) => entry.replace(/[/\\]+$/, ''))
      .filter((objectName) => objectName.length > 0)
      .filter((objectName) => !objectsFilter || objectsFilter.has(objectName))
      .sort();
    for (const objectName of objectNames) {
      const objectDir = path.join(objectsPath, objectName);
      const dict = await collectSourceObjectDictionary(objectDir, objectName, valueSets, warnings);
      const objectValidationRules = await collectSourceValidationRules(objectDir, objectName, warnings);
      const objectRecordTypes = await collectSourceRecordTypes(objectDir, objectName, warnings);
      // An object folder that holds nothing the workbook shows (only a layout, say) is left out
      if (dict.fields.length > 0 || objectValidationRules.length > 0 || objectRecordTypes.length > 0) {
        objectDicts.push(dict);
        validationRules.push(...objectValidationRules);
        recordTypes.push(...objectRecordTypes);
      }
    }
  }

  for (const warning of warnings) {
    uxLog('warning', commandThis, c.yellow(warning));
  }
  return {
    objectDicts: objectDicts.sort((a, b) => a.apiName.localeCompare(b.apiName)),
    validationRules,
    recordTypes,
    warnings,
  };
}

/** Objects folders of the repository, one per package directory of sfdx-project.json */
export async function listObjectsDirectories(projectRoot: string, warnings: string[] = []): Promise<string[]> {
  const packageDirectories: string[] = [];
  const projectFile = path.join(projectRoot, 'sfdx-project.json');
  try {
    const project = await fs.readJson(projectFile);
    for (const packageDirectory of Array.isArray(project?.packageDirectories) ? project.packageDirectories : []) {
      const directoryPath = String(packageDirectory?.path || '').trim();
      if (directoryPath !== '') {
        packageDirectories.push(directoryPath);
      }
    }
  } catch (e) {
    warnings.push(t('dataDictionarySourceProjectFileUnreadable', { file: projectFile, error: (e as Error).message }));
  }
  if (packageDirectories.length === 0) {
    packageDirectories.push(DEFAULT_PACKAGE_DIRECTORY);
  }
  const objectsDirectories: string[] = [];
  for (const packageDirectory of packageDirectories) {
    const matches = await glob('**/objects/', { cwd: path.join(projectRoot, packageDirectory), absolute: true });
    objectsDirectories.push(...matches.map((match) => match.replace(/[/\\]+$/, '')));
  }
  return Array.from(new Set(objectsDirectories)).sort();
}

/** API names of the objects the repository holds, for the interactive selection prompt */
export async function listSourceObjectNames(projectRoot: string): Promise<string[]> {
  const objectNames = new Set<string>();
  for (const objectsPath of await listObjectsDirectories(projectRoot)) {
    for (const entry of await glob('*/', { cwd: objectsPath })) {
      const objectName = entry.replace(/[/\\]+$/, '');
      if (objectName.length > 0) {
        objectNames.add(objectName);
      }
    }
  }
  return Array.from(objectNames).sort();
}

// One object folder: its *.object-meta.xml (label, nameField) and its fields/*.field-meta.xml
async function collectSourceObjectDictionary(
  objectDir: string,
  objectName: string,
  valueSets: Record<string, string[]>,
  warnings: string[]
): Promise<ObjectDataDictionary> {
  const fields: Record<string, string>[] = [];
  const objectMeta = await readXmlFile(path.join(objectDir, `${objectName}.object-meta.xml`), warnings);
  const customObject = objectMeta?.CustomObject ?? null;

  // The Name of a custom object lives in the nameField of the object file, not in fields/
  const nameRow = customObject?.nameField ? buildNameFieldRow(customObject.nameField) : null;
  if (nameRow) {
    fields.push(nameRow);
  }

  const fieldFiles = await glob('fields/*.field-meta.xml', { cwd: objectDir, absolute: true });
  for (const fieldFile of fieldFiles.sort()) {
    const parsed = await readXmlFile(fieldFile, warnings);
    const field = parsed?.CustomField;
    if (!field) {
      continue;
    }
    const apiName = String(field.fullName || path.basename(fieldFile).replace('.field-meta.xml', ''));
    fields.push(buildSourceFieldRow(field, apiName, valueSets));
  }

  return {
    apiName: objectName,
    label: String(customObject?.label || objectName),
    custom: objectName.includes('__'),
    // Not in the metadata: the key prefix is assigned by the org
    keyPrefix: '',
    fields: fields.sort((a, b) => (a['API Name'] || '').localeCompare(b['API Name'] || '')),
  };
}

// Same columns as the org mode, so both modes produce the same sheets and can be diffed together
function buildSourceFieldRow(field: any, apiName: string, valueSets: Record<string, string[]>): Record<string, string> {
  return {
    'API Name': apiName,
    'Label': String(field.label || ''),
    'Type': formatSourceFieldType(field),
    'Required': yesNo(String(field.required ?? 'false') === 'true' || String(field.type || '') === 'MasterDetail'),
    'Unique': yesNo(String(field.unique ?? 'false') === 'true'),
    'External ID': yesNo(String(field.externalId ?? 'false') === 'true'),
    'Length/Precision': formatSourceLengthPrecision(field),
    'Reference To': formatSourceReferenceTo(field),
    'Picklist Values': formatSourcePicklistValues(field, valueSets),
    'Default Value': String(field.defaultValue || ''),
    'Formula': field.formula !== undefined ? String(field.formula) : formatSummaryFilter(field),
    'Help Text': String(field.inlineHelpText || ''),
    'Description': String(field.description || ''),
    'Custom': yesNo(apiName.endsWith('__c')),
  };
}

// The nameField of a custom object, as a virtual Name field row
function buildNameFieldRow(nameField: any): Record<string, string> {
  const type = String(nameField.type || '');
  const displayFormat = String(nameField.displayFormat || '');
  return {
    'API Name': NAME_FIELD_API_NAME,
    'Label': String(nameField.label || NAME_FIELD_API_NAME),
    'Type': type === 'AutoNumber' && displayFormat !== '' ? `AutoNumber (${displayFormat})` : type,
    // The Name of a record is always required in Salesforce
    'Required': 'Yes',
    'Unique': 'No',
    'External ID': 'No',
    'Length/Precision': type === 'Text' && nameField.length ? String(nameField.length) : '',
    'Reference To': '',
    'Picklist Values': '',
    'Default Value': '',
    'Formula': '',
    'Help Text': String(nameField.inlineHelpText || ''),
    'Description': String(nameField.description || ''),
    'Custom': 'No',
  };
}

// Formula(Text), Summary(SUM of Amount__c), or the metadata type as it is
function formatSourceFieldType(field: any): string {
  const type = String(field.type || '');
  if (field.formula !== undefined && type !== '') {
    return `Formula(${type})`;
  }
  if (type === 'Summary') {
    const operation = String(field.summaryOperation || '').toUpperCase();
    const summarizedField = field.summarizedField ? String(field.summarizedField) : '';
    if (operation === 'COUNT' || summarizedField === '') {
      return `Summary(${operation || 'COUNT'})`;
    }
    return `Summary(${operation} of ${summarizedField})`;
  }
  return type;
}

function formatSourceLengthPrecision(field: any): string {
  if (field.length !== undefined) {
    return String(field.length);
  }
  if (field.precision !== undefined) {
    return `${field.precision},${field.scale !== undefined ? field.scale : 0}`;
  }
  return '';
}

function formatSourceReferenceTo(field: any): string {
  const references = toArray(field.referenceTo).map((reference: any) => String(reference));
  if (references.length === 0) {
    return '';
  }
  const joined = references.join(', ');
  return field.relationshipName ? `${joined} (${field.relationshipName})` : joined;
}

// Same rendering as the org mode: active values joined with "; ", capped like a describe would be
function formatSourcePicklistValues(field: any, valueSets: Record<string, string[]>): string {
  const valueSet = field.valueSet;
  if (!valueSet) {
    return '';
  }
  let values: string[] = [];
  if (valueSet.valueSetName) {
    const referenced = valueSets[String(valueSet.valueSetName)];
    if (!referenced) {
      return t('dataDictionaryValueSetNotResolved', { valueSet: String(valueSet.valueSetName) });
    }
    values = referenced;
  } else {
    values = toArray(valueSet.valueSetDefinition?.value)
      .filter((value: any) => String(value?.isActive ?? 'true') !== 'false')
      .map((value: any) => String(value?.fullName || ''))
      .filter((value: string) => value !== '');
  }
  if (values.length === 0) {
    return '';
  }
  if (values.length > MAX_PICKLIST_VALUES_IN_CELL) {
    return `${values.slice(0, MAX_PICKLIST_VALUES_IN_CELL).join('; ')} (+${values.length - MAX_PICKLIST_VALUES_IN_CELL} more)`;
  }
  return values.join('; ');
}

// The filter of a roll-up summary, shown in the Formula column where a formula would be
function formatSummaryFilter(field: any): string {
  if (String(field.type || '') !== 'Summary') {
    return '';
  }
  const items = toArray(field.summaryFilterItems);
  if (items.length === 0) {
    return '';
  }
  const lines = items.map((item: any) => {
    const value = item?.value !== undefined && item.value !== '' ? ` "${item.value}"` : '';
    return `  ${item?.field || ''} ${item?.operation || ''}${value}`.trimEnd();
  });
  return `Filter:\n${lines.join('\n')}`;
}

async function collectSourceValidationRules(
  objectDir: string,
  objectName: string,
  warnings: string[]
): Promise<Record<string, string>[]> {
  const rows: Record<string, string>[] = [];
  const files = await glob('validationRules/*.validationRule-meta.xml', { cwd: objectDir, absolute: true });
  for (const file of files.sort()) {
    const rule = (await readXmlFile(file, warnings))?.ValidationRule;
    if (!rule) {
      continue;
    }
    rows.push({
      'Object': objectName,
      'Name': String(rule.fullName || path.basename(file).replace('.validationRule-meta.xml', '')),
      'Active': yesNo(String(rule.active ?? 'false') === 'true'),
      'Error Message': String(rule.errorMessage || ''),
      'Error Location': String(rule.errorDisplayField || ''),
      'Formula': String(rule.errorConditionFormula || ''),
      'Description': String(rule.description || ''),
    });
  }
  return rows;
}

async function collectSourceRecordTypes(
  objectDir: string,
  objectName: string,
  warnings: string[]
): Promise<Record<string, string>[]> {
  const rows: Record<string, string>[] = [];
  const files = await glob('recordTypes/*.recordType-meta.xml', { cwd: objectDir, absolute: true });
  for (const file of files.sort()) {
    const recordType = (await readXmlFile(file, warnings))?.RecordType;
    if (!recordType) {
      continue;
    }
    rows.push({
      'Object': objectName,
      'Developer Name': String(recordType.fullName || path.basename(file).replace('.recordType-meta.xml', '')),
      'Label': String(recordType.label || ''),
      'Active': yesNo(String(recordType.active ?? 'false') === 'true'),
      'Description': String(recordType.description || ''),
    });
  }
  return rows;
}

// Global and standard value sets of the package directory, so picklists referencing one are resolved
async function loadValueSets(objectsPath: string, warnings: string[]): Promise<Record<string, string[]>> {
  const valueSets: Record<string, string[]> = {};
  const parentDir = path.dirname(objectsPath);
  const sets: Array<{ folder: string; suffix: string; root: string }> = [
    { folder: 'globalValueSets', suffix: '.globalValueSet-meta.xml', root: 'GlobalValueSet' },
    { folder: 'standardValueSets', suffix: '.standardValueSet-meta.xml', root: 'StandardValueSet' },
  ];
  for (const set of sets) {
    const folder = path.join(parentDir, set.folder);
    if (!(await fs.pathExists(folder))) {
      continue;
    }
    const files = await glob(`*${set.suffix}`, { cwd: folder, absolute: true });
    for (const file of files) {
      const name = path.basename(file).replace(set.suffix, '');
      const parsed = (await readXmlFile(file, warnings))?.[set.root];
      if (!parsed) {
        continue;
      }
      valueSets[name] = toArray(parsed.customValue)
        .filter((customValue: any) => String(customValue?.isActive ?? 'true') !== 'false')
        .map((customValue: any) => String(customValue?.fullName || ''))
        .filter((value: string) => value !== '');
    }
  }
  return valueSets;
}

// An unreadable metadata file is a warning and is skipped: one broken file never aborts the run
async function readXmlFile(file: string, warnings: string[]): Promise<any | null> {
  if (!(await fs.pathExists(file))) {
    return null;
  }
  try {
    const content = await fs.readFile(file, 'utf8');
    const valid = XMLValidator.validate(content as string);
    if (valid !== true) {
      throw new Error(valid?.err?.msg || 'invalid XML');
    }
    return xmlParser.parse(content as string);
  } catch (e) {
    warnings.push(t('dataDictionarySourceFileUnreadable', { file, error: (e as Error).message }));
    return null;
  }
}

function toArray(value: any): any[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

const yesNo = (value: boolean): string => (value ? 'Yes' : 'No');
