import { PromisePool } from '@supercharge/promise-pool';
import { Connection } from '@salesforce/core';
import c from 'chalk';
import { glob } from './globUtils.js';
import * as path from 'path';
import { AGENT_AUTHORING_BUNDLE_TYPE, AGENT_DEFINITION_TYPE } from './agentUtils.js';
import { soqlQuery, soqlQueryTooling } from './apiUtils.js';
import { resolveFilesToMetadataKeys } from './backpromoteGitUtils.js';
import { t } from './i18n.js';
import { uxLog } from './index.js';
import { isStandardObjectName, parseCustomObjectName, soqlString } from './metadataDepsUtils.js';
import { listMetadataComponents } from './metadataListingUtils.js';
import { getSourceFieldName, listOrgUserPermissions } from './profileUtils.js';
import { getSfdxProjectPackageDirectories, PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS } from './projectUtils.js';
import { parseXmlFile } from './xmlUtils.js';

// Comparison of the components a Profile file refers to with the ones an org has, for
// hardis:project:audit:profile-references. Read-only: neither the org nor the Profile is changed.

// Metadata type of the component referred to, or UserPermission, which is not a metadata type
type ReferenceType = string;

interface ProfileSection {
  // Name of the section in the report
  label: string;
  section: string;
  element: string;
  type: ReferenceType;
}

export interface ProfileReference {
  profile: string;
  section: string;
  item: string;
  type: ReferenceType;
}

// missing: not in the org, and the project can not deploy it
// only-in-local-sources: not in the org, but the project can deploy it: fine if it is deployed with the Profile
// not-verified: the org could not tell
export type ProfileReferenceStatus = 'missing' | 'only-in-local-sources' | 'not-verified';

export interface ProfileReferenceIssue {
  profile: string;
  section: string;
  item: string;
  status: ProfileReferenceStatus;
}

export interface ProfileSectionSummary {
  section: string;
  total: number;
  missing: number;
  onlyInLocalSources: number;
  notVerified: number;
}

// What the org answered for a type. When complete is false, a name that is not in the list may exist
interface OrgNames {
  names: Set<string>;
  complete: boolean;
}

interface OrgFields {
  names: Set<string>;
  // Objects whose fields could not all be read
  unreadObjects: Set<string>;
}

interface NamesQuery {
  tooling: boolean;
  soql: string;
  toName: (record: any) => string;
}

export interface OrgReferences {
  byType: Map<ReferenceType, OrgNames>;
  objects: OrgNames;
  fields: OrgFields;
  // Type:Name keys of what the Admin Profile of the org refers to. null when it could not be read
  adminProfileKeys: Set<string> | null;
}

const PROFILE_SECTIONS: ProfileSection[] = [
  { label: 'agentAccesses', section: 'agentAccesses', element: 'agentName', type: 'Bot' },
  { label: 'applicationVisibilities', section: 'applicationVisibilities', element: 'application', type: 'CustomApplication' },
  { label: 'categoryGroupVisibilities', section: 'categoryGroupVisibilities', element: 'dataCategoryGroup', type: 'DataCategoryGroup' },
  { label: 'classAccesses', section: 'classAccesses', element: 'apexClass', type: 'ApexClass' },
  { label: 'customMetadataTypeAccesses', section: 'customMetadataTypeAccesses', element: 'name', type: 'CustomObject' },
  { label: 'customPermissions', section: 'customPermissions', element: 'name', type: 'CustomPermission' },
  { label: 'customSettingAccesses', section: 'customSettingAccesses', element: 'name', type: 'CustomObject' },
  { label: 'externalDataSourceAccesses', section: 'externalDataSourceAccesses', element: 'externalDataSource', type: 'ExternalDataSource' },
  { label: 'fieldPermissions', section: 'fieldPermissions', element: 'field', type: 'CustomField' },
  { label: 'flowAccesses', section: 'flowAccesses', element: 'flow', type: 'Flow' },
  { label: 'layoutAssignments (layout)', section: 'layoutAssignments', element: 'layout', type: 'Layout' },
  { label: 'layoutAssignments (recordType)', section: 'layoutAssignments', element: 'recordType', type: 'RecordType' },
  { label: 'loginFlows (flow)', section: 'loginFlows', element: 'flow', type: 'Flow' },
  { label: 'loginFlows (vfFlowPage)', section: 'loginFlows', element: 'vfFlowPage', type: 'ApexPage' },
  { label: 'objectPermissions', section: 'objectPermissions', element: 'object', type: 'CustomObject' },
  { label: 'pageAccesses', section: 'pageAccesses', element: 'apexPage', type: 'ApexPage' },
  { label: 'recordTypeVisibilities', section: 'recordTypeVisibilities', element: 'recordType', type: 'RecordType' },
  { label: 'servicePresenceStatusAccesses', section: 'servicePresenceStatusAccesses', element: 'servicePresenceStatus', type: 'ServicePresenceStatus' },
  { label: 'tabVisibilities', section: 'tabVisibilities', element: 'tab', type: 'CustomTab' },
  { label: 'userPermissions', section: 'userPermissions', element: 'name', type: 'UserPermission' },
];

// The Metadata API list misses some components of managed packages, that these queries return
const NAMES_QUERIES: Record<ReferenceType, NamesQuery> = {
  ApexClass: {
    tooling: true,
    soql: 'SELECT Name, NamespacePrefix FROM ApexClass',
    toName: (record) => withNamespace(record, record.Name),
  },
  ApexPage: {
    tooling: true,
    soql: 'SELECT Name, NamespacePrefix FROM ApexPage',
    toName: (record) => withNamespace(record, record.Name),
  },
  CustomPermission: {
    tooling: false,
    soql: 'SELECT DeveloperName, NamespacePrefix FROM CustomPermission',
    toName: (record) => withNamespace(record, record.DeveloperName),
  },
  Layout: {
    tooling: true,
    soql: 'SELECT Name, NamespacePrefix, TableEnumOrId, EntityDefinition.QualifiedApiName FROM Layout',
    toName: (record) => `${record.EntityDefinition?.QualifiedApiName || record.TableEnumOrId}-${withNamespace(record, record.Name)}`,
  },
  RecordType: {
    tooling: false,
    soql: 'SELECT SobjectType, DeveloperName, NamespacePrefix FROM RecordType',
    toName: (record) => `${record.SobjectType}.${withNamespace(record, record.DeveloperName)}`,
  },
};
// Types whose query returns every component: listing them too would only take longer
const QUERY_ONLY_TYPES: ReferenceType[] = ['ApexClass', 'ApexPage', 'CustomPermission'];

// From API 68.0 an Agentforce agent is not a Bot any more, and the project holds its authoring bundle
const AGENT_TYPES: ReferenceType[] = ['Bot', AGENT_DEFINITION_TYPE, AGENT_AUTHORING_BUNDLE_TYPE];

// The API only returns the standard tabs the running user can see: they can not be checked
const STANDARD_TAB_PREFIX = 'standard-';
// Files of the local sources that can hold a component a Profile refers to
const LOCAL_SOURCES_PATTERN =
  '**/*.{aiAgentDefinition,app,bot,bundle,cls,customPermission,dataSource,datacategorygroup,field,flow,layout,object,page,recordType,servicePresenceStatus,tab}-meta.xml';
const LOCAL_CONTENT_PATTERN = '**/*.{cls,page}';
// System Administrator, in every org
const ADMIN_PROFILE = 'Admin';
const OBJECTS_PER_QUERY = 100;
// The time is per object, and an org can have hundreds of them in a Profile
const FIELD_QUERIES_CONCURRENCY = 10;

export function getProfileName(profileFile: string): string {
  return decodeName(path.basename(profileFile).replace(/\.profile-meta\.xml$/, ''));
}

export async function readProfileReferences(profileFile: string): Promise<ProfileReference[]> {
  const profileXml = await parseXmlFile(profileFile);
  return extractProfileReferences(getProfileName(profileFile), profileXml);
}

// The components a parsed Profile refers to, each of them once per section
export function extractProfileReferences(profile: string, profileXml: any): ProfileReference[] {
  const references: ProfileReference[] = [];
  for (const { label, section, element, type } of PROFILE_SECTIONS) {
    const items = new Set<string>();
    // A parsed file has arrays everywhere, a Profile read from the org only where there are several values
    for (const entry of toArray(profileXml?.Profile?.[section])) {
      const item = String(toArray(entry?.[element])[0] ?? '').trim();
      if (item && !(type === 'CustomTab' && item.startsWith(STANDARD_TAB_PREFIX))) {
        items.add(item);
      }
    }
    references.push(...[...items].sort().map((item) => ({ profile, section: label, item, type })));
  }
  return references;
}

// Asks the org about the types the references need, always fresh: a cached list would report as
// missing what was deployed since. A type that can not be read only makes its references not verified.
export async function readOrgReferences(conn: Connection, references: ProfileReference[], commandThis: any): Promise<OrgReferences> {
  const fields = itemsOfType(references, 'CustomField');
  const objectNames = [
    ...new Set([...itemsOfType(references, 'CustomObject'), ...fields.map(objectOfField), ...itemsOfType(references, 'RecordType').map(objectOfRecordType)]),
  ];
  const otherTypes = [...new Set(references.map((reference) => reference.type))].filter(
    (type) => type !== 'CustomField' && type !== 'CustomObject'
  );
  const [objects, ...others] = await Promise.all([
    readOrgObjects(conn, objectNames, commandThis),
    ...otherTypes.map((type) => readOrgNames(conn, type, commandThis)),
  ]);
  const org: OrgReferences = {
    byType: new Map(otherTypes.map((type, index) => [type, others[index]])),
    objects,
    fields: await readOrgFields(conn, fields, objects, commandThis),
    adminProfileKeys: new Set(),
  };
  // Some standard names of a Profile are unknown to the queries and describes: Case.ClosedOnCreate, objects
  // of features... The Profiles of the org have them, so one is read when there is something left to find.
  if (references.some((reference) => getPresence(reference.type, reference.item, org) !== 'present')) {
    org.adminProfileKeys = await readAdminProfileKeys(conn, commandThis);
  }
  return org;
}

// Type:Name keys, normalized, of the components of the package directories
export async function readLocalComponentKeys(cwd = process.cwd()): Promise<Set<string>> {
  const files: string[] = [];
  for (const { path: packageDir, fullPath } of await getSfdxProjectPackageDirectories(cwd)) {
    const found = await glob([LOCAL_SOURCES_PATTERN, LOCAL_CONTENT_PATTERN], {
      cwd: fullPath,
      ignore: PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS,
    });
    files.push(...found.map((file) => path.join(packageDir, file)));
  }
  return new Set([...resolveFilesToMetadataKeys(files).values()].flat().map(normalizeName));
}

// The references the org does not have, or could not tell about
export function findProfileReferenceIssues(
  references: ProfileReference[],
  org: OrgReferences,
  localKeys: Set<string>
): ProfileReferenceIssue[] {
  const issues: ProfileReferenceIssue[] = [];
  for (const { profile, section, item, type } of references) {
    const presence = getPresence(type, item, org);
    if (presence === 'present') {
      continue;
    }
    const status = presence === 'unknown' ? 'not-verified' : isDeployableFromSources(type, item, org, localKeys) ? 'only-in-local-sources' : 'missing';
    issues.push({ profile, section, item, status });
  }
  return issues;
}

// One line per section used by at least one Profile, all Profiles together
export function summarizeProfileReferences(references: ProfileReference[], issues: ProfileReferenceIssue[]): ProfileSectionSummary[] {
  return PROFILE_SECTIONS.map(({ label }) => {
    const sectionIssues = issues.filter((issue) => issue.section === label);
    const countStatus = (status: ProfileReferenceStatus) => sectionIssues.filter((issue) => issue.status === status).length;
    return {
      section: label,
      total: references.filter((reference) => reference.section === label).length,
      missing: countStatus('missing'),
      onlyInLocalSources: countStatus('only-in-local-sources'),
      notVerified: countStatus('not-verified'),
    };
  }).filter((summary) => summary.total > 0);
}

function itemsOfType(references: ProfileReference[], type: ReferenceType): string[] {
  return [...new Set(references.filter((reference) => reference.type === type).map((reference) => reference.item))];
}

function objectOfField(field: string): string {
  return field.split('.')[0];
}

// The record types of person accounts are named after an object that does not exist
function objectOfRecordType(recordType: string): string {
  const object = objectOfField(recordType);
  return object === 'PersonAccount' ? 'Account' : object;
}

async function readOrgObjects(conn: Connection, objectNames: string[], commandThis: any): Promise<OrgNames> {
  const result: OrgNames = { names: new Set(), complete: true };
  for (let i = 0; i < objectNames.length; i += OBJECTS_PER_QUERY) {
    const names = objectNames.slice(i, i + OBJECTS_PER_QUERY).map(soqlString).join(',');
    try {
      const res = await soqlQueryTooling(`SELECT QualifiedApiName FROM EntityDefinition WHERE QualifiedApiName IN (${names})`, conn);
      addNames(result.names, res.records.map((record: any) => record.QualifiedApiName));
    } catch (e: any) {
      result.complete = false;
      warnNotReadable('CustomObject', e, commandThis);
    }
  }
  return result;
}

async function readOrgNames(conn: Connection, type: ReferenceType, commandThis: any): Promise<OrgNames> {
  const names = new Set<string>();
  let complete = true;
  // When a source fails, the names given by the others still count
  for (const result of await Promise.allSettled(readNameSources(conn, type))) {
    if (result.status === 'fulfilled') {
      addNames(names, result.value);
    } else {
      complete = false;
      warnNotReadable(type, result.reason, commandThis);
    }
  }
  // An org always has user permissions: none means that the describe did not give them
  return { names, complete: complete && (type !== 'UserPermission' || names.size > 0) };
}

// The reads that give together the names an org has for a type
function readNameSources(conn: Connection, type: ReferenceType): Promise<string[]>[] {
  if (type === 'UserPermission') {
    return [listOrgUserPermissions(conn).then((permissions) => [...permissions])];
  }
  const sources: Promise<string[]>[] = [];
  if (!QUERY_ONLY_TYPES.includes(type)) {
    sources.push(listNames(conn, type));
  }
  if (type === 'Bot') {
    // Below API 68.0 this type does not exist, and the agents are in the Bot list
    sources.push(listNames(conn, AGENT_DEFINITION_TYPE, true));
  }
  const query = NAMES_QUERIES[type];
  if (query) {
    const records = query.tooling ? soqlQueryTooling(query.soql, conn) : soqlQuery(query.soql, conn);
    sources.push(records.then((res) => res.records.map((record: any) => query.toName(record))));
  }
  return sources;
}

async function listNames(conn: Connection, type: ReferenceType, optional = false): Promise<string[]> {
  const listed = (await listMetadataComponents(conn, type, undefined, { refresh: true })).value;
  if (listed === null && !optional) {
    throw new Error(t('metadataTypeNotListableByOrg'));
  }
  return (listed || []).map((component) => component.fullName);
}

// The fields are read object by object: listing the CustomField metadata of a large org takes longer
async function readOrgFields(conn: Connection, fields: string[], objects: OrgNames, commandThis: any): Promise<OrgFields> {
  const result: OrgFields = { names: new Set(), unreadObjects: new Set() };
  const fieldsByObject = new Map<string, string[]>();
  for (const field of fields) {
    const object = objectOfField(field);
    if (!objects.complete || objects.names.has(normalizeName(object))) {
      fieldsByObject.set(object, [...(fieldsByObject.get(object) || []), field]);
    }
  }
  const unreadObjects: string[] = [];
  await PromisePool.withConcurrency(FIELD_QUERIES_CONCURRENCY)
    .for([...fieldsByObject])
    .process(async ([object, objectFields]) => {
      const { names, complete } = await readObjectFields(conn, object, objectFields);
      addNames(result.names, names);
      if (!complete) {
        unreadObjects.push(object);
        result.unreadObjects.add(normalizeName(object));
      }
    });
  if (unreadObjects.length > 0) {
    uxLog('warning', commandThis, c.yellow(t('objectFieldsCouldNotBeRead', { objects: unreadObjects.sort().join(', ') })));
  }
  return result;
}

// FieldDefinition knows every field of most objects. The describe is a second source for the fields it
// does not return, but it hides the ones the connected user can not see: it never proves that a field is missing.
async function readObjectFields(conn: Connection, object: string, fields: string[]): Promise<{ names: string[]; complete: boolean }> {
  const names: string[] = [];
  try {
    const res = await soqlQueryTooling(
      `SELECT QualifiedApiName FROM FieldDefinition WHERE EntityDefinition.QualifiedApiName = ${soqlString(object)}`,
      conn
    );
    names.push(...res.records.map((record: any) => `${object}.${record.QualifiedApiName}`));
  } catch {
    // Some objects refuse this query
  }
  const complete = names.length > 0;
  const known = new Set(names.map(normalizeName));
  if (fields.some((field) => !known.has(normalizeName(field)))) {
    try {
      names.push(...(await conn.describe(object)).fields.map((field) => `${object}.${field.name}`));
    } catch {
      // Some objects can not be described
    }
  }
  return { names, complete };
}

// The Metadata API gives the whole Profile, with the names a deployment expects
async function readAdminProfileKeys(conn: Connection, commandThis: any): Promise<Set<string> | null> {
  try {
    const profile = toArray(await conn.metadata.read('Profile', ADMIN_PROFILE))[0];
    const keys = extractProfileReferences(ADMIN_PROFILE, { Profile: profile }).map(({ type, item }) => normalizeName(`${type}:${item}`));
    if (keys.length > 0) {
      return new Set(keys);
    }
    throw new Error(t('noProfileFoundInOrg'));
  } catch (e: any) {
    warnNotReadable(`Profile ${ADMIN_PROFILE}`, e, commandThis);
    return null;
  }
}

// Whether deploying the local sources can add the component in the org. Projects also hold retrieved files of
// standard and managed components: only the feature or the package they come from can add these.
function isDeployableFromSources(type: ReferenceType, item: string, org: OrgReferences, localKeys: Set<string>): boolean {
  const sourceItem = type === 'CustomField' ? getSourceFieldName(item) : item;
  const sourceTypes = type === 'Bot' ? AGENT_TYPES : [type];
  if (!sourceTypes.some((sourceType) => localKeys.has(normalizeName(`${sourceType}:${sourceItem}`)))) {
    return false;
  }
  const separator = type === 'Layout' ? '-' : type === 'CustomField' || type === 'RecordType' ? '.' : null;
  const name = separator ? sourceItem.slice(sourceItem.indexOf(separator) + 1) : sourceItem;
  if (isManagedName(name) || (type === 'CustomObject' && isStandardObjectName(name))) {
    return false;
  }
  const object = separator ? item.split(separator)[0] : null;
  if (!object || !(isStandardObjectName(object) || isManagedName(object))) {
    return true;
  }
  return !isStandardName(type, name) && !isObjectAbsent(type, item, object, org);
}

function isManagedName(name: string): boolean {
  return parseCustomObjectName(name).namespace !== undefined;
}

function isObjectAbsent(type: ReferenceType, item: string, object: string, org: OrgReferences): boolean {
  if (type === 'Layout') {
    // Some layouts are not named after an object (CaseClose-, Global-): the other layouts of the org tell
    const layouts = org.byType.get(type);
    return layouts?.complete === true && ![...layouts.names].some((name) => name.startsWith(`${normalizeName(object)}-`));
  }
  return getPresence('CustomObject', type === 'RecordType' ? objectOfRecordType(item) : object, org) === 'absent';
}

function getPresence(type: ReferenceType, item: string, org: OrgReferences): 'present' | 'absent' | 'unknown' {
  const name = normalizeName(item);
  if (org.adminProfileKeys?.has(normalizeName(`${type}:${item}`))) {
    return 'present';
  }
  const presence = getQueriedPresence(type, item, name, org);
  // Without the Admin Profile, a standard name the queries do not know can still exist
  return presence === 'absent' && org.adminProfileKeys === null && isStandardName(type, name) ? 'unknown' : presence;
}

function isStandardName(type: ReferenceType, name: string): boolean {
  return type === 'UserPermission' || (type === 'CustomObject' && !name.includes('__')) || (type === 'CustomField' && !name.split('.').pop()?.includes('__'));
}

function getQueriedPresence(type: ReferenceType, item: string, name: string, org: OrgReferences): 'present' | 'absent' | 'unknown' {
  if (type === 'CustomField') {
    if (org.fields.names.has(name)) {
      return 'present';
    }
    const object = normalizeName(objectOfField(item));
    return org.fields.unreadObjects.has(object) ? 'unknown' : 'absent';
  }
  const orgNames = type === 'CustomObject' ? org.objects : org.byType.get(type);
  if (orgNames?.names.has(name)) {
    return 'present';
  }
  return orgNames?.complete ? 'absent' : 'unknown';
}

function toArray(value: any): any[] {
  return Array.isArray(value) ? value : value == null ? [] : [value];
}

function addNames(names: Set<string>, toAdd: string[]): void {
  toAdd.forEach((name) => names.add(normalizeName(name)));
}

function withNamespace(record: any, name: string): string {
  return record.NamespacePrefix ? `${record.NamespacePrefix}__${name}` : name;
}

// Names are not case sensitive, and layout names can be URL encoded in one place and not in the other
function normalizeName(name: string): string {
  return decodeName(name).toLowerCase();
}

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function warnNotReadable(type: string, error: any, commandThis: any): void {
  uxLog('warning', commandThis, c.yellow(t('orgTypeCouldNotBeRead', { type, error: error?.message || error })));
}
