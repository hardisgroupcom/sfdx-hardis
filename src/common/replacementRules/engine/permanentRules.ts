// The fixes for every org (hardis:project:replacement:apply, cleaning replacementRules of work:save):
// the rules whose result is the same whatever org the files go to, so they can be written in git for
// good. A rule that depends on the target org (secret, value per org, branch filter, rule changed in a
// branch file or in the issue) is left to the deployments, which apply it to each org. When the issue
// cannot be read, the rules of the project are left out too: the issue may turn them off or change them. Each rule class
// adds its own reasons (permanentSkipReason): a built-in rule for elements too new for older orgs, the
// agent running user, a text rule that would change the files again at every run.

import { t } from '../../utils/i18n.js';
import { validateReplacementRule } from '../config/ruleConfig.js';
import { createReplacementRule } from '../index.js';
import { ReplacementRuleRoot } from '../replacementRuleRoot.js';
import { MergedReplacementRule, PermanentSkip, ReplacementRule, SkippedReplacementRule } from '../utils/types.js';

export interface PermanentRule {
  rule: MergedReplacementRule;
  handler: ReplacementRuleRoot;
  value: string | null;
}

export interface PermanentRuleSelection {
  kept: PermanentRule[];
  skipped: SkippedReplacementRule[];
}

/**
 * Split the merged rules (project file and issue) into the ones written for every org and the ones
 * left out. branchFiles: every branch config file with its rules, so a rule any of them defines or
 * changes is left out whatever branch the command runs on. issueUnread: the issue was not read, so a
 * project rule it may change is left out.
 */
export function selectPermanentRules(
  rules: MergedReplacementRule[],
  branchFiles: { file: string; rules: ReplacementRule[] }[],
  options: { issueUnread?: boolean } = {}
): PermanentRuleSelection {
  const selection: PermanentRuleSelection = { kept: [], skipped: [] };
  for (const rule of rules) {
    const handler = createReplacementRule(rule);
    const value = rule.builtIn ? null : rule.value ?? null;
    // An invalid rule (a regular expression that does not compile...) is kept without asking its
    // class: the engine reports it and leaves it out, where permanentSkipReason could throw
    const invalid = !rule.builtIn && rule.enabled && validateReplacementRule(rule) !== null;
    const skip = findCommonSkip(rule, branchFiles, options.issueUnread === true) || (invalid ? null : handler.permanentSkipReason(value));
    if (skip) {
      selection.skipped.push({ id: rule.id, origins: rule.origins, ...skip });
    } else {
      selection.kept.push({ rule, handler, value });
    }
  }
  return selection;
}

// The reasons that come from fields every rule has
function findCommonSkip(rule: MergedReplacementRule, branchFiles: { file: string; rules: ReplacementRule[] }[], issueUnread: boolean): PermanentSkip | null {
  const branchFile = branchFiles.find((branch) => branch.rules.some((branchRule) => branchRule?.id === rule.id));
  if (branchFile) {
    return { reason: 'branch-file', detail: t('replacementRulesSkipBranchFile', { file: branchFile.file }) };
  }
  if (rule.origins.includes('issue')) {
    return { reason: 'issue', detail: t('replacementRulesSkipIssue') };
  }
  if (!rule.enabled) {
    return { reason: 'disabled', detail: t('replacementRulesSkipDisabled') };
  }
  if (rule.builtIn) {
    return null;
  }
  if (rule.secret) {
    return { reason: 'secret', detail: t('replacementRulesSkipSecret') };
  }
  if (rule.values && Object.keys(rule.values).length > 0) {
    return { reason: 'values-per-branch', detail: t('replacementRulesSkipValuesPerBranch') };
  }
  if ((rule.includeTargetBranches || []).length > 0 || (rule.excludeTargetBranches || []).length > 0) {
    return { reason: 'branch-filter', detail: t('replacementRulesSkipBranchFilter') };
  }
  if (issueUnread) {
    return { reason: 'issue-unreadable', detail: t('replacementRulesSkipIssueUnreadable') };
  }
  return null;
}
