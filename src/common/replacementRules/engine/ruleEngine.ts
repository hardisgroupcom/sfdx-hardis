// Applies the replacement rules to the files of a deployment, or computes what they would change
// (preview). See config/ruleConfig.ts for the layers, builtIn/builtInReplacementRules.ts for the built-in
// list, and replacementRuleRoot.ts with its subclasses for what each rule type does to a file.

import * as path from 'path';
import c from 'chalk';
import picomatch from 'picomatch';
import * as xmldom from '@xmldom/xmldom';
import { ConfigAggregator, Connection, Org, OrgConfigProperties } from '@salesforce/core';
import fs from '../../utils/fsUtils.js';
import { getCurrentGitBranch, uxLog } from '../../utils/index.js';
import { t } from '../../utils/i18n.js';
import { listMajorOrgs } from '../../utils/orgConfigUtils.js';
import { buildActionTargetBranchCandidates, evaluateActionBranchFilter, normalizeBranchName } from '../../utils/actionUtils.js';
import { getSfdxProjectPackageDirectories, PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS } from '../../utils/projectUtils.js';
import { registerSecretValue } from '../../utils/secretMaskingUtils.js';
import { getSecretsProvider } from '../../secretsProvider/index.js';
import { builtInRuleAppliesToApiVersion } from '../builtIn/builtInReplacementRules.js';
import { createReplacementRule } from '../index.js';
import { ReplacementRuleRoot } from '../replacementRuleRoot.js';
import { formatApiVersion, parseApiVersion } from '../utils/apiVersionUtils.js';
import { ReplacementFileBackup, restoreLeftoverReplacementFiles } from './fileBackup.js';
import { selectPermanentRules } from './permanentRules.js';
import { readIssueRules } from '../config/issueRulesStore.js';
import {
  findSkipReplacementRulesFile,
  mergeReplacementRules,
  readAllBranchReplacementRules,
  readBranchReplacementRules,
  readProjectReplacementRules,
  ReplacementRulesSource,
  SKIP_REPLACEMENT_RULES_CONFIG_KEY,
  toFileList,
  validateReplacementRule,
} from '../config/ruleConfig.js';
import {
  DEFAULT_VALUE_KEY,
  MergedReplacementRule,
  ReplacementFileResult,
  ReplacementRulesReport,
  ReplacementTarget,
  ReplacementWarning,
} from '../utils/types.js';

export const SKIP_REPLACEMENT_RULES_ENV = 'SFDX_HARDIS_SKIP_REPLACEMENT_RULES';

export interface ApplyReplacementRulesOptions {
  // Major branch of the target org, or null for a dev sandbox / scratch org
  targetBranch: string | null;
  // Target org, to read its deployment API version
  conn?: Connection | null;
  targetUsername?: string | null;
  // Deployment API version given explicitly (preview --api-version)
  apiVersion?: number | null;
  // Package.xml files of the deployment: only their components are processed. None: every file
  // of the package directories (source push, preview)
  packageXmlFiles?: string[];
  // false: compute the results without writing anything
  write: boolean;
  // With write: keep the changed files, no backup and no restore (hardis:project:replacement:apply)
  persist?: boolean;
  // Share the deployment backup with temporary Quick Actions.
  backup?: ReplacementFileBackup;
  // Only the rules whose result is the same for every org (engine/permanentRules.ts): no target
  // branch, no API version, no org
  permanent?: boolean;
  // false: do not read the issue (list --skip-issue, unit tests)
  readIssue?: boolean;
  commandThis?: any;
}

export interface ReplacementRulesSession {
  report: ReplacementRulesReport;
  // Put the changed files back. Returns the number of restored files
  restore: () => number;
}

interface ResolvedRule {
  rule: MergedReplacementRule;
  handler: ReplacementRuleRoot;
  value: string | null;
  matcher: (file: string) => boolean;
  matchedFiles: number;
  found: number;
}

/** Apply the rules of a deployment target (write: true), or preview them (write: false) */
export async function applyReplacementRules(options: ApplyReplacementRulesOptions): Promise<ReplacementRulesSession> {
  const commandThis = options.commandThis;
  // Only a deployment repairs the files of a killed run: a preview must never write, even while
  // another deployment of this folder is running
  if (options.write) {
    const recovered = restoreLeftoverReplacementFiles();
    if (recovered > 0) {
      uxLog('warning', commandThis, c.yellow(t('replacementRulesRecovered', { count: recovered })));
    }
  }
  const backup = options.backup ?? new ReplacementFileBackup();
  const session: ReplacementRulesSession = {
    report: { target: { targetBranch: options.targetBranch, label: '', apiVersion: null }, results: [], warnings: [], appliedRules: [] },
    restore: () => {
      const count = backup.restore();
      if (count > 0) {
        uxLog('log', commandThis, c.grey(t('replacementRulesRestored', { count })));
      }
      return count;
    },
  };
  if (process.env[SKIP_REPLACEMENT_RULES_ENV] === 'true') {
    session.report.skipped = 'env';
    session.report.target = await resolveSessionTarget(options);
    uxLog('warning', commandThis, c.yellow(t('replacementRulesSkippedByEnv', { variable: SKIP_REPLACEMENT_RULES_ENV })));
    return session;
  }

  // Target and rules
  const target = await resolveSessionTarget(options);
  const skipFile = await findSkipReplacementRulesFile(target.targetBranch);
  if (skipFile) {
    session.report.skipped = 'config';
    session.report.skippedBy = skipFile;
    session.report.target = target;
    uxLog('warning', commandThis, c.yellow(t('replacementRulesSkippedByConfig', { key: SKIP_REPLACEMENT_RULES_CONFIG_KEY, file: skipFile })));
    return session;
  }
  const { rules, warnings, issue, issueUnread } = await loadEffectiveRules(target.targetBranch, {
    readIssue: options.readIssue !== false,
    validate: options.permanent !== true,
  });
  session.report.warnings.push(...warnings);
  session.report.issue = issue;
  session.report.target = target;
  const resolved = options.permanent
    ? await resolvePermanentRules(rules, issueUnread, session.report)
    : await resolveRulesOfTarget(rules, target, options, session.report);
  if (resolved.length === 0) {
    session.report.skipped = 'no-rules';
    logWarnings(session.report.warnings, commandThis);
    return session;
  }

  uxLog('action', commandThis, c.cyan(t('replacementRulesApplying', { target: target.label })));
  const resolvedRules = resolved.map((item) => item.rule);
  for (const item of resolved) {
    await item.handler.prepare({
      target,
      conn: options.conn,
      targetUsername: options.targetUsername,
      commandThis,
      packageXmlFiles: options.packageXmlFiles,
      rules: resolvedRules,
      permanent: options.permanent === true,
    });
  }
  const files = await listCandidateFiles(options.packageXmlFiles, commandThis);
  const writeFile = buildFileWriter(options, backup);
  for (const file of files) {
    const rulesOfFile = resolved.filter((item) => item.matcher(file));
    if (rulesOfFile.length === 0) {
      continue;
    }
    try {
      await processFile(file, rulesOfFile, target, session.report, writeFile);
    } catch (e: any) {
      session.report.warnings.push({ kind: 'file-error', message: t('replacementRulesFileError', { file, message: e.message }) });
    }
  }

  // Summary
  for (const item of resolved) {
    if (item.rule.required && item.matchedFiles > 0 && item.found === 0) {
      session.report.warnings.push({ kind: 'required-no-match', ruleId: item.rule.id, message: t('replacementRulesRequiredNoMatch', { id: item.rule.id }) });
    }
    const changedFiles = new Set(session.report.results.filter((result) => result.ruleId === item.rule.id && result.status === 'changed').map((result) => result.file));
    if (changedFiles.size > 0) {
      session.report.appliedRules.push({ id: item.rule.id, origins: item.rule.origins, files: changedFiles.size });
    }
  }
  for (const result of session.report.results.filter((item) => item.status === 'changed')) {
    uxLog('log', commandThis, c.grey(`- ${result.file}: ${result.ruleId}${result.detail ? ` (${result.detail})` : ''}`));
  }
  logWarnings(session.report.warnings, commandThis);
  const changedFileCount = new Set(session.report.results.filter((item) => item.status === 'changed').map((item) => item.file)).size;
  uxLog(
    'success',
    commandThis,
    c.green(t(options.write ? 'replacementRulesApplied' : 'replacementRulesPreviewed', { count: session.report.appliedRules.length, files: changedFileCount }))
  );
  return session;
}

/**
 * Run a deployment with the rules applied to its files, then restore them. A failure of the rules
 * is a warning: the deployment goes on with the files of git.
 */
export async function runWithReplacementRules<T>(options: Omit<ApplyReplacementRulesOptions, 'write'>, deploy: () => Promise<T>): Promise<T> {
  let session: ReplacementRulesSession | null = null;
  try {
    session = await applyReplacementRules({ ...options, write: true });
  } catch (e: any) {
    uxLog('warning', options.commandThis, c.yellow(t('replacementRulesError', { message: e.message })));
  }
  try {
    return await deploy();
  } finally {
    session?.restore();
  }
}

/**
 * Branch whose replacement rules a deployment to the current org uses: an explicit --target-branch
 * (FORCE_TARGET_BRANCH, which also selects the org through CONFIG_BRANCH), else the branch the caller
 * already knows, else the target branch of the Pull Request in a check job, else the current branch.
 * deploy:smart and the deployment actions share it, so they always apply the rules of the same branch.
 */
export async function resolveReplacementRulesTargetBranch(knownTargetBranch: string | null = null): Promise<string | null> {
  if (process.env.FORCE_TARGET_BRANCH) {
    return process.env.FORCE_TARGET_BRANCH;
  }
  if (knownTargetBranch) {
    return knownTargetBranch;
  }
  // Imported here: the git provider imports reach the replacement rules
  const { GitProvider } = await import('../../gitProvider/index.js');
  const prInfo = await GitProvider.getPullRequestInfo({ useCache: true });
  return prInfo?.targetBranch || (await getCurrentGitBranch()) || null;
}

/**
 * Rules a deployment to the target branch would apply, without reading the org nor the secrets: the
 * built-in rules that are on, and the rules of the project that pass their branch filter and have a
 * value for the target (a secret counts as one). skippedBy: the env var or the config file that turns
 * every rule off for this target.
 */
export async function listRulesOfTarget(targetBranch: string | null): Promise<{ skippedBy: string | null; rules: MergedReplacementRule[] }> {
  if (process.env[SKIP_REPLACEMENT_RULES_ENV] === 'true') {
    return { skippedBy: SKIP_REPLACEMENT_RULES_ENV, rules: [] };
  }
  const target = await resolveTarget(targetBranch, null);
  const skipFile = await findSkipReplacementRulesFile(target.targetBranch);
  if (skipFile) {
    return { skippedBy: skipFile, rules: [] };
  }
  const { rules } = await loadEffectiveRules(target.targetBranch, { readIssue: true });
  const majorBranchNames = (await listMajorOrgs()).map((majorOrg: any) => majorOrg.branchName);
  const candidates = buildActionTargetBranchCandidates(target.targetBranch || '', majorBranchNames);
  const secretsProvider = rules.some((rule) => !rule.builtIn && rule.enabled && rule.secret) ? await getSecretsProvider() : null;
  const applied: MergedReplacementRule[] = [];
  for (const rule of rules) {
    if (!rule.enabled) {
      continue;
    }
    if (rule.builtIn) {
      applied.push(rule);
      continue;
    }
    if (!evaluateActionBranchFilter(rule, candidates).run) {
      continue;
    }
    // As at deployment time: a rule whose secret or value is missing for this target is dropped
    if (!createReplacementRule(rule).needsValue()) {
      applied.push(rule);
    } else if (rule.secret && secretsProvider) {
      if ((await secretsProvider.getSecret(rule.secret, target.targetBranch)).value != null) {
        applied.push(rule);
      }
    } else if (resolveRuleValue(rule, target.targetBranch) != null) {
      applied.push(rule);
    }
  }
  return { skippedBy: null, rules: applied };
}

/**
 * Rules after the merge of the layers, invalid ones removed and reported. validate: false keeps
 * them, for the fixes for every org, which leave out the rules of the branch files before
 * validating: a project rule completed by a branch file is not invalid, it depends on the branch.
 */
export async function loadEffectiveRules(
  targetBranch: string | null,
  options: { readIssue: boolean; validate?: boolean }
): Promise<{
  rules: MergedReplacementRule[];
  warnings: ReplacementWarning[];
  issue?: { number?: number; url?: string };
  // The issue was asked for and could not be read (no git provider connection, or an error)
  issueUnread: boolean;
}> {
  const sources: ReplacementRulesSource[] = [{ origin: 'project', rules: await readProjectReplacementRules() }];
  if (targetBranch) {
    sources.push({ origin: 'branch', branch: targetBranch, rules: readBranchReplacementRules(targetBranch) });
  }
  const warnings: ReplacementWarning[] = [];
  let issue: { number?: number; url?: string } | undefined;
  let issueUnread = false;
  if (options.readIssue) {
    const issueState = await readIssueRules();
    issueUnread = !issueState.available || !!issueState.error;
    if (issueState.error) {
      warnings.push({ kind: 'issue-unreadable', message: t('replacementRulesIssueUnreadable', { message: issueState.error }) });
    }
    if (issueState.number) {
      issue = { number: issueState.number, url: issueState.url };
    }
    sources.push({ origin: 'issue', rules: issueState.rules });
  }
  const merged = mergeReplacementRules(sources);
  warnings.push(...merged.warnings);
  const rules: MergedReplacementRule[] = [];
  for (const rule of merged.rules) {
    if (options.validate !== false && !isValidRule(rule, warnings)) {
      continue;
    }
    rules.push(rule);
  }
  return { rules, warnings, issue, issueUnread };
}

/** The value of a rule for a target: its own value, the default, or the single value. Null: no value. */
export function resolveRuleValue(rule: Pick<MergedReplacementRule, 'value' | 'values'>, targetBranch: string | null): string | null {
  if (rule.values && Object.keys(rule.values).length > 0) {
    if (targetBranch) {
      const key = Object.keys(rule.values).find((candidate) => normalizeBranchName(candidate) === normalizeBranchName(targetBranch));
      if (key !== undefined) {
        return rule.values[key];
      }
    }
    return rule.values[DEFAULT_VALUE_KEY] ?? null;
  }
  return rule.value ?? null;
}

/** A major branch target, or null (dev sandbox, scratch org, branch without config file) */
export async function resolveTarget(targetBranch: string | null, apiVersion: number | null): Promise<ReplacementTarget> {
  if (targetBranch) {
    const majorOrgs = await listMajorOrgs();
    const majorOrg = majorOrgs.find((org: any) => normalizeBranchName(org.branchName) === normalizeBranchName(targetBranch));
    if (majorOrg) {
      return { targetBranch: majorOrg.branchName, label: majorOrg.branchName, apiVersion };
    }
  }
  return { targetBranch: null, label: t('replacementRulesDevSandboxTarget'), apiVersion };
}

/**
 * Deployment API version, the one Salesforce reads the metadata with: explicit (preview
 * --api-version), else the lowest of the connection version (SF_ORG_API_VERSION, org-api-version
 * config, or the max version of the target org), sourceApiVersion of sfdx-project.json and the
 * version of the package.xml files.
 */
export async function resolveDeployApiVersion(
  options: Pick<ApplyReplacementRulesOptions, 'apiVersion' | 'conn' | 'targetUsername' | 'packageXmlFiles'>
): Promise<number | null> {
  if (options.apiVersion) {
    return options.apiVersion;
  }
  const candidates: number[] = [];
  const connectionVersion = await resolveConnectionApiVersion(options);
  if (connectionVersion) {
    candidates.push(connectionVersion);
  }
  try {
    if (fs.existsSync('sfdx-project.json')) {
      const sourceApiVersion = parseApiVersion((await fs.readJson('sfdx-project.json'))?.sourceApiVersion);
      if (sourceApiVersion) {
        candidates.push(sourceApiVersion);
      }
    }
  } catch {
    // Unreadable project file: the other versions decide
  }
  for (const packageXmlFile of options.packageXmlFiles || []) {
    try {
      const match = /<version>\s*([\d.]+)\s*<\/version>/.exec(await fs.readFile(packageXmlFile, 'utf8'));
      const manifestVersion = parseApiVersion(match?.[1]);
      if (manifestVersion) {
        candidates.push(manifestVersion);
      }
    } catch {
      // Missing package.xml: the other versions decide
    }
  }
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

// The org the files go to. The fixes for every org have none: their label says so
async function resolveSessionTarget(options: ApplyReplacementRulesOptions): Promise<ReplacementTarget> {
  if (options.permanent) {
    return { targetBranch: null, label: t('replacementRulesEveryOrgTarget'), apiVersion: null };
  }
  return resolveTarget(options.targetBranch, null);
}

// The rules of the target org: branch filters, values per org, secrets, built-ins of its API version
async function resolveRulesOfTarget(
  rules: MergedReplacementRule[],
  target: ReplacementTarget,
  options: ApplyReplacementRulesOptions,
  report: ReplacementRulesReport
): Promise<ResolvedRule[]> {
  const commandThis = options.commandThis;
  const activeCustomRules = rules.filter((rule) => !rule.builtIn && rule.enabled);
  const builtInRules = rules.filter((rule) => rule.builtIn);
  const needsApiVersion = builtInRules.some((rule) => rule.enabled || rule.builtIn?.warnWhenDisabled);
  target.apiVersion = needsApiVersion ? await resolveDeployApiVersion(options) : options.apiVersion ?? null;
  if (needsApiVersion && target.apiVersion == null) {
    uxLog('log', commandThis, c.grey(t('replacementRulesApiVersionUnknown')));
  }

  // Rules that concern this target
  const majorBranchNames = (await listMajorOrgs()).map((majorOrg: any) => majorOrg.branchName);
  const candidates = buildActionTargetBranchCandidates(target.targetBranch || '', majorBranchNames);
  const resolved: ResolvedRule[] = [];
  const secretsProvider = activeCustomRules.some((rule) => rule.secret) ? await getSecretsProvider() : null;
  for (const rule of rules) {
    if (rule.builtIn) {
      if (!builtInRuleAppliesToApiVersion(rule.builtIn, target.apiVersion)) {
        continue;
      }
      if (!rule.enabled && !rule.builtIn.warnWhenDisabled) {
        continue;
      }
      resolved.push({ rule, handler: createReplacementRule(rule), value: null, matcher: buildMatcher(toFileList(rule.files)), matchedFiles: 0, found: 0 });
      continue;
    }
    if (!rule.enabled) {
      continue;
    }
    const verdict = evaluateActionBranchFilter(rule, candidates);
    if (!verdict.run) {
      continue;
    }
    const handler = createReplacementRule(rule);
    let value: string | null = null;
    if (handler.needsValue()) {
      if (rule.secret && secretsProvider) {
        const secret = await secretsProvider.getSecret(rule.secret, target.targetBranch);
        if (secret.value == null) {
          report.warnings.push({
            kind: 'secret-missing',
            ruleId: rule.id,
            message: t('replacementRulesSecretMissing', { id: rule.id, names: secret.lookedUp.join(', ') }),
          });
          continue;
        }
        registerSecretValue(secret.value);
        value = secret.value;
      } else {
        value = resolveRuleValue(rule, target.targetBranch);
        if (value == null) {
          uxLog('log', commandThis, c.grey(t('replacementRulesNoValue', { id: rule.id, target: target.label })));
          continue;
        }
      }
    }
    resolved.push({ rule, handler, value, matcher: buildMatcher(toFileList(rule.files)), matchedFiles: 0, found: 0 });
  }
  return resolved;
}

// The fixes for every org: the rules whose result does not depend on the target org
async function resolvePermanentRules(rules: MergedReplacementRule[], issueUnread: boolean, report: ReplacementRulesReport): Promise<ResolvedRule[]> {
  const selection = selectPermanentRules(rules, await readAllBranchReplacementRules(), { issueUnread });
  report.skippedRules = selection.skipped;
  return selection.kept
    .filter((item) => isValidRule(item.rule, report.warnings))
    .map((item) => ({ ...item, matcher: buildMatcher(toFileList(item.rule.files)), matchedFiles: 0, found: 0 }));
}

// An enabled rule of the project that cannot be applied is reported, and left out
function isValidRule(rule: MergedReplacementRule, warnings: ReplacementWarning[]): boolean {
  if (rule.builtIn || !rule.enabled) {
    return true;
  }
  const error = validateReplacementRule(rule);
  if (error) {
    warnings.push({ kind: 'invalid-rule', ruleId: rule.id, message: t('replacementRulesInvalidRule', { id: rule.id, reason: error }) });
    return false;
  }
  return true;
}

async function resolveConnectionApiVersion(options: Pick<ApplyReplacementRulesOptions, 'conn' | 'targetUsername'>): Promise<number | null> {
  const fromEnv = parseApiVersion(process.env.SF_ORG_API_VERSION);
  if (fromEnv) {
    return fromEnv;
  }
  try {
    const aggregator = await ConfigAggregator.create();
    const fromConfig = parseApiVersion(aggregator.getPropertyValue(OrgConfigProperties.ORG_API_VERSION) as string);
    if (fromConfig) {
      return fromConfig;
    }
  } catch {
    // No sf config: use the org
  }
  try {
    let conn = options.conn || null;
    if (!conn && options.targetUsername) {
      const org = await Org.create({ aliasOrUsername: options.targetUsername });
      conn = org.getConnection();
    }
    if (conn) {
      return parseApiVersion(await conn.retrieveMaxApiVersion());
    }
  } catch {
    // Unknown org version: the source versions decide
  }
  return null;
}

// How the changed files are written: not at all (preview), for good (persist), or after their backup
function buildFileWriter(options: ApplyReplacementRulesOptions, backup: ReplacementFileBackup): ((file: string, content: string) => Promise<void>) | null {
  if (!options.write) {
    return null;
  }
  return async (file: string, content: string) => {
    if (!options.persist) {
      await backup.backupFile(file);
    }
    await fs.writeFile(file, content, 'utf8');
  };
}

async function processFile(
  file: string,
  rulesOfFile: ResolvedRule[],
  target: ReplacementTarget,
  report: ReplacementRulesReport,
  writeFile: ((file: string, content: string) => Promise<void>) | null
): Promise<void> {
  const original = await fs.readFile(file, 'utf8');
  let content = original;
  // Text rules work on the raw content, before the XML ones
  for (const item of rulesOfFile.filter((entry) => entry.handler.scope === 'text')) {
    item.matchedFiles++;
    const outcome = item.handler.applyToText(content, item.value, file);
    item.found += outcome.found;
    pushResult(report, file, item, outcome.status, outcome.changed || outcome.found, outcome.detail);
    content = outcome.content;
  }
  const xmlRules = rulesOfFile.filter((entry) => entry.handler.scope === 'xml');
  if (xmlRules.length > 0 && file.toLowerCase().endsWith('.xml')) {
    const doc = new xmldom.DOMParser().parseFromString(content, 'text/xml');
    let xmlChanged = false;
    for (const item of xmlRules) {
      item.matchedFiles++;
      const outcome = item.handler.applyToXml(doc, item.value, target);
      item.found += outcome.found;
      xmlChanged = xmlChanged || outcome.changed > 0;
      pushResult(report, file, item, outcome.status, outcome.changed || outcome.found, outcome.detail);
    }
    if (xmlChanged) {
      content = serializeXml(doc, content);
    }
  }
  if (content !== original && writeFile) {
    await writeFile(file, content);
  }
}

function pushResult(
  report: ReplacementRulesReport,
  file: string,
  item: ResolvedRule,
  status: ReplacementFileResult['status'],
  count: number,
  detail?: string
): void {
  report.results.push({ file, ruleId: item.rule.id, origins: item.rule.origins, status, count, detail });
  if (status === 'risky-element' && item.rule.builtIn) {
    report.warnings.push({
      kind: 'risky-element',
      ruleId: item.rule.id,
      message: t('replacementRulesRiskyElement', {
        file,
        // The element paths followed by the elements found, so the user knows what to fix
        element: detail || item.rule.builtIn.xmlPaths.join(', '),
        apiVersion: formatApiVersion(report.target.apiVersion),
        id: item.rule.id,
      }),
    });
  }
}

// XMLSerializer drops the XML declaration: it is put back as it was
function serializeXml(doc: any, originalContent: string): string {
  let serialized = new xmldom.XMLSerializer().serializeToString(doc);
  const declaration = /^\s*(<\?xml[^>]*\?>)/.exec(originalContent);
  if (declaration && !serialized.startsWith('<?xml')) {
    serialized = `${declaration[1]}\n${serialized}`;
  }
  if (originalContent.endsWith('\n') && !serialized.endsWith('\n')) {
    serialized += '\n';
  }
  return serialized;
}

/** Files of the deployment, relative to the current folder with "/" separators */
async function listCandidateFiles(packageXmlFiles: string[] | undefined, commandThis: any): Promise<string[]> {
  const packageDirectories = await getSfdxProjectPackageDirectories();
  if (packageXmlFiles && packageXmlFiles.length > 0) {
    try {
      const { ComponentSet } = await import('@salesforce/source-deploy-retrieve');
      const files = new Set<string>();
      const resolveSourcePaths = packageDirectories.map((directory) => directory.fullPath).filter((directory) => fs.existsSync(directory));
      for (const packageXmlFile of packageXmlFiles.filter((file) => fs.existsSync(file))) {
        const componentSet = await ComponentSet.fromManifest({ manifestPath: packageXmlFile, resolveSourcePaths, forceAddWildcards: true });
        for (const component of componentSet.getSourceComponents().toArray()) {
          collectComponentFiles(component, files);
        }
      }
      return [...files].map(toRelativePosix).sort();
    } catch (e: any) {
      uxLog('log', commandThis, c.grey(t('replacementRulesManifestFallback', { message: e.message })));
    }
  }
  const { glob } = await import('glob');
  const files: string[] = [];
  for (const directory of packageDirectories) {
    if (!fs.existsSync(directory.fullPath)) {
      continue;
    }
    const found = await glob('**/*', { cwd: directory.fullPath, nodir: true, dot: false, ignore: PACKAGE_DIRECTORY_GLOB_IGNORE_PATTERNS });
    files.push(...found.map((file) => toRelativePosix(path.join(directory.fullPath, file))));
  }
  return files.sort();
}

function collectComponentFiles(component: any, files: Set<string>): void {
  if (component.xml) {
    files.add(component.xml);
  }
  if (component.content) {
    try {
      for (const file of component.walkContent()) {
        files.add(file);
      }
    } catch {
      files.add(component.content);
    }
  }
  for (const child of component.getChildren?.() || []) {
    collectComponentFiles(child, files);
  }
}

function buildMatcher(globs: string[]): (file: string) => boolean {
  const matchers = globs.map((pattern) => picomatch(pattern.replace(/\\/g, '/').replace(/^\.\//, ''), { dot: true }));
  return (file: string) => matchers.some((matcher) => matcher(file));
}

function toRelativePosix(file: string): string {
  return path.relative(process.cwd(), path.resolve(file)).replace(/\\/g, '/');
}

function logWarnings(warnings: ReplacementWarning[], commandThis: any): void {
  for (const warning of warnings) {
    uxLog('warning', commandThis, c.yellow(warning.message));
  }
}
