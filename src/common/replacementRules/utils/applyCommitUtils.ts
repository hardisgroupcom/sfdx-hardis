// Commit of the fixes for every org (hardis:project:replacement:apply --commit): only the files the
// rules changed, in one commit, never pushed.

import c from 'chalk';
import { getConfig } from '../../../config/index.js';
import { git, isGitRepo, normalizeFileStatusPath, uxLog } from '../../utils/index.js';
import { buildConventionalCommitMessage, gitCommitFiles } from '../../utils/gitUtils.js';
import { t } from '../../utils/i18n.js';

/** Files with uncommitted changes, relative to the project with "/" separators. Null outside a git repository */
export async function listUncommittedFiles(): Promise<string[] | null> {
  if (!isGitRepo()) {
    return null;
  }
  const config = await getConfig('project');
  const status = await git().status(['--untracked-files=all']);
  return status.files.map((file) => normalizeFileStatusPath(file.path, config).replace(/\\/g, '/'));
}

/**
 * Commit the files the rules changed. uncommittedBefore: the files that had changes before the rules
 * ran, whose earlier changes are committed too. Returns the hash of the commit, or null without one.
 */
export async function commitReplacementRulesChanges(changedFiles: string[], uncommittedBefore: string[] | null, commandThis: any): Promise<string | null> {
  if (uncommittedBefore === null) {
    if (changedFiles.length > 0) {
      uxLog('warning', commandThis, c.yellow(t('replacementRulesCommitNotGitRepo')));
    }
    return null;
  }
  if (changedFiles.length === 0) {
    uxLog('log', commandThis, c.grey(t('replacementRulesNothingToCommit')));
    return null;
  }
  const modifiedBefore = changedFiles.filter((file) => uncommittedBefore.includes(file));
  if (modifiedBefore.length > 0) {
    uxLog('warning', commandThis, c.yellow(t('replacementRulesCommitModifiedBefore', { files: modifiedBefore.join(', ') })));
  }
  const commitMessage = buildConventionalCommitMessage({ subject: 'apply replacement rules' });
  uxLog('action', commandThis, c.cyan(t('replacementRulesCommitting', { count: changedFiles.length, commitMessage })));
  return (await gitCommitFiles(changedFiles, commitMessage, { output: true })) || null;
}
