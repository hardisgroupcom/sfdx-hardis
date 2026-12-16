/* jscpd:ignore-start */
import c from 'chalk';
import { spawnSync } from 'child_process';
import fs from './fsUtils.js';
import * as path from 'path';
import { git, uxLog } from './index.js';
import { GitProvider } from '../gitProvider/index.js';
import { ActionsProvider, PrePostCommand } from '../actionsProvider/actionsProvider.js';
import { resolveRunOnlyOnceByOrg } from '../actionsProvider/actionTypes.js';
import { authOrg } from './authUtils.js';
import { findUserByUsernameLike } from './orgUtils.js';
import { parsePromotionBranchName } from './promotionBranchUtils.js';
import { DEV_SANDBOXES_BRANCH_NAME, evaluateActionBranchFilter, getEffectiveActionContext } from './actionUtils.js';
import { t } from './i18n.js';
import { BackpromoteActionRow, BackpromoteCommentStore, backpromoteActionKey, upsertActionRow } from './backpromoteCommentUtils.js';
import { buildIdentityKeyFromProvider, findIdenticalActionRun, formatIdenticalActionSource, markIdentitySeen, recordSuccessfulActionRun } from './deploymentActionIdentityUtils.js';

// ---- Interfaces ----

/** A first-parent commit on the parent branch, with its associated/inherited PRs */
export interface BackpromotePrGroup {
  /** The first-parent commit on the parent branch (what the user selects from) */
  commit: {
    hash: string;
    message: string;
    author: string;
    date: string;
  };
  /** PRs associated with this commit (direct merge or inherited through multi-hop merges) */
  associatedPrs: Array<{
    id: number;
    title: string;
    author: string;
    webUrl: string;
    sourceBranch: string;
    /** The commit that names this Pull Request (its merge commit, or its squash commit) */
    commit?: string;
  }>;
  /** PR-scoped configs for deployment actions and test classes (merged from all associated PRs) */
  prConfigs: Array<{ config: any; prId: number; prTitle: string }>;
}

// ---- List first-parent commits with associated PRs ----

/**
 * A merge commit that resolves to no Pull Request number is represented by a "virtual" Pull
 * Request built from its source branch, so the work still shows up. It must be added at most once
 * per group, and never when a real Pull Request of that same branch is already in the group: a
 * branch merged twice (a re-merge, a fix pushed after the first merge) would otherwise be listed
 * once with its number and once as an unusable "-" row.
 */
export function shouldAddVirtualPullRequest(
  associatedPrs: Array<{ sourceBranch?: string }>,
  seenPrIds: Set<number>,
  sourceBranch: string
): boolean {
  if (!sourceBranch || seenPrIds.has(0)) {
    return false;
  }
  return !associatedPrs.some((pr) => (pr.sourceBranch || '').toLowerCase() === sourceBranch.toLowerCase());
}

/**
 * `<child> <parent> <parent>...` lines of `git rev-list --parents`, as a map.
 */
export function parseCommitParents(revListOutput: string): Map<string, string[]> {
  const parents = new Map<string, string[]>();
  for (const line of (revListOutput || '').split('\n')) {
    const hashes = line.trim().split(/\s+/).filter((hash) => hash.length > 0);
    if (hashes.length > 0) {
      parents.set(hashes[0], hashes.slice(1));
    }
  }
  return parents;
}

/**
 * The commits each first-parent commit of a branch brought in.
 *
 * Walking the graph, not comparing dates: a cherry-picked commit keeps the author date it had on
 * the branch it came from, so it lands out of order. Attributing it by date gives it to whichever
 * merge happens to bracket that date, which for a promotion branch is the wrong one: the stories
 * of a promotion end up counted under the merge before it, and the merge that really carried them
 * ends up empty. Promotion branches are made of nothing but cherry-picks, so this is the normal
 * case, not an edge case.
 *
 * A commit shared by two merges belongs to the older one, which is why the first-parent commits
 * are walked oldest first.
 *
 * `extraBoundaries` are commits that stop the walk without getting a list of their own: a vehicle
 * merge opened up into the commits it brought in is no longer a candidate, but it must not be
 * swallowed by the merge that follows it either.
 */
export function attributeCommitsToFirstParents<T extends { hash: string }>(
  firstParentCommits: T[],
  allCommits: T[],
  parentsByHash: Map<string, string[]>,
  extraBoundaries: Set<string> = new Set(),
): Map<string, T[]> {
  const commitByHash = new Map(allCommits.map((commit) => [commit.hash, commit]));
  const positionByHash = new Map(allCommits.map((commit, index) => [commit.hash, index]));
  const firstParentShas = new Set([...firstParentCommits.map((commit) => commit.hash), ...extraBoundaries]);
  const assigned = new Set<string>();
  const result = new Map<string, T[]>();
  for (const mergeCommit of firstParentCommits) {
    const collected: T[] = [];
    const queue: string[] = [mergeCommit.hash];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const hash = queue.shift() as string;
      if (visited.has(hash)) {
        continue;
      }
      visited.add(hash);
      // Another first-parent commit owns its own side of the history, and a commit already
      // attributed belongs to the older merge that brought it in
      if ((hash !== mergeCommit.hash && firstParentShas.has(hash)) || assigned.has(hash)) {
        continue;
      }
      const commit = commitByHash.get(hash);
      if (!commit) {
        continue; // outside the window being listed
      }
      collected.push(commit);
      assigned.add(hash);
      for (const parentHash of parentsByHash.get(hash) || []) {
        queue.push(parentHash);
      }
    }
    // Back to the order of `git log`, which the Pull Request matching below relies on
    collected.sort((a, b) => (positionByHash.get(a.hash) ?? 0) - (positionByHash.get(b.hash) ?? 0));
    result.set(mergeCommit.hash, collected);
  }
  return result;
}

/** How many times a vehicle merge may be opened up again: integration -> uat -> preprod is 2 */
const MAX_VEHICLE_SPLIT_DEPTH = 5;
// Numbers read in messages but missed by the listing of merged Pull Requests, asked for one by one
const MAX_PULL_REQUESTS_FETCHED_BY_NUMBER = 50;

/**
 * The branches a merge commit merged in, as far as they can be read: the message ("Merge branch
 * 'X' into Y" for git and GitLab, "Merge pull request #N from org/X" for GitHub) and the source
 * branch of the Pull Request the merge commit closed.
 *
 * Only the merge commit itself is looked at, never the commits it brought in: a feature branch
 * that synced with its major branch before being merged holds such a merge, and reading it here
 * would turn the feature into a vehicle.
 */
export function mergedSourceBranches(
  commit: { hash: string; message: string; body?: string },
  mergeCommitToPr: Map<string, number>,
  prDetailsMap: Map<number, any>,
  isPullRequestOf: (num: number, commit: { hash: string; message: string; body?: string }) => boolean = () => true,
): string[] {
  const branches: string[] = [];
  const messageBranch = extractSourceBranchFromMessage(commit.message);
  if (messageBranch) {
    branches.push(messageBranch);
  }
  const gitHubMatch = commit.message.match(/Merge pull request #\d+ from (\S+)/);
  if (gitHubMatch) {
    // owner/branch, and a branch name can hold slashes of its own
    const parts = gitHubMatch[1].split('/');
    branches.push(parts.length > 1 ? parts.slice(1).join('/') : gitHubMatch[1]);
  }
  // Azure DevOps writes the same sentence without the # and with the target branch after it, and
  // the source branch is given as it is, with no owner in front
  const azureMatch = commit.message.match(/Merge pull request \d+ from (\S+) into \S+/);
  if (azureMatch) {
    branches.push(azureMatch[1]);
  }
  const prNumber = mergeCommitToPr.get(commit.hash) ?? extractPrNumbersFromCommit(commit).find((num) => isPullRequestOf(num, commit));
  const pullRequest = prNumber ? prDetailsMap.get(prNumber) : null;
  if (pullRequest?.sourceBranch) {
    branches.push(pullRequest.sourceBranch);
  }
  return [...new Set(branches.filter((branch) => branch))];
}

/**
 * Whether a merge only moves other merges: a major branch merged into the next one
 * (integration -> uat), or a promotion branch merged into its target.
 */
export function isVehicleMerge(branches: string[], majorBranchNames: string[]): boolean {
  const majorBranches = new Set((majorBranchNames || []).map((branch) => (branch || '').toLowerCase()).filter((branch) => branch));
  return branches.some(
    (branch) => majorBranches.has(branch.toLowerCase()) || parsePromotionBranchName(branch) !== null
  );
}

/**
 * Replace every vehicle merge of a first-parent list by the first-parent commits it brought in.
 *
 * A promotion cherry-picks one candidate at a time, and a candidate is a first-parent commit of
 * the source branch. On a pipeline where User Stories are merged into `integration` and
 * `integration` is then merged into `uat`, every first-parent commit of `uat` is one of those
 * major-to-major merges: the whole promotion window is a single row, and picking one User Story
 * carries every story merged in the same sync. Opening the vehicle up gives back one row per
 * User Story, each cherry-picking its own merge commit.
 *
 * The list stays in `git log` order (newest first), the sub-commits taking the place of the
 * vehicle they came from. The loop runs again over what it produced, so a promotion merged into
 * `integration` and carried to `uat` by a sync is opened up in turn. Only a merge with exactly two
 * parents is opened up: an octopus merge would lose every side but the second one.
 *
 * A sub-commit already listed elsewhere is never added a second time. Branches merged both ways
 * produce exactly that: `main` merged into `uat` opens up into the first-parent commits of `main`,
 * one of which is a `uat` -> `main` back-merge, and opening that one up in turn gives back the
 * `uat` commits the list started from. The repeats were offered twice in the promotion prompt, and
 * a vehicle whose whole content is already listed carries nothing, so it is dropped rather than
 * kept as a row that cherry-picks a merge commit.
 */
export async function splitVehicleMerges<T extends { hash: string; message: string }>(
  firstParentCommits: T[],
  majorBranchNames: string[],
  parentsByHash: Map<string, string[]>,
  windowHashes: Set<string>,
  vehicleBranchesOf: (commit: T) => string[],
  logFirstParents: (fromCommit: string, toCommit: string) => Promise<T[]>,
): Promise<T[]> {
  let current = firstParentCommits;
  for (let depth = 0; depth < MAX_VEHICLE_SPLIT_DEPTH; depth++) {
    let changed = false;
    const next: T[] = [];
    // What the list already holds: the commits still to be walked at this depth, plus the ones
    // already pushed. The vehicle being opened up is leaving the list, so it never counts itself.
    const presentHashes = new Set(current.map((commit) => commit.hash));
    for (const commit of current) {
      const parents = parentsByHash.get(commit.hash) || [];
      if (parents.length !== 2 || !isVehicleMerge(vehicleBranchesOf(commit), majorBranchNames)) {
        next.push(commit);
        continue;
      }
      const subCommits = await logFirstParents(parents[0], parents[1]);
      // A back-merge from the target branch opens up into commits that sit before the merge base,
      // outside the window being listed: nothing is known about them, and they are already in the
      // target branch anyway. The vehicle stays whole rather than becoming a page of dead rows.
      if (subCommits.length === 0 || subCommits.some((subCommit) => !windowHashes.has(subCommit.hash))) {
        next.push(commit);
        continue;
      }
      const newSubCommits = subCommits.filter(
        (subCommit) => subCommit.hash !== commit.hash && !presentHashes.has(subCommit.hash)
      );
      changed = true;
      if (newSubCommits.length === 0) {
        // Everything this vehicle carries is already listed on its own rows: it adds nothing.
        continue;
      }
      for (const subCommit of newSubCommits) {
        presentHashes.add(subCommit.hash);
      }
      next.push(...newSubCommits);
    }
    current = next;
    if (!changed) {
      break;
    }
  }
  return current;
}

export async function listMergedPrsWithCommits(
  parentBranch: string,
  currentBranch: string,
  sinceCommit: string | null,
  commandThis: any,
  options: { splitVehicleMergesFrom?: string[]; maxCount?: number } = {},
): Promise<BackpromotePrGroup[]> {
  const maxCount = options.maxCount && options.maxCount > 0 ? options.maxCount : 50;
  const maxAllCommits = Math.max(500, maxCount * 10);
  uxLog('action', commandThis, c.cyan(t('backpromoteListingMergedPrs', { parentBranch: c.green(parentBranch) })));

  // Get first-parent commits on the parent branch (only direct merges/commits, not inherited ones)
  let firstParentLog;
  try {
    if (sinceCommit) {
      firstParentLog = await git().log(['--first-parent', `${sinceCommit}..${parentBranch}`]);
    } else {
      // No starting point: the most recent first-parent commits
      firstParentLog = await git().log(['--first-parent', '-n', String(maxCount), parentBranch]);
    }
  } catch {
    return [];
  }
  if (!firstParentLog || firstParentLog.all.length === 0) {
    return [];
  }

  // For each first-parent commit, discover the associated/inherited PRs
  // by looking at ALL commits reachable from it (not just first-parent)
  const allCommitsLog = sinceCommit
    ? await git().log([`${sinceCommit}..${parentBranch}`]).catch(() => null)
    : await git().log(['-n', String(maxAllCommits), parentBranch]).catch(() => null);
  const allCommits = [...(allCommitsLog?.all || [])];

  // The parent of every commit of the window, in one call: which merge brought a commit in is a
  // question about the graph, and answering it from the dates is wrong for cherry-picks.
  const revListArgs = sinceCommit
    ? ['rev-list', '--parents', `${sinceCommit}..${parentBranch}`]
    : ['rev-list', '--parents', '-n', String(maxAllCommits), parentBranch];
  const parentsByHash = parseCommitParents(await git().raw(revListArgs).catch(() => ''));

  // Discover PRs from all commits using the three strategies
  const prNumbersFromCommits = extractPrNumbersFromCommits(allCommits);
  const commitShaSet = new Set(allCommits.map((c) => c.hash));
  const sourceBranchesFromCommits = extractSourceBranchesFromCommits(allCommits);

  // Fetch merged PRs from git provider
  const gitProvider = await GitProvider.getInstance();
  const prDetailsMap = new Map<number, any>();
  const mergeCommitToPr = new Map<string, number>();
  const sourceBranchToPr = new Map<string, number>();
  // Whether the merged Pull Requests of this repository could be listed: only then can a number read
  // in a commit message be told apart from one that is not a Pull Request here
  let mergedPrsListed = false;

  if (gitProvider) {
    try {
      // Bounded by the window being listed: asking for every merged Pull Request of the repository
      // costs one extra API call per Pull Request on some providers
      const oldestCommitDate = allCommits
        .map((commit) => new Date(commit.date))
        .filter((date) => !isNaN(date.getTime()))
        .sort((a, b) => a.getTime() - b.getTime())[0];
      // GitHub, Bitbucket and Azure DevOps filter on the creation date: a long-lived Pull Request is
      // created long before the merge that puts it in the window
      const minDate = oldestCommitDate ? new Date(oldestCommitDate.getTime() - 180 * 24 * 60 * 60 * 1000) : undefined;
      const listedPrs = await gitProvider.listPullRequests({ status: 'merged', ...(minDate ? { minDate } : {}) });
      // GitHub and GitLab answer null when the API call failed: nothing can be told apart then
      mergedPrsListed = Array.isArray(listedPrs);
      const allMergedPrs = [...(listedPrs || [])];
      // The listing is bounded (pages, creation date, and Azure DevOps answers [] when its
      // repository is not configured), so a number it misses may still be a Pull Request here. Those
      // are asked for one by one: every number when nothing was listed, else only the numbers up to
      // the highest one listed. A number above it is not a Pull Request merged here, which is the
      // fork case, and asking would cost one call per upstream Pull Request.
      if (mergedPrsListed) {
        const listedNumbers = new Set(allMergedPrs.map((pr) => pr.idNumber).filter((num) => num));
        const highestListed = Math.max(0, ...listedNumbers);
        const toFetch = [...prNumbersFromCommits]
          .filter((num) => !listedNumbers.has(num) && (listedNumbers.size === 0 || num <= highestListed))
          .slice(0, MAX_PULL_REQUESTS_FETCHED_BY_NUMBER);
        const fetched = await Promise.all(toFetch.map((num) => gitProvider.getPullRequestById(num).catch(() => null)));
        for (const pr of fetched) {
          if (pr?.idNumber && pr.mergedDate) {
            allMergedPrs.push(pr);
          }
        }
      }
      for (const pr of allMergedPrs) {
        const prNum = pr.idNumber;
        if (!prNum) continue;
        const matchedByMessage = prNumbersFromCommits.has(prNum);
        const mergeSha = pr.mergeCommitSha;
        const matchedByMergeCommit = mergeSha && commitShaSet.has(mergeSha);
        const matchedBySourceBranch = pr.sourceBranch && sourceBranchesFromCommits.has(pr.sourceBranch);

        if (matchedByMessage || matchedByMergeCommit || matchedBySourceBranch) {
          prDetailsMap.set(prNum, pr);
          if (mergeSha) mergeCommitToPr.set(mergeSha, prNum);
          if (pr.sourceBranch) sourceBranchToPr.set(pr.sourceBranch, prNum);
        }
      }
    } catch (e) {
      uxLog('warning', commandThis, c.yellow(`[Backpromote] Unable to list pull requests: ${(e as Error).message}`));
    }
  }
  const isPullRequestOf = (num: number, commit: { hash: string; message: string; body?: string }) =>
    messageNumberIsPullRequestOf(num, commit, mergedPrsListed, prDetailsMap, commitShaSet);

  // A merge that only moves other merges (integration -> uat, a promotion merged into its target)
  // is opened up into the commits it brought in, so a promotion can carry one User Story instead
  // of a whole sync window. Only promotion:create asks for it, backpromote keeps its own grouping.
  const splitFrom = options.splitVehicleMergesFrom;
  const vehicleMergeHashes = new Set<string>();
  let firstParentNewestFirst = [...firstParentLog.all];
  if (splitFrom) {
    const windowHashes = new Set(allCommits.map((commit) => commit.hash));
    firstParentNewestFirst = await splitVehicleMerges(
      firstParentNewestFirst,
      splitFrom,
      parentsByHash,
      windowHashes,
      (commit) => mergedSourceBranches(commit, mergeCommitToPr, prDetailsMap, isPullRequestOf),
      async (fromCommit, toCommit) => {
        const log = await git().log(['--first-parent', `${fromCommit}..${toCommit}`]).catch(() => null);
        return [...(log?.all || [])];
      },
    );
    const keptHashes = new Set(firstParentNewestFirst.map((commit) => commit.hash));
    for (const commit of firstParentLog.all) {
      if (!keptHashes.has(commit.hash)) {
        vehicleMergeHashes.add(commit.hash);
      }
    }
  }

  // The commits each candidate brought in, read from the graph (see attributeCommitsToFirstParents).
  // The vehicle merges that were opened up still stop the walk: their own message names the sync,
  // not a User Story, and it must not be attributed to the merge that follows them.
  const childCommitsByMerge = attributeCommitsToFirstParents(
    [...firstParentNewestFirst].reverse(),
    allCommits,
    parentsByHash,
    vehicleMergeHashes,
  );

  // Build groups: one per first-parent commit, with associated PRs as details
  const firstParentCommits = [...firstParentNewestFirst].reverse(); // Chronological order
  const prGroups: BackpromotePrGroup[] = [];
  // The action files present at the parent ref, listed once: one `git show` per Pull Request
  // was one process per Pull Request, for a file most of them do not have
  const actionFilesAtRef = listActionFilesAtRef(parentBranch);

  for (const commit of firstParentCommits) {

    // The commits this merge brought in, read from the graph (see attributeCommitsToFirstParents)
    const childCommits = childCommitsByMerge.get(commit.hash) || [commit];

    // Discover associated PRs from child commits
    const associatedPrs: BackpromotePrGroup['associatedPrs'] = [];
    const seenPrIds = new Set<number>();
    const prConfigs: BackpromotePrGroup['prConfigs'] = [];

    for (const childCommit of childCommits) {
      let prNum: number | null = null;
      // The provider naming this very commit as the merge of a Pull Request is the surest answer
      if (mergeCommitToPr.has(childCommit.hash)) prNum = mergeCommitToPr.get(childCommit.hash)!;
      // A number in a message is only a Pull Request of this repository when the provider knows it.
      // A fork carries the squash commits of the repository it was forked from, "(#41)" included:
      // taken as is, that number sent the reads of the Backpromotes comments to a Pull Request that
      // does not exist here, and the whole plan stopped on a 404.
      if (prNum === null) {
        prNum = extractPrNumbersFromCommit(childCommit).find((num) => isPullRequestOf(num, childCommit)) ?? null;
      }
      const sourceBranch = extractSourceBranchFromMessage(childCommit.message);
      if (prNum === null && sourceBranch && sourceBranchToPr.has(sourceBranch)) prNum = sourceBranchToPr.get(sourceBranch)!;

      if (prNum !== null && !seenPrIds.has(prNum)) {
        seenPrIds.add(prNum);
        const prDetail = prDetailsMap.get(prNum);
        const prTitle = prDetail?.title || `PR #${prNum}`;
        associatedPrs.push({
          id: prNum,
          title: prTitle,
          author: prDetail?.authorName || childCommit.author_name,
          webUrl: prDetail?.webUrl || '',
          sourceBranch: prDetail?.sourceBranch || sourceBranch || '',
          commit: childCommit.hash,
        });
        const prConfig = await loadPrConfig(prNum, parentBranch, actionFilesAtRef);
        if (prConfig) prConfigs.push({ config: prConfig, prId: prNum, prTitle });
      } else if (sourceBranch && shouldAddVirtualPullRequest(associatedPrs, seenPrIds, sourceBranch)) {
        // Virtual PR from source branch name
        const titleMatch = childCommit.message.match(/^(.+?)\s*Merge branch/);
        const title = titleMatch ? titleMatch[1].trim() : sourceBranch;
        seenPrIds.add(0);
        associatedPrs.push({
          id: 0,
          title: title || sourceBranch,
          author: childCommit.author_name,
          webUrl: '',
          sourceBranch,
        });
      }
    }

    prGroups.push({
      commit: {
        hash: commit.hash,
        message: commit.message,
        author: commit.author_name,
        date: commit.date,
      },
      associatedPrs,
      prConfigs,
    });
  }

  return prGroups;
}

/**
 * Whether a number read in the message of a commit names a Pull Request of this repository that
 * this commit belongs to.
 *
 * A fork carries the history of the repository it was forked from, with that repository's numbers
 * in its squash subjects: "(#41)" can name no Pull Request here at all, and "(#1)" can name one of
 * the fork's own that has nothing to do with the commit. The provider tells the two apart: a
 * number it does not list is not a Pull Request here, and a number whose merge commit is another
 * commit of the same window is not this commit's, unless this commit is a cherry-pick of work from
 * it, which is what a promotion branch is made of. A merge commit outside the window proves
 * nothing on its own (Azure DevOps can report one that never reached the target branch), so there
 * the title of the Pull Request has to be in the message: the fork's own #1, merged before the
 * window, does not carry the title of the course's #1. The message is trusted as it is when the
 * Pull Requests could not be listed at all.
 */
export function messageNumberIsPullRequestOf(
  num: number,
  commit: { hash: string; message?: string; body?: string },
  mergedPrsListed: boolean,
  prDetailsMap: Map<number, { mergeCommitSha?: string; title?: string }>,
  windowShas: Set<string>,
): boolean {
  if (!mergedPrsListed) {
    return true;
  }
  const pr = prDetailsMap.get(num);
  if (!pr) {
    return false;
  }
  if (!pr.mergeCommitSha || pr.mergeCommitSha === commit.hash) {
    return true;
  }
  if (/\(cherry picked from commit [0-9a-f]{7,40}\)/.test(commit.body || '')) {
    return true;
  }
  if (windowShas.has(pr.mergeCommitSha)) {
    return false;
  }
  const title = (pr.title || '').trim().toLowerCase();
  return !title || `${commit.message || ''}\n${commit.body || ''}`.toLowerCase().includes(title);
}

// Extract all source branch names from merge commit messages
function extractSourceBranchesFromCommits(commits: Array<{ message: string }>): Set<string> {
  const branches = new Set<string>();
  for (const commit of commits) {
    const branch = extractSourceBranchFromMessage(commit.message);
    if (branch) {
      branches.add(branch);
    }
  }
  return branches;
}

// Extract source branch name from a merge commit message.
// GitLab: "TITLE Merge branch 'feature/FOO' into 'TARGET'"
// Git merge: "Merge branch 'feature/FOO' into TARGET"
// Also handles: "Merge commit 'SHA' into BRANCH"
function extractSourceBranchFromMessage(message: string): string | null {
  // Match "Merge branch 'BRANCH_NAME' into"
  const branchMatch = message.match(/Merge branch '([^']+)' into/);
  if (branchMatch) {
    return branchMatch[1];
  }
  return null;
}

// Extract all PR/MR numbers referenced in commit messages
function extractPrNumbersFromCommits(commits: Array<{ message: string; body?: string }>): Set<number> {
  const prNumbers = new Set<number>();
  for (const commit of commits) {
    for (const num of extractPrNumbersFromCommit(commit)) {
      prNumbers.add(num);
    }
  }
  return prNumbers;
}

/**
 * The Pull Request numbers of a commit. git log gives the subject as `message` and the rest as
 * `body`, and GitLab writes its merge request number in the body ("Merge branch 'X' into 'Y'",
 * then "See merge request group/project!12"): read from the subject alone, a GitLab merge commit
 * names no merge request, and every candidate of a promotion listed without the provider is a "-"
 * row that cannot be selected. Only the GitLab sentence is read in the body, never the generic #N
 * references a description may hold.
 */
export function extractPrNumbersFromCommit(commit: { message: string; body?: string }): number[] {
  const fromSubject = extractPrNumbersFromMessage(commit.message || '');
  if (fromSubject.length > 0 || !commit.body) {
    return fromSubject;
  }
  const numbers: number[] = [];
  const pattern = /See merge request [^!\s]*!(\d+)/g;
  let match;
  while ((match = pattern.exec(commit.body)) !== null) {
    const num = parseInt(match[1], 10);
    if (num > 0) {
      numbers.push(num);
    }
  }
  return [...new Set(numbers)];
}

// Extract PR/MR numbers from a single commit message.
// Matches patterns like: #123, Merge pull request #123, !123 (GitLab MR syntax)
export function extractPrNumbersFromMessage(message: string): number[] {
  const numbers: number[] = [];
  // GitHub: "Merge pull request #123" or just "#123" in the message
  // GitLab: "Merge branch ... into ... See merge request org/repo!123"
  // Azure DevOps: "Merged PR 123:"
  const patterns = [
    /Merge pull request #(\d+)/g,
    /See merge request [^!]*!(\d+)/g,
    /Merged PR (\d+)/g,
    // Azure DevOps completing a Pull Request without fast-forward, which is what keeps the -x
    // trailers of a cherry-pick: "Merge pull request 52 from feature/X into integration", with no #
    /Merge pull request (\d+) from \S+ into \S+/g,
    // Generic #NNN reference (but avoid matching issue numbers in the middle of words).
    // An opening bracket counts as a boundary: a GitHub squash merge writes the number as
    // "US-057 Park an installation that is waiting for parts (#7)", so requiring whitespace
    // before the # missed the most common commit subject GitHub produces.
    /(?:^|[\s([])#(\d+)(?:\s|$|[,.):\]])/g,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(message)) !== null) {
      const num = parseInt(match[1], 10);
      if (num > 0) {
        numbers.push(num);
      }
    }
  }
  return [...new Set(numbers)];
}

/**
 * The deployment actions and Apex test classes a Pull Request declares, read from the parent branch
 * ref rather than from the checked out branch: a backpromote runs from a User Story branch that is
 * behind the parent branch, where the file of a Pull Request merged since does not exist yet.
 */
async function loadPrConfig(prId: number, ref: string | null, filesAtRef: Set<string> | null = null): Promise<any | null> {
  const repoPath = `scripts/actions/.sfdx-hardis.${prId}.yml`;
  let content: string | null = null;
  if (ref && (filesAtRef === null || filesAtRef.has(repoPath))) {
    const show = spawnSync('git', ['show', `${ref}:${repoPath}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (show.status === 0) {
      content = show.stdout;
    }
  }
  if (content === null) {
    const prConfigFile = path.join('scripts', 'actions', `.sfdx-hardis.${prId}.yml`);
    if (!fs.existsSync(prConfigFile)) {
      return null;
    }
    content = await fs.readFile(prConfigFile, 'utf-8');
  }
  try {
    const { loadYaml } = await import('./yamlUtils.js');
    return loadYaml(content);
  } catch {
    return null;
  }
}

/** The Pull Request action files present at a ref (scripts/actions/.sfdx-hardis.<pr>.yml), null when the ref cannot be read */
function listActionFilesAtRef(ref: string | null): Set<string> | null {
  if (!ref) {
    return null;
  }
  // --full-tree: from a sub-folder, ls-tree reads the path relative to it and lists nothing
  const result = spawnSync('git', ['ls-tree', '-r', '--full-tree', '--name-only', ref, '--', 'scripts/actions'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    return null;
  }
  return new Set((result.stdout || '').split(/\r?\n/).map((line) => line.trim().replace(/\\/g, '/')).filter((line) => line !== ''));
}

// ---- Execute deployment actions ----

export type BackpromoteActionCandidate = PrePostCommand & { prLabel: string; prId: number; commitHash: string };

/**
 * The deployment actions of the given groups for one phase. Actions not meant for developer
 * sandboxes are dropped, and so are the ones of the check-deployment-only context: a backpromote is
 * a real deployment. Branch filters are evaluated against the parent branch: the sandbox stands for
 * the branch it is backpromoted from. An invalid definition (both filter lists set) is a warning
 * rather than a failure: backpromote is an interactive developer command, not a pipeline gate.
 */
export function collectBackpromoteActions(
  selectedPrs: BackpromotePrGroup[],
  parentBranch: string,
  phase: 'commandsPreDeploy' | 'commandsPostDeploy',
  commandThis: any,
): BackpromoteActionCandidate[] {
  const allActions: BackpromoteActionCandidate[] = [];
  const targetBranchCandidates = [DEV_SANDBOXES_BRANCH_NAME, parentBranch];
  // Newest first, so an action moved to a fix Pull Request (movedFrom) drops its original copy of an
  // older Pull Request, and a Pull Request listed twice keeps one copy of its action. Two Pull
  // Requests reusing one id (a copied actions file) both keep theirs: an identical one runs once at
  // execution time. The result goes back to the chronological order of the groups
  const groupIndex = new Map(selectedPrs.map((group, index) => [group.commit.hash, index]));
  for (const prGroup of [...selectedPrs].reverse()) {
    for (const { config: prConfig, prId, prTitle } of prGroup.prConfigs) {
      const commands = prConfig[phase];
      if (!Array.isArray(commands)) continue;
      const prLabel = prId > 0 ? `#${prId} - ${prTitle}` : prTitle;
      for (const cmd of commands) {
        if (!cmd || !cmd.id) continue;
        if (getEffectiveActionContext(cmd, phase === 'commandsPreDeploy' ? 'pre-deploy' : 'post-deploy') === 'check-deployment-only') continue;
        const branchFilterVerdict = evaluateActionBranchFilter(cmd, targetBranchCandidates);
        if (branchFilterVerdict.run === false) {
          if (branchFilterVerdict.invalid) {
            uxLog('warning', commandThis, c.yellow(`[Backpromote] ${cmd.label}: ${branchFilterVerdict.reason}`));
          } else {
            uxLog('log', commandThis, c.grey(`[Backpromote] ${t('backpromoteActionSkippedBranchFilter', { label: cmd.label })}`));
          }
          continue;
        }
        if (allActions.some((action) => action.id === cmd.id && (action.prId === prId || Number(action.movedFrom) === prId))) {
          continue;
        }
        allActions.push({ ...cmd, prLabel, prId, commitHash: prGroup.commit.hash });
      }
    }
  }
  return allActions.sort((a, b) => (groupIndex.get(a.commitHash) ?? 0) - (groupIndex.get(b.commitHash) ?? 0));
}

/** What happened to one action of a backpromote. identical: done by an identical action of the same run */
export type BackpromoteActionOutcome = 'run' | 'skipped' | 'failed' | 'pending' | 'identical';

export interface BackpromoteActionsOutcome {
  run: string[];
  skipped: string[];
  failed: string[];
  pending: string[];
  // The skipped actions that an identical action of the same backpromote did (also in skipped)
  identical: string[];
  // The outcome of each action by its key (<Pull Request>:<pre|post>:<id>): the lists above hold ids,
  // which two Pull Requests can reuse
  byKey: Record<string, BackpromoteActionOutcome>;
}

/**
 * Run the actions of one phase in the sandbox, with the actions table of the "Backpromotes" comment
 * as the state store: an action with a success row for this sandbox and org id is skipped (unless
 * runOnlyOnceByOrg is false), and every outcome is written as soon as the action finishes, so that
 * an action that ran before a failed deployment is not run again. A manual action, or an action
 * whose custom username cannot be authenticated, is written as pending: the user confirms it later.
 */
export async function executeBackpromoteActions(options: {
  actions: BackpromoteActionCandidate[];
  phase: 'commandsPreDeploy' | 'commandsPostDeploy';
  selectedActionIds: Set<string>;
  alreadyRun: Map<string, BackpromoteActionRow>;
  sandboxName: string;
  orgId: string;
  orgLabel: string;
  user: string;
  conn: any;
  store: BackpromoteCommentStore;
  commandThis: any;
}): Promise<BackpromoteActionsOutcome> {
  const outcome: BackpromoteActionsOutcome = { run: [], skipped: [], failed: [], pending: [], identical: [], byKey: {} };
  const phase: 'pre' | 'post' = options.phase === 'commandsPreDeploy' ? 'pre' : 'post';
  // Into the id lists that panels already read, and under the key of the action
  const settle = (action: BackpromoteActionCandidate, result: BackpromoteActionOutcome) => {
    outcome.byKey[backpromoteActionKey(action.prId, phase, action.id)] = result;
    if (result === 'identical') {
      outcome.skipped.push(action.id);
      outcome.identical.push(action.id);
    } else {
      outcome[result].push(action.id);
    }
  };
  const record = async (action: BackpromoteActionCandidate, status: BackpromoteActionRow['status']) => {
    if (action.prId <= 0) {
      return;
    }
    const row: BackpromoteActionRow = { actionId: action.id, label: action.label, phase, sandboxName: options.sandboxName, orgId: options.orgId, orgLabel: options.orgLabel, date: new Date().toISOString(), status, user: options.user };
    try {
      await options.store.update(action.prId, (state) => upsertActionRow(state, row));
    } catch (e) {
      uxLog('warning', options.commandThis, c.yellow(t('backpromoteCommentWriteFailed', { pr: action.prId, message: (e as Error).message })));
    }
  };
  const toRun = options.actions.filter((action) => options.selectedActionIds.has(action.id));
  if (toRun.length === 0) {
    return outcome;
  }
  uxLog('action', options.commandThis, c.cyan(t('backpromoteExecutingActions', { count: toRun.length, phase: phase === 'pre' ? t('actionWhenPreDeploy') : t('actionWhenPostDeploy') })));
  globalThis.jsForceConn = options.conn;
  for (const action of toRun) {
    const previous = options.alreadyRun.get(backpromoteActionKey(action.prId, phase, action.id));
    if (previous && previous.status === 'success' && resolveRunOnlyOnceByOrg(action)) {
      uxLog('log', options.commandThis, c.grey(t('backpromoteActionAlreadyRun', { label: action.label, date: previous.date.substring(0, 10) })));
      settle(action, 'skipped');
      continue;
    }
    if (action.type === 'manual') {
      uxLog('warning', options.commandThis, c.yellow(t('backpromoteManualActionPending', { label: action.label })));
      settle(action, 'pending');
      await record(action, 'pending');
      continue;
    }
    const actionInstance: any = await ActionsProvider.buildActionInstance(action);
    if (!actionInstance) {
      settle(action, 'skipped');
      continue;
    }
    // An identical action (same type, phase, user and parameters) of another Pull Request already ran
    // in this backpromote: its work is in the sandbox, so this one is written as done without logging
    // in nor running. An action written twice in one Pull Request runs twice.
    const identityKey = buildIdentityKeyFromProvider(actionInstance, action, phase === 'pre' ? 'pre-deploy' : 'post-deploy');
    const identicalRun = markIdentitySeen(identityKey, action.prId) ? null : findIdenticalActionRun(identityKey);
    if (identicalRun) {
      uxLog('log', options.commandThis, c.grey(t('backpromoteActionIdentical', { label: action.label, identicalLabel: identicalRun.ref.label, source: formatIdenticalActionSource(identicalRun.ref) })));
      settle(action, 'identical');
      await record(action, 'success');
      continue;
    }
    if (action.customUsername) {
      const user = await findUserByUsernameLike(action.customUsername, options.conn).catch(() => null);
      let authenticated = false;
      if (user) {
        try {
          authenticated = (await authOrg('', { forceUsername: user.Username, instanceUrl: options.conn.instanceUrl, setDefault: false })) === true;
        } catch {
          authenticated = false;
        }
      }
      if (!user || !authenticated) {
        uxLog('warning', options.commandThis, c.yellow(t('backpromoteActionLoginAsFailed', { username: action.customUsername, label: action.label })));
        settle(action, 'pending');
        await record(action, 'pending');
        continue;
      }
      uxLog('log', options.commandThis, c.green(t('backpromoteActionLoginAsSuccess', { username: user.Username, label: action.label })));
      actionInstance.customUsernameToUse = user.Username;
    }
    let status: BackpromoteActionRow['status'] = 'success';
    try {
      uxLog('action', options.commandThis, c.cyan(t('backpromoteRunningAction', { label: action.label })));
      const result = await actionInstance.runWithWaitFor(action);
      const code = result?.statusCode || 'success';
      if (code === 'manual') {
        status = 'pending';
      } else if (['failed', 'not-run'].includes(code)) {
        status = 'failed';
      } else if (code === 'skipped') {
        settle(action, 'skipped');
        continue;
      }
    } catch (e) {
      uxLog('error', options.commandThis, c.red(`[Backpromote] ${t('backpromoteActionFailedWithMessage', { label: action.label, message: (e as Error).message })}`));
      status = 'failed';
    }
    if (status === 'success') {
      uxLog('success', options.commandThis, c.green(`[Backpromote] ${t('backpromoteActionCompletedSuccessfully', { label: action.label })}`));
      settle(action, 'run');
      recordSuccessfulActionRun(identityKey, { ref: { actionId: action.id, label: action.label, pr: action.prId } });
    } else if (status === 'pending') {
      settle(action, 'pending');
    } else {
      settle(action, 'failed');
    }
    await record(action, status);
  }
  return outcome;
}
/* jscpd:ignore-end */
