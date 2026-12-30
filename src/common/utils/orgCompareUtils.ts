// Retrieve items of an org away from the project sources, and compare them with the repository.
import type { SourceComponent } from '@salesforce/source-deploy-retrieve';
import { XMLParser } from 'fast-xml-parser';
import * as path from 'path';
import { isDeepStrictEqual } from 'util';
import { getApiVersion, getEnvVar } from '../../config/index.js';
import { isBinaryMetadataFile, sameFileContent, toMetadataKey } from './backpromoteRules.js';
import fs from './fsUtils.js';
import { execSfdxJson, findJsonInString } from './index.js';
import { writePackageXmlFile } from './xmlUtils.js';

/** The CLI calls of a retrieve, replaced by fakes in the unit tests */
export interface BlankProjectRetrieveRunners {
  /** JSON result of `sf project retrieve start`, run with cwd set to the blank project */
  retrieve: (command: string, cwd: string, commandThis: any) => Promise<any>;
  /** Creates <runDir>/sfdx-hardis-blank-project and returns its path */
  createBlankProject: (runDir: string) => Promise<string>;
}

interface ItemXml {
  content: unknown;
  apiVersion: number;
}

/** Parsed XML by file: thousands of labels can share one file */
type ParsedFiles = Map<string, any>;

/**
 * Tags of an item that a deployment can not change, so a difference on them is no reason to deploy.
 * UserAccessPolicy: every deployment puts the status back to Design, whatever the file says.
 */
const TAGS_NOT_DEPLOYED: Record<string, string[]> = {
  UserAccessPolicy: ['status'],
};

/** Tags that are always empty and mean something by being there (the sharedTo of a list view, of a sharing rule...) */
const TAGS_MEANINGFUL_WHEN_EMPTY = new Set(['allInternalUsers', 'allCustomerPortalUsers', 'allPartnerUsers']);

/**
 * Values keep their spaces (a Flow can hold a separator made of one space) and comments are dropped. The
 * parser of source-deploy-retrieve does the opposite: a changed space would be seen as identical, and a
 * comment as a difference with the org for ever. htmlEntities also decodes the characters written as a
 * code (&#39;), which one side can use and not the other.
 */
const ITEM_XML_PARSER = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  htmlEntities: true,
  processEntities: { maxTotalExpansions: Infinity } as any,
});

/** What the comparison says of one item. noSource: the repository has no file for it */
export type OrgComparisonStatus = 'same' | 'different' | 'missingInOrg' | 'noSource' | 'failed';

/** The .forceignore of the standard `sf project generate` template */
const RETRIEVE_PROJECT_FORCEIGNORE = `# List files or directories below to ignore them when running force:source:push, force:source:pull, and force:source:status
# More information: https://developer.salesforce.com/docs/atlas.en-us.sfdx_dev.meta/sfdx_dev/sfdx_dev_exclude_source.htm
#

package.xml

# LWC configuration files
**/jsconfig.json
**/.eslintrc.json

# LWC Jest
**/__tests__/**

node_modules/
`;

/**
 * Creates <runDir>/sfdx-hardis-blank-project with the two files `sf project retrieve start` reads:
 * the sfdx-project.json and the .forceignore of the standard template. Written directly rather than
 * with `sf project generate`, which starts a Salesforce CLI process of its own (10 seconds or more on
 * Windows) on every retrieve that the cache cannot serve. The source API version is the one of the
 * retrieve manifest.
 */
export async function createRetrieveProject(runDir: string, apiVersion: string = getApiVersion()): Promise<string> {
  const projectDir = path.join(runDir, 'sfdx-hardis-blank-project');
  await fs.ensureDir(path.join(projectDir, 'force-app'));
  const project = {
    packageDirectories: [{ path: 'force-app', default: true }],
    name: 'sfdx-hardis-blank-project',
    namespace: '',
    sfdcLoginUrl: 'https://login.salesforce.com',
    sourceApiVersion: apiVersion,
  };
  await fs.writeFile(path.join(projectDir, 'sfdx-project.json'), JSON.stringify(project, null, 2) + '\n', 'utf8');
  await fs.writeFile(path.join(projectDir, '.forceignore'), RETRIEVE_PROJECT_FORCEIGNORE, 'utf8');
  return projectDir;
}

/**
 * Retrieve items in source format into a blank sfdx project created in runDir. The project sources are
 * never touched: `sf project retrieve start --output-dir` refuses a folder outside the project, and drops
 * what its .forceignore excludes.
 */
export async function retrieveIntoBlankProject(options: {
  runDir: string;
  packageContent: Record<string, string[]>;
  username: string;
  commandThis: any;
  apiVersion?: string;
  runners?: Partial<BlankProjectRetrieveRunners>;
}): Promise<{ retrieved: any; projectDir: string }> {
  const createBlankProject = options.runners?.createBlankProject || ((runDir: string) => createRetrieveProject(runDir, options.apiVersion));
  const retrieve = options.runners?.retrieve || runRetrieve;
  const projectDir = await createBlankProject(options.runDir);
  const manifest = path.join(options.runDir, 'retrieve-package.xml');
  await writePackageXmlFile(manifest, options.packageContent, options.apiVersion);
  const command = `sf project retrieve start --manifest "${manifest}" -o ${options.username} --wait ${getEnvVar('SFDX_RETRIEVE_WAIT_MINUTES') || '60'} --json`;
  return { retrieved: await retrieve(command, projectDir, options.commandThis), projectDir };
}

export async function runRetrieve(command: string, cwd: string, commandThis: any): Promise<any> {
  return execSfdxJson(command, commandThis, { fail: false, output: false, cwd });
}

/** What the CLI and Salesforce answered when a retrieve went wrong, without the items the org does not have */
export function describeRetrieveProblems(retrieved: any): string {
  // execSfdxJson gives the JSON of a failed command as a text, in errorMessage
  const failure = retrieved?.errorMessage ? findJsonInString(String(retrieved.errorMessage)) : null;
  const problems = [
    retrieved?.message,
    failure?.message,
    retrieved?.result?.errorMessage,
    ...listRetrieveMessages(retrieved).filter((message) => !message.includes('cannot be found')),
  ].filter((problem) => typeof problem === 'string' && problem !== '');
  if (problems.length === 0 && retrieved?.errorMessage) {
    problems.push(String(retrieved.errorMessage).trim().substring(0, 2000));
  }
  return [...new Set(problems)].join('\n');
}

/** Source components of the items a package.xml lists, found in the given folders */
export async function loadManifestComponents(manifestPath: string, sourcePaths: string[]): Promise<SourceComponent[]> {
  const { ComponentSet } = await import('@salesforce/source-deploy-retrieve');
  const resolveSourcePaths = sourcePaths.filter((directory) => fs.existsSync(directory));
  const componentSet = await ComponentSet.fromManifest({ manifestPath, resolveSourcePaths, forceAddWildcards: true });
  return componentSet.getSourceComponents().toArray();
}

/**
 * Compare items of the repository, as its files are now, with the ones just retrieved from the org.
 * When in doubt an item is different: it is then deployed for nothing, never left out by mistake.
 */
export async function compareItemsWithRetrieve(options: {
  packageContent: Record<string, string[]>;
  repositoryComponents: SourceComponent[];
  orgComponents: SourceComponent[];
  retrieved: any;
}): Promise<Map<string, OrgComparisonStatus>> {
  const repositoryByKey = groupByKey(options.repositoryComponents);
  const orgByKey = groupByKey(options.orgComponents);
  const notFound = listItemsNotFoundInOrg(options.retrieved);
  const parsedFiles: ParsedFiles = new Map();
  const statuses = new Map<string, OrgComparisonStatus>();
  for (const [type, members] of Object.entries(options.packageContent)) {
    for (const member of members) {
      const key = toMetadataKey(type, member);
      const lookupKey = normalizeKey(type, member);
      const repositoryItem = repositoryByKey.get(lookupKey);
      const orgItem = orgByKey.get(lookupKey);
      if (!repositoryItem) {
        statuses.set(key, 'noSource');
      } else if (orgItem) {
        statuses.set(key, (await isSameItem(repositoryItem, orgItem, parsedFiles)) ? 'same' : 'different');
      } else {
        // The whole parent came back from the org without this child: the org does not have it
        const parent = repositoryItem[0].parent;
        const parentInOrg = parent !== undefined && orgByKey.has(normalizeKey(parent.type.name, parent.fullName));
        statuses.set(key, notFound.has(lookupKey) || parentInOrg ? 'missingInOrg' : 'failed');
      }
    }
  }
  return statuses;
}

/** Items Salesforce answered it does not have: nothing else proves that an item is absent from the org */
function listItemsNotFoundInOrg(retrieved: any): Set<string> {
  const files = [retrieved?.result?.files || []].flat();
  const texts = [...files.map((file: any) => file?.error), ...listRetrieveMessages(retrieved), retrieved?.message];
  const notFound = new Set<string>();
  for (const text of texts) {
    if (typeof text !== 'string') {
      continue;
    }
    for (const match of text.matchAll(/Entity of type '([^']+)' named '(.+?)' cannot be found/g)) {
      notFound.add(normalizeKey(match[1], match[2]));
    }
  }
  return notFound;
}

/** Problems Salesforce attached to the result of a retrieve */
function listRetrieveMessages(retrieved: any): string[] {
  return [retrieved?.result?.messages || []]
    .flat()
    .map((message: any) => message?.problem ?? message)
    .filter((message: any) => typeof message === 'string');
}

/** The children are added too: a manifest listing a parent and its child gives the component of the parent only */
function groupByKey(components: SourceComponent[]): Map<string, SourceComponent[]> {
  const byKey = new Map<string, SourceComponent[]>();
  for (const component of components.flatMap((item) => [item, ...item.getChildren()])) {
    const key = normalizeKey(component.type.name, component.fullName);
    byKey.set(key, [...(byKey.get(key) || []), component]);
  }
  return byKey;
}

// A layout can be named with encoded characters in one place and plain ones in the other
function normalizeKey(type: string, name: string): string {
  const plainName = decodeCharacterCodes(name);
  try {
    return toMetadataKey(type, decodeURIComponent(plainName));
  } catch {
    return toMetadataKey(type, plainName);
  }
}

/** source-deploy-retrieve leaves the characters written as a code (&#233;) in the name of a child item */
function decodeCharacterCodes(name: string): string {
  return name.replace(/&#(?:x([0-9a-f]{1,5})|(\d{1,6}));/gi, (_code, hexadecimal, decimal) =>
    String.fromCodePoint(hexadecimal ? parseInt(hexadecimal, 16) : parseInt(decimal, 10))
  );
}

async function isSameItem(repositoryComponents: SourceComponent[], orgComponents: SourceComponent[], parsedFiles: ParsedFiles): Promise<boolean> {
  const repository = await readItem(repositoryComponents, parsedFiles);
  const org = await readItem(orgComponents, parsedFiles);
  // A child item (field, list view, sharing rule...) that only the org has is not removed by a deployment: no difference
  for (const [name, xml] of repository.xml) {
    const orgXml = org.xml.get(name);
    if (!orgXml || !isSameXmlValue(xml.content, orgXml.content)) {
      return false;
    }
    // A higher API version in the repository is a wanted upgrade, a lower one is not a reason to deploy
    if (xml.apiVersion > orgXml.apiVersion) {
      return false;
    }
  }
  // A deployed bundle replaces the one of the org, so both must hold the same files
  if (repository.contents.size !== org.contents.size) {
    return false;
  }
  for (const [name, file] of repository.contents) {
    const orgFile = org.contents.get(name);
    if (!orgFile || !(await isSameFile(file, orgFile))) {
      return false;
    }
  }
  return true;
}

/**
 * Same values on both sides. A tag that is empty in the org and absent from the repository is no difference.
 * The opposite is one: the empty tag can be there to clear a value. An undefined value is a xsi:nil tag.
 * A few tags are always empty (allInternalUsers): having one or not is a difference.
 */
function isSameXmlValue(repository: unknown, org: unknown): boolean {
  if (Array.isArray(repository) && Array.isArray(org)) {
    return repository.length === org.length && repository.every((value, index) => isSameXmlValue(value, org[index]));
  }
  if (!isTagGroup(repository) || !isTagGroup(org)) {
    return isDeepStrictEqual(repository, org);
  }
  return [...new Set([...Object.keys(repository), ...Object.keys(org)])].every((tag) => {
    if (TAGS_MEANINGFUL_WHEN_EMPTY.has(tag)) {
      return repository[tag] === org[tag];
    }
    if (repository[tag] === undefined) {
      return org[tag] === undefined || org[tag] === '';
    }
    if (repository[tag] === '' && org[tag] === undefined) {
      return tag in org;
    }
    return isSameXmlValue(repository[tag], org[tag]);
  });
}

function isTagGroup(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** XML of an item and of its child items once parsed, and its other files by relative path */
async function readItem(components: SourceComponent[], parsedFiles: ParsedFiles): Promise<{ xml: Map<string, ItemXml>; contents: Map<string, string> }> {
  const xml = new Map<string, ItemXml>();
  const contents = new Map<string, string>();
  for (const component of components) {
    const children = component.getChildren();
    // Children written in the file of their parent (sharing rules, labels...) are compared one by one, not with it
    const childTags = new Set(children.filter((child) => child.xml === component.xml).map((child) => child.type.xmlElementName));
    const xmlFiles = new Set<string>();
    for (const item of [component, ...children]) {
      if (item.xml?.endsWith('.xml')) {
        xml.set(normalizeKey(item.type.name, item.fullName), await readItemXml(item, item.xml, parsedFiles, item === component ? childTags : undefined));
        xmlFiles.add(item.xml);
      }
    }
    // Everything else is compared as files, the JSON descriptor of an Experience Cloud item included
    const otherFiles = [...(component.xml ? [component.xml] : []), ...(component.content ? component.walkContent() : [])];
    const root = path.dirname(component.content || component.xml || '');
    for (const file of otherFiles.filter((otherFile) => !xmlFiles.has(otherFile) && !isLocalOnlyFile(otherFile))) {
      contents.set(path.relative(root, file).replace(/\\/g, '/'), file);
    }
  }
  return { xml, contents };
}

/** XML of an item: its own file, or its part of the file of its parent (a custom label...) */
async function readItemXml(item: SourceComponent, xmlFile: string, parsedFiles: ParsedFiles, childTags?: Set<string | undefined>): Promise<ItemXml> {
  const parsedXml = parsedFiles.get(xmlFile) ?? ITEM_XML_PARSER.parse(await fs.readFile(xmlFile, 'utf8'));
  parsedFiles.set(xmlFile, parsedXml);
  if (item.parent && !(item.type.name in parsedXml)) {
    // No root tag here: every attribute and text belongs to a value of the item
    return { content: normalizeXmlValue(findChildXml(item, parsedXml)), apiVersion: 0 };
  }
  return readFileXml(parsedXml, childTags);
}

/** Part of a child item in the parsed file of its parent. Its name is compared decoded, as ITEM_XML_PARSER gives it */
function findChildXml(item: SourceComponent, parsedParentXml: any): any {
  const { uniqueIdElement, xmlElementName } = item.type;
  if (uniqueIdElement && xmlElementName) {
    const name = decodeCharacterCodes(item.name);
    const siblings = [parsedParentXml[item.parent?.type.name || '']?.[xmlElementName] ?? []].flat();
    const child = siblings.find((sibling: any) => sibling?.[uniqueIdElement] === name);
    if (child) {
      return child;
    }
  }
  return item.parseFromParentXml(parsedParentXml);
}

/** XML of a file without its header and its namespaces, and with its API version apart (0 when it has none) */
function readFileXml(parsedXml: any, childTags: Set<string | undefined> = new Set()): ItemXml {
  const content: Record<string, unknown> = {};
  let apiVersion = 0;
  for (const [tag, item] of Object.entries<any>(parsedXml || {})) {
    // Indentation of the file
    if (tag === '#text') {
      continue;
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      apiVersion = Number(item.apiVersion) || apiVersion;
      content[tag] = Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'apiVersion' && key !== '#text' && !childTags.has(key) && !key.startsWith('@_') && !TAGS_NOT_DEPLOYED[tag]?.includes(key)));
    } else {
      content[tag] = item;
    }
  }
  return { content: normalizeXmlValue(content), apiVersion };
}

/** Same line endings everywhere, and undefined for a tag the org returns as empty (<booleanFilter xsi:nil="true"/>) */
function normalizeXmlValue(value: any): unknown {
  if (typeof value === 'string') {
    return value.replace(/\r\n/g, '\n');
  }
  if (Array.isArray(value)) {
    return value.map(normalizeXmlValue);
  }
  if (value && typeof value === 'object') {
    if (String(value['@_xsi:nil']) === 'true') {
      return undefined;
    }
    const hasChildTags = Object.keys(value).some((key) => key !== '#text' && !key.startsWith('@_'));
    const entries = Object.entries<any>(value).filter(
      // The text beside child tags is the indentation of the file
      ([key, entry]) => !(key === '#text' && hasChildTags && String(entry).trim() === '')
    );
    return Object.fromEntries(entries.map(([key, entry]) => [key, normalizeXmlValue(entry)]));
  }
  return value;
}

// Files of a Lightning component Salesforce never stores
function isLocalOnlyFile(file: string): boolean {
  return /[\\/]__tests__[\\/]/.test(file) || ['jsconfig.json', '.eslintrc.json'].includes(path.basename(file));
}

async function isSameFile(repositoryFile: string, orgFile: string): Promise<boolean> {
  const [repositoryContent, orgContent] = await Promise.all([fs.readFile(repositoryFile), fs.readFile(orgFile)]);
  if (repositoryContent.equals(orgContent)) {
    return true;
  }
  if (isBinaryMetadataFile(repositoryFile)) {
    return false;
  }
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return sameFileContent(decoder.decode(repositoryContent), decoder.decode(orgContent));
  } catch {
    // Not a text, whatever its extension
    return false;
  }
}
