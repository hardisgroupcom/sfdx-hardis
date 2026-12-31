import c from 'chalk';
import fs from './fsUtils.js';
import * as path from 'path';
import { execCommand, sortCrossPlatform, uxLog } from './index.js';
import { glob } from './globUtils.js';
import { parseXmlFile } from './xmlUtils.js';
import { getApiVersion } from '../../config/index.js';
import { t } from './i18n.js';

export const GLOB_IGNORE_PATTERNS = [
  '**/node_modules/**',
  '**/.git/**',
  '**/cache/**',
  '**/.npm/**',
  '**/logs/**',
  '**/.sfdx/**',
  '**/.sf/**',
  '**/.vscode/**',
  // Coding agent configuration: its skills and instructions can hold metadata examples, which are
  // documentation and not sources of the project
  '**/.claude/**',
];

// Use when a glob is scoped to a package directory (force-app and friends), not to the repository root.
// glob tests every ignore pattern against every walked path, so a pattern that never matches only costs
// time, and most of the repository root folders never show up inside a package directory.
// The ones kept here would be walked whenever the glob root turns out to be a project root after all:
// a project declaring "." as a package directory, a --folder pointing at the repository, or a blank
// project a command retrieves into. Walking .git alone can mean tens of thousands of loose objects,
// which costs far more than testing a handful of patterns.
export const PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS = [
  '**/node_modules/**',
  '**/.git/**',
  '**/.sfdx/**',
  '**/.sf/**',
  '**/.claude/**',
];

// Same as PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS, plus staticresources: that one does sit inside a
// package directory, and its bundles can hold thousands of files that no documentation needs
export const PACKAGE_DIRECTORY_DOC_GLOB_IGNORE_PATTERNS = [
  ...PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS,
  '**/staticresources/**',
];

export const METADATA_DOC_GLOB_IGNORE_PATTERNS = [
  ...GLOB_IGNORE_PATTERNS,
  '**/staticresources/**',
];

export function isSfdxProject(cwd = process.cwd()) {
  return fs.existsSync(path.join(cwd, 'sfdx-project.json'));
}

// List package directories declared in sfdx-project.json, with fallback to default force-app
export async function getSfdxProjectPackageDirectories(cwd = process.cwd()): Promise<{ path: string; fullPath: string }[]> {
  const defaultPackageDirectories = [{ path: 'force-app', fullPath: path.join(cwd, 'force-app') }];
  const sfdxProjectFile = path.join(cwd, 'sfdx-project.json');
  if (!(await fs.pathExists(sfdxProjectFile))) {
    return defaultPackageDirectories;
  }
  try {
    const sfdxProject = await fs.readJson(sfdxProjectFile);
    const packageDirectories = (sfdxProject?.packageDirectories || [])
      .filter((packageDirectory) => packageDirectory?.path)
      .map((packageDirectory) => ({
        path: packageDirectory.path,
        fullPath: path.join(cwd, packageDirectory.path),
      }));
    if (packageDirectories.length > 0) {
      return packageDirectories;
    }
  } catch (e: any) {
    uxLog("warning", this, c.yellow(t('warningUnableToReadPackageDirectoriesFrom', { error: e.message })));
  }
  return defaultPackageDirectories;
}

/**
 * The metadata files matching a glob pattern, searched in the package directories of
 * sfdx-project.json only, and returned relative to cwd. A repository can hold other copies of the
 * same metadata (fixtures, samples, backups, training start states) that are not the project:
 * documenting them too writes the same page several times, from whichever copy comes last.
 * Outside of an SFDX project, the whole folder is searched as before.
 */
export async function globMetadataInPackageDirectories(pattern: string, cwd = process.cwd()): Promise<string[]> {
  if (!isSfdxProject(cwd)) {
    return await glob(pattern, { cwd, ignore: METADATA_DOC_GLOB_IGNORE_PATTERNS });
  }
  const files = new Set<string>();
  for (const packageDirectory of await getSfdxProjectPackageDirectories(cwd)) {
    if (!(await fs.pathExists(packageDirectory.fullPath))) {
      continue;
    }
    const found = await glob(pattern, { cwd: packageDirectory.fullPath, ignore: METADATA_DOC_GLOB_IGNORE_PATTERNS });
    for (const file of found) {
      files.add(path.join(packageDirectory.path, file));
    }
  }
  return [...files];
}

export async function createBlankSfdxProject(cwd = process.cwd(), debug = false) {
  uxLog("log", this, c.cyan(t('creatingBlankSfdxProject')));
  const projectCreateCommand = 'sf project generate --name "sfdx-hardis-blank-project"';
  await execCommand(projectCreateCommand, this, {
    cwd: cwd,
    fail: true,
    debug: debug,
    output: true,
  });
  return path.join(cwd, "sfdx-hardis-blank-project");
}

export async function listFlowFiles(packageDirs) {
  const flowFiles: any[] = [];
  const skippedFlows: string[] = [];
  for (const packageDir of packageDirs || []) {
    const flowMetadatas = await glob("**/*.flow-meta.xml", { cwd: packageDir.path, ignore: PACKAGE_DIRECTORY_DOC_GLOB_IGNORE_PATTERNS });
    for (const flowMetadata of flowMetadatas) {
      const flowFile = path.join(packageDir.path, flowMetadata).replace(/\\/g, '/');
      if (await isManagedFlow(flowFile)) {
        skippedFlows.push(flowFile);
      }
      else {
        flowFiles.push(flowFile)
      }
    }
  }
  if (skippedFlows.length > 0) {
    uxLog("warning", this, c.yellow(t('skippedManagedFlows', { skippedFlows: skippedFlows.length })));
    for (const skippedFlow of sortCrossPlatform(skippedFlows)) {
      uxLog("warning", this, c.yellow(`  ${skippedFlow}`));
    }
  }
  return sortCrossPlatform(flowFiles);
}

export async function isManagedFlow(flowFile: string) {
  const flowXml = await parseXmlFile(flowFile);
  for (const flowNodeType of [
    'start',
    'actionCalls',
    'assignments',
    'customErrors',
    'collectionProcessors',
    'decisions',
    'loops',
    'recordCreates',
    'recordDeletes',
    'recordLookups',
    'recordUpdates',
    'transforms',
    'screens',
    'subflows',
    'variables',
    'constants',
    'formulas']) {
    if (flowXml?.Flow?.[flowNodeType] && flowXml?.Flow?.[flowNodeType]?.length > 0) {
      return false;
    }
  }
  return true;
}

export function isManagedApiName(apiName: string) {
  const apiNameParts = apiName.split('__');
  return apiNameParts.length > 2 && apiNameParts[0].length > 0;
}

export async function listApexFiles(packageDirs) {
  const apexFiles: any[] = [];
  const skippedApex: string[] = [];
  for (const packageDir of packageDirs || []) {
    const apexMetadatas = await glob("**/*.{cls,trigger}", { cwd: packageDir.path, ignore: PACKAGE_DIRECTORY_DOC_GLOB_IGNORE_PATTERNS });
    for (const apexMetadata of apexMetadatas) {
      const apexFile = path.join(packageDir.path, apexMetadata).replace(/\\/g, '/');
      if (apexFile.includes('__')) {
        skippedApex.push(apexFile);
      }
      else {
        apexFiles.push(apexFile)
      }
    }
  }
  if (skippedApex.length > 0) {
    uxLog("warning", this, c.yellow(t('skippedManagedApex', { skippedApex: skippedApex.length })));
    for (const skippedApexItem of sortCrossPlatform(skippedApex)) {
      uxLog("warning", this, c.yellow(`  ${skippedApexItem}`));
    }
  }
  return apexFiles.sort();
}

export async function listPageFiles(packageDirs) {
  const pageFiles: any[] = [];
  const skippedPages: string[] = [];
  for (const packageDir of packageDirs || []) {
    const pageMetadatas = await glob("**/*.flexipage-meta.xml", { cwd: packageDir.path, ignore: PACKAGE_DIRECTORY_DOC_GLOB_IGNORE_PATTERNS });
    for (const pageMetadata of pageMetadatas) {
      const pageFile = path.join(packageDir.path, pageMetadata).replace(/\\/g, '/');
      if (pageFile.includes('__')) {
        skippedPages.push(pageFile);
      }
      else {
        pageFiles.push(pageFile)
      }
    }
  }
  if (skippedPages.length > 0) {
    uxLog("warning", this, c.yellow(t('skippedManagedLightningPages', { skippedPages: skippedPages.length })));
    for (const skippedPage of sortCrossPlatform(skippedPages)) {
      uxLog("warning", this, c.yellow(`  ${skippedPage}`));
    }
  }
  return pageFiles.sort();
}

// Lists the documentation source files matching a glob in every package directory, dropping the ones
// coming from an installed package (their API name holds a namespace separator).
async function listDocMetadataFiles(packageDirs, globPattern: string, skippedMessageKey: string) {
  const metadataFiles: string[] = [];
  const skippedFiles: string[] = [];
  for (const packageDir of packageDirs || []) {
    const matchingFiles = await glob(globPattern, { cwd: packageDir.path, ignore: PACKAGE_DIRECTORY_DOC_GLOB_IGNORE_PATTERNS });
    for (const matchingFile of matchingFiles) {
      const metadataFile = path.join(packageDir.path, matchingFile).replace(/\\/g, '/');
      // The name to check is the file name, or the bundle folder name for a bundled metadata like Aura
      const isManaged = path.basename(metadataFile).includes('__') || path.basename(path.dirname(metadataFile)).includes('__');
      if (isManaged) {
        skippedFiles.push(metadataFile);
      }
      else {
        metadataFiles.push(metadataFile);
      }
    }
  }
  if (skippedFiles.length > 0) {
    uxLog("warning", this, c.yellow(t(skippedMessageKey, { skipped: skippedFiles.length })));
    for (const skippedFile of sortCrossPlatform(skippedFiles)) {
      uxLog("warning", this, c.yellow(`  ${skippedFile}`));
    }
  }
  return sortCrossPlatform(metadataFiles);
}

export async function listVisualforcePageFiles(packageDirs) {
  return listDocMetadataFiles(packageDirs, "**/pages/*.page-meta.xml", 'skippedManagedVisualforcePages');
}

export async function listVisualforceComponentFiles(packageDirs) {
  return listDocMetadataFiles(packageDirs, "**/components/*.component-meta.xml", 'skippedManagedVisualforceComponents');
}

export async function listAuraBundleFiles(packageDirs) {
  return listDocMetadataFiles(packageDirs, "**/aura/*/*.{cmp,app,evt,intf,tokens}-meta.xml", 'skippedManagedAuraComponents');
}

// npmjs.com/package/@apexdevtools/apex-parser may give more robust result, but if use it, better to start from project2markdown.ts
export function stripApexLeadingComments(code: string): string {
  let s = code.trimStart();
  while (s.startsWith("//") || s.startsWith("/*")) {
    if (s.startsWith("//")) {
      const newline = s.indexOf("\n");
      s = newline === -1 ? "" : s.slice(newline + 1);
    } else {
      const end = s.indexOf("*/");
      s = end === -1 ? "" : s.slice(end + 2);
    }
    s = s.trimStart();
  }
  return s;
}

export function returnApexType(apexCode: string) {
  const apexContentlower = apexCode.toLowerCase();
  const strippedLower = stripApexLeadingComments(apexContentlower);
  return strippedLower.trimStart().startsWith("trigger ") ? "Trigger" :
    apexContentlower.includes("@istest(seealldata=true)") ? "Test (See All Data)" :
      apexContentlower.includes("@istest") ? "Test" :
        apexContentlower.includes("@invocablemethod") ? "Invocable" :
          apexContentlower.includes("@restresource") ? "REST" :
            apexContentlower.includes("implements database.batchable") ? "Batch" :
              apexContentlower.includes("implements batchable") ? "Batch" :
                apexContentlower.includes("implements database.schedulable") ? "Schedulable" :
                  apexContentlower.includes("implements schedulable") ? "Schedulable" :
                    apexContentlower.includes("@auraenabled") ? "Lightning Controller" :
                      apexContentlower.includes("apexpages.standardcontroller") ? "Visualforce Controller" :
                        apexContentlower.includes("pagereference") ? "Visualforce Controller" :
                          apexContentlower.includes("triggerhandler") ? "Trigger Handler" :
                            apexContentlower.includes("new httprequest") ? "Callout" :
                              apexContentlower.includes("jsonparser parser") ? "JSON" :
                                apexContentlower.includes("public class soaprequest") ? "SOAP" :
                                  "Class";
}

// Update only if found API version is inferior to the candidate API version (convert to number)
export async function updateSfdxProjectApiVersion() {
  const candidateApiVersion: string = getApiVersion();
  // Handle sfdx-project.json file
  const sfdxProjectFile = path.join(process.cwd(), 'sfdx-project.json');
  if (await fs.pathExists(sfdxProjectFile)) {
    const sfdxProject = await fs.readJson(sfdxProjectFile);
    if (sfdxProject?.sourceApiVersion) {
      const currentApiVersionStr = sfdxProject.sourceApiVersion;
      const currentApiVersion = parseFloat(currentApiVersionStr);
      if (currentApiVersion < parseFloat(candidateApiVersion)) {
        sfdxProject.sourceApiVersion = candidateApiVersion;
        await fs.writeJson(sfdxProjectFile, sfdxProject, { spaces: 2 });
        uxLog("action", this, c.cyan(t('updatedApiVersionInSfdxProjectJson', { currentApiVersionStr, candidateApiVersion })));
      }
    }
  }
  // Handle all .xml files found in manifest folder
  const manifestDir = path.join(process.cwd(), 'manifest');
  if (fs.existsSync(manifestDir)) {
    const manifestFiles = await glob('**/*.xml', { cwd: manifestDir });
    for (const manifestFile of manifestFiles) {
      const fullPath = path.join(manifestDir, manifestFile);
      if (fs.existsSync(fullPath)) {
        const xmlContent = await fs.readFile(fullPath, 'utf-8');
        if (xmlContent.includes('version')) {
          const regex = /<version>(\d+\.\d+)<\/version>/;
          const match = xmlContent.match(regex);
          if (match && match[1]) {
            const currentApiVersion = parseFloat(match[1]);
            if (currentApiVersion < parseFloat(candidateApiVersion)) {
              const updatedXmlContent = xmlContent.replace(regex, `<version>${candidateApiVersion}</version>`);
              await fs.writeFile(fullPath, updatedXmlContent, 'utf-8');
              uxLog("action", this, c.cyan(t('updatedApiVersionInFromTo', { manifestFile, match: match[1], candidateApiVersion })));
            }
          }
        }
      }
    }
  }
}
