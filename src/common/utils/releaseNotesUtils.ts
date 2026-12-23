/* jscpd:ignore-start */
import c from "chalk";
import fs from './fsUtils.js';
import * as os from "os";
import * as path from "path";
import Papa from "papaparse";
import { arrayUniqueByKey, execCommand, getCurrentGitBranch, git, isCI, uxLog, uxLogTable } from "./index.js";
import { generatePdfFileFromMarkdown } from "./markdownUtils.js";
import { listVersionTags } from "./releaseVersionUtils.js";
import { findPreviousVersionTag, parseReleaseVersion, VersionTag } from "./releaseVersionRules.js";
import { CommonPullRequestInfo, GitProvider } from "../gitProvider/index.js";
import { Ticket, TicketProvider } from "../ticketProvider/index.js";
import { listMajorOrgs, isProduction } from "./orgConfigUtils.js";
import { getGitDeltaScope, callSfdxGitDelta } from "./gitUtils.js";
import { parsePackageXmlFile } from "./xmlUtils.js";
import {
  DeploymentActionStateEntry,
  loadDeploymentActionsState,
} from "./deploymentActionsStateUtils.js";
import { readActions } from "./actionUtils.js";
import { getDeclaredExternalTestProviders } from "../externalTestProvider/index.js";
import { refreshStartedExternalTestResults } from "../externalTestProvider/utils/externalTestRefresh.js";
import {
  describeExternalTestStateEntry,
  externalTestStateIcon,
  getExternalTestStateEntries,
  latestExternalTestEntriesInOrg,
  loadExternalTestState,
  type ExternalTestStateEntry,
} from "../externalTestProvider/utils/externalTestStateUtils.js";
import { externalTestCaseIcon, formatExternalTestDuration } from "../externalTestProvider/utils/externalTestFormat.js";
import { escapePrCommentCell, escapePrCommentInline } from "../gitProvider/utils/prCommentMarkdown.js";
import { isDeploymentActionsDisabled } from "./prePostCommandUtils.js";
import {
  buildPromotionIndex,
  expandPromotionPullRequests,
  findPromotionsCarryingIndexed,
  getPromotionBranchConfig,
  isPromotionPullRequest,
  parsePromotionPullRequestIds,
  PromotionBranchConfig,
} from "./promotionBranchUtils.js";
import { listDownstreamPromotionPullRequests, oldestPullRequestDate } from "./pullRequestUtils.js";
import { getConfig } from "../../config/index.js";
import { ActionWhen } from "../actionsProvider/actionsProvider.js";
import { AiProvider } from "../aiProvider/index.js";
import { PromptTemplate } from "../aiProvider/promptTemplates.js";
import { NotifProvider } from "../notifProvider/index.js";
import { NotifSeverity } from "../notifProvider/types.js";
import { loadExcelJs } from "./excelJsLoader.js";
import { MetadataResolver, RegistryAccess, VirtualTreeContainer } from "@salesforce/source-deploy-retrieve";
import { applyWorksheetFormatting } from "./filesUtils.js";
import { getNotificationButtons } from "./notifUtils.js";
import { prompts } from "./prompts.js";
import { WebSocketClient } from "../websocketClient.js";
import { t } from "./i18n.js";
import { writeReportFile } from "./reportFileWriteUtils.js";
import { CONSTANTS, getReportDirectory } from "../../config/index.js";

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface ReleaseNotesScope {
  fromCommit: string;
  toCommit: string;
  releaseTag?: string;
  previousTag?: string;
  targetBranch: string;
  sourceBranch?: string;
  mode: "prepare" | "post";
  fromDate?: string;
  toDate?: string;
  // Prepare mode: the open Pull Request that will deploy the release to the target branch
  pullRequestId?: number;
}

export interface MetadataChangeMap {
  added: Record<string, string[]>;
  deleted: Record<string, string[]>;
  addedCount: number;
  deletedCount: number;
  /** metadata type::member -> Pull Requests and commits that touched it */
  attribution?: Map<string, MetadataAttribution>;
}

export interface MetadataCommitInfo {
  sha: string;
  title: string;
  author: string;
  date: string;
}

export interface MetadataPrRef {
  idNumber: number;
  idStr: string;
  title: string;
  authorName: string;
}

export interface MetadataAttribution {
  pullRequests: MetadataPrRef[];
  commits: MetadataCommitInfo[];
}

export interface ContributorInfo {
  name: string;
  prCount: number;
}

export interface ReleaseNotesData {
  scope: ReleaseNotesScope;
  pullRequests: CommonPullRequestInfo[];
  tickets: Ticket[];
  metadataChanges: MetadataChangeMap;
  deploymentActions: DeploymentActionStateEntry[];
  // Latest stored result of each external test on the target org; null when the project declares no test tool
  externalTests?: ExternalTestStateEntry[] | null;
  contributors: ContributorInfo[];
  aiSummary?: string;
  /** ticket ID -> list of PR idStr that reference it */
  ticketToPrs: Map<string, string[]>;
  /** PR idStr -> list of ticket IDs found in it */
  prToTickets: Map<string, string[]>;
}

export interface ReleaseNotesResult {
  mdFile: string;
  pdfFile?: string;
  xlsxFile?: string;
  prCount: number;
  ticketCount: number;
  contributorCount: number;
}

// ---------------------------------------------------------------------------
// Generation (what hardis:doc:release-notes runs, also called by deploy:smart
// to publish the Release of a production version)
// ---------------------------------------------------------------------------

/**
 * Generates the release notes from the flags of hardis:doc:release-notes: Markdown, PDF (unless
 * pdf is false), XLSX, and the release notification in post mode. Returns the JSON of the command.
 */
export async function generateReleaseNotes(flags: any, commandRef: any): Promise<any> {
  const built = await buildReleaseNotes(flags, commandRef);
  if (built.data) {
    await sendReleaseNotification(built.data, built.pdfFile, built.xlsxFile, commandRef);
  }
  return built.result;
}

/**
 * The release notes files, without the notification: a production deployment sends it once the
 * Release of the git provider exists, so the notification can link to it. data is undefined when
 * the flags are refused.
 */
export async function buildReleaseNotes(
  flags: any,
  commandRef: any
): Promise<{ result: any; data?: ReleaseNotesData; pdfFile?: string; xlsxFile?: string }> {
  const agentMode = flags.agent === true;
  const outputFile = flags.outputfile || null;
  const withPdf = flags.pdf !== false;

  // Validate mutual exclusivity: tags vs dates
  const hasTagFlags = !!(flags["release-tag"] || flags["previous-tag"]);
  const hasDateFlags = !!(flags["from-date"] || flags["to-date"]);
  if (hasTagFlags && hasDateFlags) {
    uxLog("error", commandRef, c.red(t("releaseNotesInvalidFlagCombination")));
    return { result: { success: false } };
  }

  uxLog("action", commandRef, c.cyan(t("releaseNotesGenerating")));

  // 1. Resolve scope
  const scope = await resolveReleaseScope(flags, commandRef, agentMode);
  uxLog("action", commandRef, c.cyan(t("releaseNotesScopeResolved", { mode: scope.mode, branch: scope.targetBranch })));

  // 2. Collect pull requests
  uxLog("action", commandRef, c.cyan(t("releaseNotesCollectingPrs")));
  const leftOutVehicles: CommonPullRequestInfo[] = [];
  const pullRequests = await collectPullRequests(scope, commandRef, { includePromotions: flags["include-promotions"] === true, leftOutVehicles });
  uxLog("action", commandRef, c.cyan(t("releaseNotesPrsCollected", { count: String(pullRequests.length) })));
  // Note: PR table with ticket cross-references is displayed after ticket collection

  // 3. Collect tickets
  uxLog("action", commandRef, c.cyan(t("releaseNotesCollectingTickets")));
  const ticketResult = await collectTickets(pullRequests, commandRef);
  const tickets = ticketResult.tickets;
  const { ticketToPrs, prToTickets } = ticketResult;

  // Display tickets table
  if (tickets.length > 0) {
    uxLogTable(commandRef, tickets.map((tk) => ({
      ID: tk.id,
      Title: tk.subject || "",
      Status: tk.statusLabel || tk.status || "",
      Assignee: tk.assigneeLabel || tk.assignee || "",
      PRs: (ticketToPrs.get(tk.id) || []).map((id) => `#${id}`).join(", "),
    })), ["ID", "Title", "Status", "Assignee", "PRs"]);
  }

  // Display PR table with ticket cross-references
  if (pullRequests.length > 0) {
    uxLogTable(commandRef, pullRequests.map((pr) => ({
      "#": `#${pr.idStr}`,
      Title: pr.title,
      Author: pr.authorName || "",
      Merged: pr.mergedDate ? pr.mergedDate.split("T")[0] : "",
      Tickets: (prToTickets.get(pr.idStr) || []).join(", "),
    })), ["#", "Title", "Author", "Merged", "Tickets"]);
  }

  // Prepare output directory: hardis-report/release-notes/{branch}-{date}/
  const reportDate = await getReleaseDate(scope);
  const version = scope.releaseTag || scope.targetBranch;
  const releaseNotesDir = outputFile
    ? path.dirname(outputFile)
    : path.join(await getReportDirectory(), "release-notes", `${version}-${reportDate}`);
  await fs.ensureDir(releaseNotesDir);

  // 4. Collect metadata changes (copies package.xml / destructiveChanges.xml into output dir)
  uxLog("action", commandRef, c.cyan(t("releaseNotesCollectingMetadata")));
  const metadataChanges = await collectMetadataChanges(scope, commandRef, releaseNotesDir);
  metadataChanges.attribution = await collectMetadataAttribution(scope, metadataChanges, pullRequests, commandRef);
  if (metadataChanges.addedCount > 0 || metadataChanges.deletedCount > 0) {
    const metadataRows: any[] = [];
    for (const [mdType, members] of Object.entries(metadataChanges.added)) {
      metadataRows.push({ Type: prettifyMetadataType(mdType), Count: members.length, Change: "Added/Modified" });
    }
    for (const [mdType, members] of Object.entries(metadataChanges.deleted)) {
      metadataRows.push({ Type: prettifyMetadataType(mdType), Count: members.length, Change: "Deleted" });
    }
    uxLogTable(commandRef, metadataRows, ["Type", "Count", "Change"]);
  }

  // 5. Collect deployment actions
  uxLog("action", commandRef, c.cyan(t("releaseNotesCollectingActions")));
  const deploymentActions = await collectDeploymentActions(pullRequests, commandRef, scope.targetBranch);
  if (deploymentActions.length > 0) {
    uxLogTable(commandRef, deploymentActions.map((a) => ({
      Action: a.actionLabel,
      When: a.when,
      Status: a.status,
      PR: (a.prNumber ?? 0) > 0 ? `#${a.prNumber}` : "",
    })), ["Action", "When", "Status", "PR"]);
  }

  // 6. Collect the results of the external tests on the target org
  const externalTests = await collectExternalTestResults(pullRequests, leftOutVehicles, scope, commandRef);
  if (externalTests && externalTests.length > 0) {
    uxLogTable(commandRef, externalTests.map((entry) => ({
      "External test": entry.label,
      When: entry.when,
      Status: entry.status,
      Result: describeExternalTestStateEntry(entry),
    })), ["External test", "When", "Status", "Result"]);
  }

  // 7. Collect contributors
  const contributors = collectContributors(pullRequests);
  if (contributors.length > 0) {
    uxLogTable(commandRef, contributors.map((contributor) => ({
      Contributor: contributor.name,
      PRs: contributor.prCount,
    })), ["Contributor", "PRs"]);
  }

  // Build data structure
  const data: ReleaseNotesData = {
    scope,
    pullRequests,
    tickets,
    metadataChanges,
    deploymentActions,
    externalTests,
    contributors,
    ticketToPrs,
    prToTickets,
  };

  // 7. AI summary (optional)
  data.aiSummary = await generateReleaseSummary(data, commandRef);

  // 8. Build markdown report
  uxLog("action", commandRef, c.cyan(t("releaseNotesGeneratingMarkdown")));
  const markdown = await buildReleaseNotesMarkdown(data, reportDate);

  // Write markdown file into the release notes subfolder
  const mdFileName = `release-notes-${version}-${reportDate}.md`;
  const mdOutputFile = outputFile || path.join(releaseNotesDir, mdFileName);
  await fs.writeFile(mdOutputFile, markdown, "utf8");
  uxLog("success", commandRef, c.green(t("releaseNotesComplete", { outputFile: mdOutputFile })));
  WebSocketClient.sendReportFileMessage(mdOutputFile, `${t("releaseNotesReportTitle")} (MD)`, "report");

  // 9. Generate PDF (optional)
  let pdfFile: string | undefined;
  if (withPdf) {
    uxLog("action", commandRef, c.cyan(t("releaseNotesGeneratingPdf")));
    // Expand <details> sections for PDF
    const pdfMarkdown = markdown.replace(/<details[^>]*>/g, "").replace(/<\/details>/g, "").replace(/<summary>(.*?)<\/summary>/g, "### $1");
    const pdfSourceFile = mdOutputFile.replace(/\.md$/i, `.pdf-source-${Date.now()}.md`);
    await fs.writeFile(pdfSourceFile, pdfMarkdown, "utf8");
    // Landscape by default: the PR and ticket tables are wide and read better in landscape.
    // Keep the first column (ticket ID / PR number) on a single line so IDs like CLIENT-61034 don't wrap.
    const pdfResult = await generatePdfFileFromMarkdown(pdfSourceFile, {
      landscape: flags.portrait !== true,
      extraCss: "td:first-child, th:first-child { white-space: nowrap; }",
      silent: true,
    });
    if (pdfResult) {
      const defaultPdfFile = mdOutputFile.replace(/\.md$/i, ".pdf");
      try {
        await fs.copy(pdfResult, defaultPdfFile, { overwrite: true });
        if (pdfResult !== defaultPdfFile) {
          await fs.remove(pdfResult);
        }
        pdfFile = defaultPdfFile;
      } catch {
        pdfFile = typeof pdfResult === "string" ? pdfResult : undefined;
      }
      if (pdfFile) {
        uxLog("success", commandRef, c.green(t("pdfFileGeneratedFromDocumentation", { markdownFile: mdOutputFile, outputPdfFile: c.bold(pdfFile) })));
        WebSocketClient.sendReportFileMessage(pdfFile, `${t("releaseNotesReportTitle")} (PDF)`, "report");
      }
    }
    await fs.remove(pdfSourceFile).catch(() => {});
  }

  // 10. Generate XLSX
  uxLog("action", commandRef, c.cyan(t("releaseNotesGeneratingXlsx")));
  const xlsxFile = await buildReleaseNotesXlsx(data, mdOutputFile, commandRef);

  const result = {
    scope: {
      mode: scope.mode,
      targetBranch: scope.targetBranch,
      releaseTag: scope.releaseTag,
      previousTag: scope.previousTag,
    },
    counts: {
      pullRequests: pullRequests.length,
      tickets: tickets.length,
      contributors: contributors.length,
      metadataAdded: metadataChanges.addedCount,
      metadataDeleted: metadataChanges.deletedCount,
      deploymentActions: deploymentActions.length,
      externalTests: externalTests?.length ?? 0,
    },
    outputFile: mdOutputFile,
    pdfFile: pdfFile || null,
    xlsxFile: xlsxFile || null,
  };
  return { result, data, pdfFile, xlsxFile: xlsxFile || undefined };
}

// ---------------------------------------------------------------------------
// Scope resolution
// ---------------------------------------------------------------------------

export async function resolveReleaseScope(
  flags: any,
  commandRef: any,
  agentMode: boolean,
): Promise<ReleaseNotesScope> {
  const mode: "prepare" | "post" = flags.mode || (await promptMode(agentMode));
  const majorOrgs = await listMajorOrgs();

  // --- Tag-based scope ---
  if (flags["release-tag"]) {
    const releaseTag = flags["release-tag"];
    await assertTagExists(releaseTag, commandRef);
    // Read once: the previous tag and the target branch both come from the version tags
    const versionTags = await listVersionTags().catch(() => []);
    const previousTag = flags["previous-tag"] || (await findPreviousSemverTag(releaseTag, commandRef, versionTags));
    if (previousTag) {
      await assertTagExists(previousTag, commandRef);
    }
    const toCommit = await getCommitForTag(releaseTag);
    // The first release tag has no tag before it: bound the range with the first parent of the
    // tagged commit, as the post mode does for a first promotion, rather than an empty range
    const fromCommit = previousTag ? await getCommitForTag(previousTag) : (await getFirstParentCommit(toCommit)) || toCommit;
    // A version tag created by a deployment says which branch it was deployed to
    const taggedBranch = versionTags.find((tag) => tag.name === releaseTag && tag.managed)?.branch || null;
    const targetBranch = flags["target-branch"] || taggedBranch || (await detectTargetBranchForTag(releaseTag, majorOrgs, agentMode));
    return { fromCommit, toCommit, releaseTag, previousTag, targetBranch, mode };
  }

  // --- Date-based scope ---
  if (flags["from-date"] || flags["to-date"]) {
    const targetBranch = flags["target-branch"] || (await promptTargetBranch(majorOrgs, agentMode));
    return {
      fromCommit: "",
      toCommit: "",
      targetBranch,
      mode,
      fromDate: flags["from-date"] || undefined,
      toDate: flags["to-date"] || undefined,
    };
  }

  // --- Commit-based scope ---
  if (flags["merge-commit"] || flags["source-commit"]) {
    const targetBranch = flags["target-branch"] || (await promptTargetBranch(majorOrgs, agentMode));
    const toCommit = flags["merge-commit"] || "HEAD";
    let fromCommit = flags["source-commit"] || "";
    // When generating from a merge commit without an explicit source commit, bound the
    // range with the merge commit's first parent (the mainline before the go live), so the
    // metadata delta covers exactly what the merge introduced.
    if (!fromCommit && flags["merge-commit"]) {
      fromCommit = (await getFirstParentCommit(flags["merge-commit"])) || "";
    }
    return { fromCommit, toCommit, targetBranch, mode };
  }

  // --- Branch-based scope ---
  // Resolve target and source branches, with mutual inference support
  let targetBranch: string;
  let sourceBranch: string | null;

  if (flags["source-branch"] && !flags["target-branch"]) {
    // Source branch given but no target: infer target from mergeTargets config
    sourceBranch = flags["source-branch"] as string;
    const inferredTarget = findTargetBranchFromSource(sourceBranch, majorOrgs);
    if (inferredTarget) {
      targetBranch = inferredTarget;
      uxLog("action", commandRef, c.cyan(t("releaseNotesTargetBranchInferred", { branch: targetBranch })));
    } else {
      targetBranch = await promptTargetBranch(majorOrgs, agentMode);
    }
  } else {
    targetBranch = flags["target-branch"] || (await promptTargetBranch(majorOrgs, agentMode));
    sourceBranch = flags["source-branch"] || findSourceBranch(targetBranch, majorOrgs);
  }

  if (mode === "prepare") {
    // If sourceBranch is still unknown, prompt for it (needed to identify PRs)
    if (!sourceBranch) {
      const prompted = await promptSourceBranch(majorOrgs, targetBranch, agentMode, commandRef);
      if (prompted) {
        sourceBranch = prompted;
      }
    }
    // Look for open PR or compute hypothetical delta
    const gitProvider = await GitProvider.getInstance();
    let pullRequestId: number | undefined;
    if (gitProvider && sourceBranch) {
      const openPr = await gitProvider.findOpenPullRequest(sourceBranch, targetBranch);
      if (openPr) {
        pullRequestId = Number(openPr.id) || undefined;
        uxLog("action", commandRef, c.cyan(t("releaseNotesOpenPrFound", { id: String(openPr.id), branch: targetBranch })));
      } else {
        uxLog("action", commandRef, c.cyan(t("releaseNotesNoOpenPrFound", { branch: targetBranch })));
      }
    }
    // Compute delta between source and target branch
    if (sourceBranch) {
      try {
        const delta = await getGitDeltaScope(sourceBranch, targetBranch);
        return { fromCommit: delta.fromCommit, toCommit: delta.toCommit?.hash || "HEAD", targetBranch, sourceBranch, mode, pullRequestId };
      } catch (e: any) {
        uxLog("warning", commandRef, c.yellow(t("releaseNotesCouldNotComputeDelta", { message: e.message })));
      }
    }
    return { fromCommit: "", toCommit: "HEAD", targetBranch, sourceBranch: sourceBranch || undefined, mode, pullRequestId };
  }

  // Post mode: list merge commits on target branch and prompt user to select
  uxLog("action", commandRef, c.cyan(t("releaseNotesListingMergeCommits", { branch: targetBranch })));
  const mergeCommits = await listMergeCommitsOnBranch(targetBranch);
  if (mergeCommits.length > 0) {
    const selected = await promptMergeCommit(mergeCommits, agentMode, commandRef);
    if (selected) {
      const selectedIndex = mergeCommits.findIndex((mc) => mc.sha === selected.sha);
      const prevCommit = selectedIndex >= 0 && selectedIndex < mergeCommits.length - 1
        ? mergeCommits[selectedIndex + 1]
        : null;
      // The first promotion into a branch has no merge before it: bound the range with the
      // merge's first parent, as the merge-commit scope does, or the metadata delta is skipped
      // and the notes of every first promotion say no metadata changed
      return {
        fromCommit: prevCommit?.sha || (await getFirstParentCommit(selected.sha)) || "",
        toCommit: selected.sha,
        targetBranch,
        sourceBranch: sourceBranch || undefined,
        mode,
      };
    }
  }

  uxLog("action", commandRef, c.cyan(t("releaseNotesNoMergeCommitsFound", { branch: targetBranch })));

  // Fallback: use source-branch delta if no merge commits found
  if (sourceBranch) {
    try {
      const delta = await getGitDeltaScope(sourceBranch, targetBranch);
      return { fromCommit: delta.fromCommit, toCommit: delta.toCommit?.hash || "HEAD", targetBranch, sourceBranch, mode };
    } catch (e: any) {
      uxLog("warning", commandRef, c.yellow(t("releaseNotesCouldNotComputeDelta", { message: e.message })));
    }
  }
  return { fromCommit: "", toCommit: "HEAD", targetBranch, sourceBranch: sourceBranch || undefined, mode };
}

async function promptMode(agentMode: boolean): Promise<"prepare" | "post"> {
  if (agentMode || isCI) {
    return "post";
  }
  const response = await prompts({
    type: "select",
    name: "mode",
    message: c.cyanBright(t("releaseNotesModePrompt")),
    description: t("releaseNotesModePrompt"),
    choices: [
      { title: t("releaseNotesPrepareMode"), value: "prepare" },
      { title: t("releaseNotesPostMode"), value: "post" },
    ],
    initial: 0,
  });
  return response.mode || "post";
}

async function promptTargetBranch(majorOrgs: any[], agentMode: boolean): Promise<string> {
  if (agentMode || isCI) {
    const currentBranch = await getCurrentGitBranch();
    return currentBranch || "main";
  }
  const choices = majorOrgs.map((o: any) => ({ title: o.branchName, value: o.branchName }));
  if (choices.length === 0) {
    choices.push({ title: "main", value: "main" });
  }
  const response = await prompts({
    type: "select",
    name: "branch",
    message: c.cyanBright(t("releaseNotesTargetBranchPrompt")),
    description: t("releaseNotesTargetBranchPrompt"),
    choices,
    initial: 0,
  });
  return response.branch || "main";
}

interface MergeCommitInfo {
  sha: string;
  date: string;
  message: string;
}

// The merges happen on the git server: a local branch nobody pulled since misses the latest
// release. Fetch the branch, and read the remote-tracking copy when there is one.
async function freshBranchRef(branch: string): Promise<string> {
  // execCommand only swallows a failure for a --json command: for these two it
  // throws, and a branch that exists only locally, or an offline run, would end
  // up reported as a branch with no merge at all.
  try {
    await execCommand(`git fetch origin "${branch}"`, null, { fail: false, output: false });
  } catch {
    // No remote, or no network: the local branch is all there is
  }
  try {
    const remoteRef = await execCommand(`git rev-parse --verify --quiet "refs/remotes/origin/${branch}"`, null, {
      fail: false,
      output: false,
    });
    return remoteRef?.stdout?.trim() ? `origin/${branch}` : branch;
  } catch {
    return branch;
  }
}

async function listMergeCommitsOnBranch(branch: string, limit = 20): Promise<MergeCommitInfo[]> {
  try {
    const ref = await freshBranchRef(branch);
    const result = await execCommand(
      `git log --merges --first-parent "${ref}" --pretty=format:"%H|%cs|%s" -n ${limit}`,
      null,
      { fail: true },
    );
    if (!result.stdout?.trim()) {
      return [];
    }
    const lines = result.stdout.trim().split("\n").filter((l: string) => l.trim());
    return lines.map((line: string) => {
      const pipeIdx = line.indexOf("|");
      const pipe2Idx = line.indexOf("|", pipeIdx + 1);
      const sha = line.substring(0, pipeIdx).trim();
      const date = line.substring(pipeIdx + 1, pipe2Idx).trim();
      const message = line.substring(pipe2Idx + 1).trim();
      return { sha, date, message };
    }).filter((mc) => mc.sha.length > 0);
  } catch {
    return [];
  }
}

async function promptMergeCommit(
  commits: MergeCommitInfo[],
  agentMode: boolean,
  commandRef: any,
): Promise<MergeCommitInfo | null> {
  if (commits.length === 0) {
    return null;
  }
  if (agentMode || isCI) {
    const latest = commits[0];
    uxLog("action", commandRef, c.cyan(t("releaseNotesLatestMergeCommitUsed", { sha: latest.sha.substring(0, 8) })));
    return latest;
  }
  const choices = commits.map((commit) => ({
    title: `${commit.sha.substring(0, 8)} - ${commit.date} - ${commit.message}`,
    value: commit,
  }));
  const response = await prompts({
    type: "select",
    name: "commit",
    message: c.cyanBright(t("releaseNotesSelectMergeCommit")),
    description: t("releaseNotesSelectMergeCommit"),
    choices,
    initial: 0,
  });
  return response.commit || commits[0];
}

function findSourceBranch(targetBranch: string, majorOrgs: any[]): string | null {
  // Find the branch whose mergeTargets include the target branch
  const childOrg = majorOrgs.find((o: any) => (o.mergeTargets || []).includes(targetBranch));
  return childOrg?.branchName || null;
}

function findTargetBranchFromSource(sourceBranch: string, majorOrgs: any[]): string | null {
  // Find the first mergeTarget of the given source branch
  const sourceOrg = majorOrgs.find((o: any) => o.branchName === sourceBranch);
  const targets: string[] = sourceOrg?.mergeTargets || [];
  return targets.length > 0 ? targets[0] : null;
}

// Merging into a top branch (a major branch with no merge target, e.g. main) is a
// release; merging into any other major branch (e.g. integration -> uat) is only a
// promotion. Used to pick the right wording in the generated document.
export async function isPromotionTarget(targetBranch: string): Promise<boolean> {
  const majorOrgs = await listMajorOrgs();
  const targetOrg = majorOrgs.find((o: any) => o.branchName === targetBranch);
  if (!targetOrg) {
    // Unknown branch: keep the release wording
    return false;
  }
  return (targetOrg.mergeTargets || []).length > 0;
}

async function promptSourceBranch(
  majorOrgs: any[],
  targetBranch: string,
  agentMode: boolean,
  commandRef: any,
): Promise<string | null> {
  if (agentMode || isCI) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesNoSourceBranchForPrepare")));
    return null;
  }
  const choices = majorOrgs
    .filter((o: any) => o.branchName !== targetBranch)
    .map((o: any) => ({ title: o.branchName, value: o.branchName }));
  if (choices.length === 0) {
    return null;
  }
  const response = await prompts({
    type: "select",
    name: "branch",
    message: c.cyanBright(t("releaseNotesSourceBranchPrompt")),
    description: t("releaseNotesSourceBranchPrompt"),
    choices,
    initial: 0,
  });
  return response.branch || null;
}

async function detectTargetBranchForTag(releaseTag: string, majorOrgs: any[], agentMode: boolean): Promise<string> {
  // Try to find production branch
  const prodOrg = majorOrgs.find((o: any) => isProduction(o.branchName));
  if (prodOrg) {
    return prodOrg.branchName;
  }
  if (agentMode || isCI) {
    return (await getCurrentGitBranch()) || "main";
  }
  return promptTargetBranch(majorOrgs, agentMode);
}

async function assertTagExists(tag: string, commandRef: any): Promise<void> {
  try {
    const tags = await git().tags();
    if (!tags.all.includes(tag)) {
      uxLog("warning", commandRef, c.yellow(t("releaseNotesTagNotFound", { tag })));
    }
  } catch {
    // Ignore errors - tag may still work
  }
}

/**
 * The tag a release starts from. For a version tag (v1.5.0, v1.5.0-rc.3, or a release candidate in
 * the tag format of its branch), the rules of release versioning: a plain version starts from the
 * previous plain version, never from one of its own release candidates, and a release candidate
 * created by a deployment starts from the previous version of the same branch. Any other tag starts
 * from the tag before it in version order.
 */
export async function findPreviousSemverTag(currentTag: string, commandRef: any, versionTags?: VersionTag[]): Promise<string | undefined> {
  const tags = versionTags || (await listVersionTags().catch(() => []));
  if (parseReleaseVersion(currentTag) || tags.some((tag) => tag.name === currentTag)) {
    try {
      const previous = findPreviousVersionTag(currentTag, tags);
      if (previous) {
        uxLog("action", commandRef, c.cyan(t("releaseNotesPreviousTagAutoDetected", { tag: previous.name })));
      }
      return previous?.name;
    } catch {
      // Fall back on the version order below
    }
  }
  try {
    const tags = await git().tags(["--sort=-v:refname"]);
    const semverRegex = /^v?\d+\.\d+\.\d+/;
    const semverTags = tags.all.filter((t: string) => semverRegex.test(t));
    const currentIndex = semverTags.indexOf(currentTag);
    if (currentIndex >= 0 && currentIndex < semverTags.length - 1) {
      const previousTag = semverTags[currentIndex + 1];
      uxLog("action", commandRef, c.cyan(t("releaseNotesPreviousTagAutoDetected", { tag: previousTag })));
      return previousTag;
    }
    // If current tag not in list, try to find the first tag that is before it
    if (semverTags.length > 0 && currentIndex < 0) {
      return semverTags[0] !== currentTag ? semverTags[0] : undefined;
    }
  } catch {
    // Ignore
  }
  return undefined;
}

async function getCommitForTag(tag: string): Promise<string> {
  try {
    const result = await execCommand(`git rev-list -1 ${tag}`, null, { fail: true });
    return result.stdout.trim();
  } catch {
    return tag;
  }
}

// Resolve the first parent of a (merge) commit: the mainline state before the go live.
// Uses `--format=%P` (parents are space-separated) rather than `<commit>^1`, because the
// caret is the escape character in the Windows shell and would corrupt the ref.
async function getFirstParentCommit(commit: string): Promise<string | undefined> {
  try {
    const result = await execCommand(`git show -s --format=%P ${commit}`, null, { fail: true });
    const sha = result.stdout.trim().split(/\s+/)[0];
    return sha || undefined;
  } catch {
    return undefined;
  }
}

export async function getReleaseDate(scope: ReleaseNotesScope): Promise<string> {
  if (scope.mode === "prepare") {
    return new Date().toISOString().split("T")[0];
  }
  // Post mode: try to get the date from the toCommit
  if (scope.toCommit) {
    try {
      const result = await execCommand(`git show -s --format=%ci ${scope.toCommit}`, null, { fail: true });
      const dateStr = result.stdout.trim();
      if (dateStr) {
        return dateStr.split(" ")[0];
      }
    } catch {
      // Fall through
    }
  }
  return new Date().toISOString().split("T")[0];
}

// ---------------------------------------------------------------------------
// Data collection
// ---------------------------------------------------------------------------

/**
 * How the Pull Requests of a release are found, from its scope:
 * - `dates`: merged into the target branch between two dates
 * - `branches`: merged into the source branch since its last merge into the target branch (what is
 *   waiting). Not in post mode once a merge commit is chosen: right after that merge, "since the last
 *   merge" is empty
 * - `goLive`: introduced by the chosen merge commit, or by the merges between the previous tag and the
 *   release tag. A release tag created by a deployment sits on the merge of the go live: the merged
 *   Pull Requests of the target branch would only give that merge between two major branches, which
 *   the notes leave out, and none of the User Stories it carries
 * - `recent`: the recently merged Pull Requests of the target branch
 */
export function pullRequestsLookup(scope: ReleaseNotesScope): "dates" | "branches" | "goLive" | "recent" {
  const mergeCommitChosen = Boolean(scope.toCommit && scope.toCommit !== "HEAD");
  if (scope.fromDate || scope.toDate) {
    return "dates";
  }
  if (scope.sourceBranch && scope.targetBranch && !(scope.mode === "post" && mergeCommitChosen)) {
    return "branches";
  }
  return mergeCommitChosen ? "goLive" : "recent";
}

export async function collectPullRequests(
  scope: ReleaseNotesScope,
  commandRef: any,
  // leftOutVehicles receives the merges between major branches and the promotions left out of the
  // notes: the results of the project and branch external tests are kept on them
  options: { includePromotions?: boolean; leftOutVehicles?: CommonPullRequestInfo[] } = {},
): Promise<CommonPullRequestInfo[]> {
  const gitProvider = await GitProvider.getInstance();
  if (!gitProvider) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesNoGitProvider")));
    return [];
  }
  const majorOrgs = await listMajorOrgs();
  const majorBranchNames = new Set(majorOrgs.map((o: any) => o.branchName));

  let pullRequests: CommonPullRequestInfo[] = [];
  // PRs that are the release "go live" merge itself (e.g. preprod -> main). They
  // are inter-major-branch but must survive the filter below, as they carry the release.
  const releaseCommitPrIds = new Set<string>();

  const lookup = pullRequestsLookup(scope);
  // Date-based filtering
  if (lookup === "dates") {
    pullRequests = (await gitProvider.listPullRequests(
      {
        targetBranch: scope.targetBranch,
        minDate: scope.fromDate ? new Date(scope.fromDate) : undefined,
        status: "merged",
      },
    )) || [];
    // Filter by toDate if provided
    if (scope.toDate) {
      const toDate = new Date(scope.toDate);
      pullRequests = pullRequests.filter((pr) => {
        const mergedDate = pr.mergedDate ? new Date(pr.mergedDate) : null;
        return mergedDate && mergedDate <= toDate;
      });
    }
  } else if (lookup === "branches") {
    // Branch-based: find PRs between branches
    const childBranches = recursiveGetChildBranches(scope.targetBranch, majorOrgs);
    try {
      pullRequests = await gitProvider.listPullRequestsInBranchSinceLastMerge(
        scope.sourceBranch as string,
        scope.targetBranch,
        [...childBranches],
      );
      pullRequests.reverse(); // Oldest first
    } catch (e: any) {
      uxLog("warning", commandRef, c.yellow(t("releaseNotesCouldNotListPrs", { message: e.message })));
      // Fallback: try listPullRequests with target branch
      pullRequests = (await gitProvider.listPullRequests(
        { targetBranch: scope.targetBranch, status: "merged" },
      )) || [];
    }
  } else if (lookup === "goLive") {
    // Commit-based (e.g. post mode with --merge-commit): scope PRs to the go-live
    // introduced by the merge commit. This excludes hotfixes merged directly to the
    // target branch at other times, which a plain "recent merged PRs" list catches.
    const childBranches = recursiveGetChildBranches(scope.targetBranch, majorOrgs);
    // A release tag covers every merge of the target branch since the previous tag, usually one
    const goLiveCommits = scope.releaseTag ? await listFirstParentCommits(scope.fromCommit, scope.toCommit) : [scope.toCommit];
    const found = new Map<string, CommonPullRequestInfo>();
    for (const goLiveCommit of goLiveCommits) {
      try {
        const goLivePullRequests = await gitProvider.listPullRequestsInGoLive(
          scope.targetBranch,
          [...childBranches],
          goLiveCommit,
        );
        for (const pr of goLivePullRequests || []) {
          if (!found.has(pr.idStr)) {
            found.set(pr.idStr, pr);
          }
          // The go-live merge PR itself (e.g. preprod -> main) carries the release and
          // must survive the inter-major-branch filter below.
          const sha = pr.mergeCommitSha;
          if (sha && (sha === goLiveCommit || sha.startsWith(goLiveCommit) || goLiveCommit.startsWith(sha))) {
            releaseCommitPrIds.add(pr.idStr);
          }
        }
      } catch (e: any) {
        uxLog("warning", commandRef, c.yellow(t("releaseNotesCouldNotListPrs", { message: e.message })));
      }
    }
    pullRequests = [...found.values()];
    if (pullRequests.length === 0) {
      // Fallback (e.g. provider without go-live support): list merged PRs for the target branch
      pullRequests = (await gitProvider.listPullRequests(
        { targetBranch: scope.targetBranch, status: "merged" },
      )) || [];
    }
  } else {
    // Tag-based or generic: list merged PRs for the target branch
    pullRequests = (await gitProvider.listPullRequests(
      { targetBranch: scope.targetBranch, status: "merged" },
    )) || [];
  }

  // A merge between two major branches moves the User Stories from one branch to the next, it is
  // not work of its own: it is left out whether or not the project uses promotion branches, and
  // --include-promotions brings it back next to the stories. The go-live merge of the release is
  // always kept, since it is what the notes are about. Branches that carry their own change
  // (feature, fix, retrofit and the rest) are never touched by this rule.
  pullRequests = pullRequests.filter((pr) => {
    if (releaseCommitPrIds.has(pr.idStr) || options.includePromotions === true) {
      return true;
    }
    const isVehicle = majorBranchNames.has(pr.sourceBranch) && majorBranchNames.has(pr.targetBranch);
    if (isVehicle) {
      options.leftOutVehicles?.push(pr);
    }
    return !isVehicle;
  });

  // Promotion branches: a promotion Pull Request of the release carries stories whose
  // cherry-picked commits never match by SHA, list the stories it declares as well
  const promotionConfig = getPromotionBranchConfig(await getConfig("branch"));
  pullRequests = await expandPromotionPullRequests(pullRequests, promotionConfig, (id) => gitProvider.getPullRequestById(id));
  const expanded = pullRequests;
  pullRequests = dropResolvedPromotionPullRequests(pullRequests, promotionConfig, options);
  options.leftOutVehicles?.push(...expanded.filter((pr) => !pullRequests.includes(pr)));

  // The window of a branch runs since its last direct merge into the next one, which a project
  // using promotion branches may never do again: a story a merged promotion already carried to the
  // target branch is still in it, and would be announced as upcoming months after it shipped.
  if (lookup === "branches" && promotionConfig.enabled) {
    const downstreamPromotions = await listDownstreamPromotionPullRequests(
      gitProvider,
      scope.targetBranch,
      majorOrgs,
      promotionConfig,
      oldestPullRequestDate(pullRequests),
    );
    pullRequests = dropAlreadyPromotedPullRequests(pullRequests, downstreamPromotions, promotionConfig, scope.targetBranch, commandRef);
  }

  return pullRequests;
}

/**
 * Leaves out the User Stories a merged promotion Pull Request already carried to the target branch
 * (or further): their change is there, the upcoming promotion of the branch does not bring it. The
 * stories are named in the log, never dropped in silence. The promotions themselves are never
 * touched: a promotion still open carries nothing yet, and buildPromotionIndex ignores it.
 */
export function dropAlreadyPromotedPullRequests(
  pullRequests: CommonPullRequestInfo[],
  downstreamPromotions: CommonPullRequestInfo[],
  config: PromotionBranchConfig,
  targetBranch: string,
  commandRef: any = null,
): CommonPullRequestInfo[] {
  if (!config.enabled || downstreamPromotions.length === 0) {
    return pullRequests;
  }
  const index = buildPromotionIndex(downstreamPromotions, config);
  const leftOut: string[] = [];
  const kept = pullRequests.filter((pr) => {
    const promotions = findPromotionsCarryingIndexed(pr.idNumber, index).filter((promotion) => promotion.idNumber !== pr.idNumber);
    if (promotions.length === 0) {
      return true;
    }
    leftOut.push(`${pr.idStr} (${promotions.map((promotion) => promotion.sourceBranch).join(", ")})`);
    return false;
  });
  if (leftOut.length > 0) {
    uxLog("log", commandRef, c.grey(`[PromotionBranch] ${t("releaseNotesAlreadyPromotedLeftOut", {
      count: leftOut.length,
      branch: targetBranch,
      details: leftOut.join("; "),
    })}`));
  }
  return kept;
}

/**
 * A promotion Pull Request moves other Pull Requests, like a merge between two major branches
 * does: what the release delivers are the User Stories it carries, which the expansion above just
 * added. Listing it as well would put the same work in the notes twice, attach the stories'
 * tickets to it, and inflate the Pull Request and contributor counts. It is only kept when none of
 * the Pull Requests it declares could be resolved, so the notes never end up hiding a change.
 *
 * Unlike the merge rule above, this one needs the feature switch: without it a promotion/ branch
 * is an ordinary branch, exactly as the deployment jobs treat it.
 */
export function dropResolvedPromotionPullRequests(
  pullRequests: CommonPullRequestInfo[],
  config: PromotionBranchConfig,
  options: { includePromotions?: boolean } = {},
): CommonPullRequestInfo[] {
  // --include-promotions: the reader wants the vehicles listed next to the stories
  if (!config.enabled || options.includePromotions === true) {
    return pullRequests;
  }
  const present = new Set(pullRequests.map((pr) => pr.idNumber));
  return pullRequests.filter((pr) => {
    if (!isPromotionPullRequest(pr, config)) {
      return true;
    }
    const declared = (parsePromotionPullRequestIds(pr.description) || []).filter((id) => id !== pr.idNumber);
    const resolved = declared.filter((id) => present.has(id));
    // Keep the vehicle unless every story it carries is listed on its own. As soon as one could
    // not be resolved, the promotion is the only thing naming that change: keeping it is what makes
    // the documented promise true.
    return !(declared.length > 0 && resolved.length === declared.length);
  });
}

function recursiveGetChildBranches(
  branchName: string,
  majorOrgs: any[],
  collected: Set<string> = new Set(),
): Set<string> {
  const directChildren = majorOrgs
    .filter((o: any) => (o.mergeTargets || []).includes(branchName))
    .map((o: any) => o.branchName);
  for (const child of directChildren) {
    if (!collected.has(child)) {
      collected.add(child);
      recursiveGetChildBranches(child, majorOrgs, collected);
    }
  }
  return collected;
}

// The commits of the target branch itself between two tags (its merges, squashes and direct commits),
// newest first, at most 20: each one is the go live of what it brought. Only the tagged commit when
// there is no previous tag or git cannot list the range
async function listFirstParentCommits(fromCommit: string, toCommit: string): Promise<string[]> {
  if (!fromCommit || fromCommit === toCommit) {
    return [toCommit];
  }
  try {
    const raw = await git().raw(["rev-list", "--first-parent", "--max-count=20", `${fromCommit}..${toCommit}`]);
    const commits = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    return commits.length > 0 ? commits : [toCommit];
  } catch {
    return [toCommit];
  }
}

export interface TicketCollectionResult {
  tickets: Ticket[];
  ticketToPrs: Map<string, string[]>;
  prToTickets: Map<string, string[]>;
}

export async function collectTickets(
  pullRequests: CommonPullRequestInfo[],
  commandRef: any,
): Promise<TicketCollectionResult> {
  const ticketToPrs = new Map<string, string[]>();
  const prToTickets = new Map<string, string[]>();

  if (pullRequests.length === 0) {
    return { tickets: [], ticketToPrs, prToTickets };
  }
  let allTickets: Ticket[] = [];
  for (const pr of pullRequests) {
    const text = [pr.title, pr.description || "", pr.sourceBranch || ""].filter(Boolean).join("\n");
    try {
      const prTickets = await TicketProvider.getProvidersTicketsFromString(text, { commits: [] });
      const ticketIds: string[] = [];
      for (const tk of prTickets) {
        ticketIds.push(tk.id);
        const prList = ticketToPrs.get(tk.id) || [];
        if (!prList.includes(pr.idStr)) {
          prList.push(pr.idStr);
        }
        ticketToPrs.set(tk.id, prList);
      }
      if (ticketIds.length > 0) {
        prToTickets.set(pr.idStr, ticketIds);
      }
      allTickets.push(...prTickets);
    } catch {
      // Ignore ticket extraction errors for individual PRs
    }
  }
  // Deduplicate by ticket ID
  allTickets = arrayUniqueByKey(allTickets, "id");
  // Enrich with server data
  try {
    await TicketProvider.collectTicketsInfo(allTickets);
  } catch (e: any) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesTicketEnrichFailed", { message: e.message })));
  }
  return { tickets: allTickets, ticketToPrs, prToTickets };
}

export async function collectMetadataChanges(
  scope: ReleaseNotesScope,
  commandRef: any,
  outputDir?: string,
): Promise<MetadataChangeMap> {
  const emptyResult: MetadataChangeMap = { added: {}, deleted: {}, addedCount: 0, deletedCount: 0 };
  if (!scope.fromCommit || !scope.toCommit) {
    return emptyResult;
  }
  const tmpDir = path.join(os.tmpdir(), `sfdx-hardis-release-delta-${Date.now()}`);
  try {
    await fs.ensureDir(tmpDir);
    // Skip websocket notifications from callSfdxGitDelta when we copy files to outputDir
    // (the temp paths would be invalid once cleaned up)
    await callSfdxGitDelta(scope.fromCommit, scope.toCommit, tmpDir, { skipWebSocketNotification: !!outputDir });

    const added: Record<string, string[]> = {};
    const deleted: Record<string, string[]> = {};
    let addedCount = 0;
    let deletedCount = 0;

    // Parse additions/modifications
    const packageXmlFile = path.join(tmpDir, "package", "package.xml");
    if (await fs.pathExists(packageXmlFile)) {
      const parsed = await parsePackageXmlFile(packageXmlFile);
      for (const [mdType, members] of Object.entries(parsed)) {
        if (Array.isArray(members) && members.length > 0) {
          added[mdType] = members;
          addedCount += members.length;
        }
      }
      // Copy package.xml to output directory and notify via websocket
      if (outputDir) {
        const destPath = path.join(outputDir, "package.xml");
        await fs.copy(packageXmlFile, destPath, { overwrite: true });
        if (addedCount > 0) {
          WebSocketClient.sendReportFileMessage(destPath, t("gitDeltaPackageXmlCount", { count: addedCount }), "report");
        }
      }
    }

    // Parse deletions
    const destructiveXmlFile = path.join(tmpDir, "destructiveChanges", "destructiveChanges.xml");
    if (await fs.pathExists(destructiveXmlFile)) {
      const parsed = await parsePackageXmlFile(destructiveXmlFile);
      for (const [mdType, members] of Object.entries(parsed)) {
        if (Array.isArray(members) && members.length > 0) {
          deleted[mdType] = members;
          deletedCount += members.length;
        }
      }
      // Copy destructiveChanges.xml to output directory and notify via websocket
      if (outputDir) {
        const destPath = path.join(outputDir, "destructiveChanges.xml");
        await fs.copy(destructiveXmlFile, destPath, { overwrite: true });
        if (deletedCount > 0) {
          WebSocketClient.sendReportFileMessage(destPath, t("gitDeltaDestructiveChangesXmlCount", { count: deletedCount }), "report");
        }
      }
    }

    return { added, deleted, addedCount, deletedCount };
  } catch (e: any) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesMetadataDeltaFailed", { message: e.message })));
    return emptyResult;
  } finally {
    // Cleanup temp directory
    try {
      await fs.remove(tmpDir);
    } catch {
      // Ignore cleanup errors
    }
  }
}

interface GitLogCommit {
  sha: string;
  author: string;
  date: string;
  title: string;
  files: string[];
}

const GIT_LOG_COMMIT_MARKER = "@@@COMMIT@@@";

function parseGitLogWithFiles(logOutput: string): GitLogCommit[] {
  const commits: GitLogCommit[] = [];
  for (const block of logOutput.split(GIT_LOG_COMMIT_MARKER)) {
    const lines = block.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
    if (lines.length === 0) {
      continue;
    }
    const header = lines[0];
    const pipe1 = header.indexOf("|");
    const pipe2 = header.indexOf("|", pipe1 + 1);
    const pipe3 = header.indexOf("|", pipe2 + 1);
    if (pipe1 < 0 || pipe2 < 0 || pipe3 < 0) {
      continue;
    }
    commits.push({
      sha: header.substring(0, pipe1),
      author: header.substring(pipe1 + 1, pipe2),
      date: header.substring(pipe2 + 1, pipe3),
      title: header.substring(pipe3 + 1),
      files: lines.slice(1),
    });
  }
  return commits;
}

// Map each commit SHA of the release range to the Pull Requests that contain it, using the
// commits reachable from each PR merge commit but not from its first parent. This covers both
// real merge commits (the whole feature branch) and squash merges (the single squash commit).
async function mapCommitsToPullRequests(
  pullRequests: CommonPullRequestInfo[],
): Promise<Map<string, CommonPullRequestInfo[]>> {
  const commitShaToPrs = new Map<string, CommonPullRequestInfo[]>();
  const prsWithMergeSha = pullRequests.filter((pr) => pr.mergeCommitSha);
  const showProgress = prsWithMergeSha.length > 1;
  if (showProgress) {
    WebSocketClient.sendProgressStartMessage(t("releaseNotesMappingCommitsToPrs", { count: prsWithMergeSha.length }), prsWithMergeSha.length);
  }
  let counter = 0;
  for (const pr of prsWithMergeSha) {
    const mergeSha = pr.mergeCommitSha as string;
    let prCommitShas: string[] = [];
    try {
      const revListOutput = await git({ output: false, displayCommand: false }).raw(["rev-list", `${mergeSha}^..${mergeSha}`]);
      prCommitShas = revListOutput.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
    } catch {
      // Merge commit without a parent (or unknown locally): fall back to the merge commit alone
      prCommitShas = [mergeSha];
    }
    for (const sha of prCommitShas) {
      const prList = commitShaToPrs.get(sha) || [];
      prList.push(pr);
      commitShaToPrs.set(sha, prList);
    }
    counter++;
    if (showProgress) {
      WebSocketClient.sendProgressStepMessage(counter, prsWithMergeSha.length);
    }
  }
  if (showProgress) {
    WebSocketClient.sendProgressEndMessage(prsWithMergeSha.length);
  }
  return commitShaToPrs;
}

// Resolve git file paths into metadata members ("type::fullName" keys) using the SDR registry
// over a virtual file tree, so deleted files resolve too. Non-metadata files are skipped.
function resolveFilesToMetadataMembers(files: string[]): Map<string, string[]> {
  const fileToMembers = new Map<string, string[]>();
  const normalizedFiles = files.map((file) => path.normalize(file));
  const tree = VirtualTreeContainer.fromFilePaths(normalizedFiles);
  const resolver = new MetadataResolver(new RegistryAccess(), tree, false);
  for (let i = 0; i < files.length; i++) {
    try {
      const components = resolver.getComponentsFromPath(normalizedFiles[i]);
      const memberKeys = components.map((cmp) => `${cmp.type.name}::${cmp.fullName}`);
      if (memberKeys.length > 0) {
        fileToMembers.set(files[i], memberKeys);
      }
    } catch {
      // Not a Salesforce metadata file
    }
  }
  return fileToMembers;
}

export async function collectMetadataAttribution(
  scope: ReleaseNotesScope,
  metadataChanges: MetadataChangeMap,
  pullRequests: CommonPullRequestInfo[],
  commandRef: any,
): Promise<Map<string, MetadataAttribution>> {
  const attribution = new Map<string, MetadataAttribution>();
  if (!scope.fromCommit || !scope.toCommit || scope.fromCommit === scope.toCommit) {
    return attribution;
  }
  if (metadataChanges.addedCount === 0 && metadataChanges.deletedCount === 0) {
    return attribution;
  }
  try {
    uxLog("action", commandRef, c.cyan(t("releaseNotesCollectingMetadataAttribution")));
    // List the commits of the release range with the files each one touched
    const logOutput = await git({ output: false, displayCommand: false }).raw([
      "log",
      "--name-only",
      `--format=${GIT_LOG_COMMIT_MARKER}%H|%an|%aI|%s`,
      `${scope.fromCommit}..${scope.toCommit}`,
    ]);
    const commits = parseGitLogWithFiles(logOutput);
    if (commits.length === 0) {
      return attribution;
    }
    const commitShaToPrs = await mapCommitsToPullRequests(pullRequests);
    const allFiles = [...new Set(commits.flatMap((commit) => commit.files))];
    const fileToMembers = resolveFilesToMetadataMembers(allFiles);

    // Only keep members that are part of the computed metadata change map
    const memberKeys = new Set<string>();
    for (const changeMap of [metadataChanges.added, metadataChanges.deleted]) {
      for (const [mdType, members] of Object.entries(changeMap)) {
        for (const member of members) {
          memberKeys.add(`${mdType}::${member}`);
        }
      }
    }

    for (const commit of commits) {
      for (const file of commit.files) {
        for (const memberKey of fileToMembers.get(file) || []) {
          if (!memberKeys.has(memberKey)) {
            continue;
          }
          let entry = attribution.get(memberKey);
          if (!entry) {
            entry = { pullRequests: [], commits: [] };
            attribution.set(memberKey, entry);
          }
          if (!entry.commits.some((commitInfo) => commitInfo.sha === commit.sha)) {
            entry.commits.push({ sha: commit.sha, title: commit.title, author: commit.author, date: commit.date });
          }
          for (const pr of commitShaToPrs.get(commit.sha) || []) {
            if (!entry.pullRequests.some((prRef) => prRef.idStr === pr.idStr)) {
              entry.pullRequests.push({
                idNumber: pr.idNumber,
                idStr: pr.idStr,
                title: pr.title || "",
                authorName: pr.authorName || "",
              });
            }
          }
        }
      }
    }
    for (const entry of attribution.values()) {
      entry.pullRequests.sort((a, b) => a.idNumber - b.idNumber);
      entry.commits.sort((a, b) => a.date.localeCompare(b.date));
    }
  } catch (e: any) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesMetadataAttributionFailed", { message: e.message })));
  }
  return attribution;
}

export async function collectDeploymentActions(
  pullRequests: CommonPullRequestInfo[],
  commandRef: any,
  targetBranch?: string,
): Promise<DeploymentActionStateEntry[]> {
  const prNumbers = pullRequests.map((pr) => pr.idNumber).filter((n) => n > 0);
  if (prNumbers.length === 0) {
    return [];
  }

  // Build PR lookup for URL resolution
  const prLookup = new Map<number, CommonPullRequestInfo>();
  for (const pr of pullRequests) {
    if (pr.idNumber > 0) {
      prLookup.set(pr.idNumber, pr);
    }
  }

  // Try loading from PR comments first. Not when the deployment actions kill switch is set:
  // Pull Request comments must then not be read from the git provider, so only the local
  // scripts/actions files fallback below is used.
  const deploymentActionsDisabled = isDeploymentActionsDisabled(await getConfig('branch'));
  if (deploymentActionsDisabled) {
    uxLog("log", commandRef, c.grey(t('deploymentActionsDisabledReleaseNotes')));
  }
  try {
    if (!deploymentActionsDisabled) {
      await loadDeploymentActionsState(prNumbers);
      const state = (globalThis as any)._deploymentActionsMultiPrState;
      if (state?.entriesByPr) {
        const allEntries: DeploymentActionStateEntry[] = [];
        for (const [prNum, entries] of state.entriesByPr.entries()) {
          const pr = prLookup.get(prNum);
          for (const entry of entries) {
            allEntries.push({
              ...entry,
              prNumber: prNum,
              prUrl: pr?.webUrl || "",
            });
          }
        }
        if (allEntries.length > 0) {
          // State exists for these PRs: return the processed actions (skipped excluded, deduped),
          // even if that leaves the list empty - do not fall back to re-listing action definitions.
          return filterAndDedupeDeploymentActions(allEntries, targetBranch);
        }
      }
    }
  } catch (e: any) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesActionsLoadFailed", { message: e.message })));
  }

  // Fallback: read from scripts/actions/*.yml files
  const fallbackEntries: DeploymentActionStateEntry[] = [];
  for (const pr of pullRequests) {
    try {
      for (const when of ["pre-deploy", "post-deploy"] as ActionWhen[]) {
        const commands = await readActions("pr", when, undefined, pr.idStr);
        for (let i = 0; i < commands.length; i++) {
          const cmd = commands[i];
          fallbackEntries.push({
            actionId: cmd.id || `${pr.idStr}-${when}-${i}`,
            actionLabel: cmd.label || cmd.id || "Unknown action",
            orgBranch: "",
            when,
            executionOrder: i,
            status: "manual",
            jobId: "",
            jobUrl: "",
            date: "",
            prNumber: pr.idNumber,
            prUrl: pr.webUrl || "",
          });
        }
      }
    } catch {
      // Ignore per-PR read errors
    }
  }
  return filterAndDedupeDeploymentActions(fallbackEntries);
}

// Keep only processed actions (drop skipped) and remove duplicates: the same action can be
// recorded once per org branch, which would render as identical rows since the table does not
// show the org branch. Collapse to one row per action + phase + PR, keeping the most meaningful status.
/**
 * One row per action, with its status. The notes of a branch report the status in the org of that
 * branch: a manual step ticked in integration is still to do in uat, and taking the best status
 * across orgs printed it as done in the notes of uat. An action with no entry for that branch yet,
 * as when previewing a promotion that has not run, has not run there: it reads as pending. An
 * action only ever skipped in that org does not apply to it, and is left out.
 */
export function filterAndDedupeDeploymentActions(entries: DeploymentActionStateEntry[], targetBranch?: string): DeploymentActionStateEntry[] {
  const statusPriority: Record<string, number> = { success: 3, failed: 2, manual: 1 };
  const byKey = new Map<string, DeploymentActionStateEntry>();
  const target = (targetBranch || "").trim();
  const isTarget = (entry: DeploymentActionStateEntry) => !!target && (entry.orgBranch || "").trim() === target;
  const keyOf = (entry: DeploymentActionStateEntry) => `${entry.actionId}::${entry.when}::${entry.prNumber ?? ""}`;
  // A runOnlyOnceByOrg action is skipped on every deployment after the one that ran it, so a skip
  // only removes the action when nothing else was recorded for it in the target org
  const ranInTarget = new Set(entries.filter((entry) => isTarget(entry) && entry.status !== "skipped").map(keyOf));
  const skippedInTarget = new Set(entries.filter((entry) => isTarget(entry) && entry.status === "skipped").map(keyOf));
  for (const entry of entries) {
    const key = keyOf(entry);
    if (entry.status === "skipped" || (skippedInTarget.has(key) && !ranInTarget.has(key))) {
      continue;
    }
    const existing = byKey.get(key);
    const better = !existing
      || (isTarget(entry) && !isTarget(existing))
      || (isTarget(entry) === isTarget(existing) && (statusPriority[entry.status] || 0) > (statusPriority[existing.status] || 0));
    if (better) {
      byKey.set(key, entry);
    }
  }
  const rows = Array.from(byKey.values()).map((entry) =>
    target && !isTarget(entry) ? { ...entry, orgBranch: target, status: "pending" as const, jobId: "", jobUrl: "", date: "" } : entry,
  );
  return sortDeploymentActions(rows);
}

function sortDeploymentActions(entries: DeploymentActionStateEntry[]): DeploymentActionStateEntry[] {
  return [...entries].sort((a, b) => {
    // pre-deploy before post-deploy
    const whenA = a.when === "pre-deploy" ? 0 : 1;
    const whenB = b.when === "pre-deploy" ? 0 : 1;
    if (whenA !== whenB) return whenA - whenB;
    // then by execution order
    return (a.executionOrder ?? 0) - (b.executionOrder ?? 0);
  });
}

/**
 * The latest result of each external test and phase on the target org, read from the External
 * tests comments of the Pull Requests of the release and of the merges and promotions that carried
 * them (the project and branch external tests are recorded on those). The runs a deployment only
 * started are read again from their tools first, when the tools are connected. Null when the
 * project declares no test tool: the notes then have no External tests section.
 */
export async function collectExternalTestResults(
  pullRequests: CommonPullRequestInfo[],
  leftOutVehicles: CommonPullRequestInfo[],
  scope: ReleaseNotesScope,
  commandRef: any,
): Promise<ExternalTestStateEntry[] | null> {
  if (getDeclaredExternalTestProviders(await getConfig("project")).length === 0) {
    return null;
  }
  uxLog("action", commandRef, c.cyan(t("releaseNotesCollectingExternalTests")));
  const sources = [...pullRequests, ...leftOutVehicles];
  if (scope.pullRequestId && !sources.some((pr) => pr.idNumber === scope.pullRequestId)) {
    const gitProvider = await GitProvider.getInstance();
    const openPr = gitProvider ? await gitProvider.getPullRequestById(scope.pullRequestId).catch(() => null) : null;
    if (openPr) {
      sources.push(openPr);
    }
  }
  const withNumber = sources.filter((pr, index) => pr.idNumber > 0 && sources.findIndex((other) => other.idNumber === pr.idNumber) === index);
  try {
    await refreshStartedExternalTestResults(withNumber, { orgBranch: scope.targetBranch });
    await loadExternalTestState(withNumber.map((pr) => pr.idNumber));
  } catch (e) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesExternalTestsLoadFailed", { message: (e as Error).message })));
    return [];
  }
  const entries = withNumber.flatMap((pr) => getExternalTestStateEntries(pr.idNumber));
  return latestExternalTestEntriesInOrg(entries, scope.targetBranch);
}

export function collectContributors(pullRequests: CommonPullRequestInfo[]): ContributorInfo[] {
  const authorMap = new Map<string, number>();
  for (const pr of pullRequests) {
    const author = pr.authorName || "Unknown";
    authorMap.set(author, (authorMap.get(author) || 0) + 1);
  }
  return [...authorMap.entries()]
    .map(([name, prCount]) => ({ name, prCount }))
    .sort((a, b) => b.prCount - a.prCount);
}

// ---------------------------------------------------------------------------
// AI summary
// ---------------------------------------------------------------------------

export async function generateReleaseSummary(
  data: ReleaseNotesData,
  commandRef: any,
): Promise<string | undefined> {
  const aiAvailable = await AiProvider.isAiAvailable();
  if (!aiAvailable) {
    return undefined;
  }
  uxLog("action", commandRef, c.cyan(t("releaseNotesGeneratingAiSummary")));
  try {
    const releaseDataJson = JSON.stringify({
      tickets: data.tickets.map((tk) => ({
        id: tk.id,
        subject: tk.subject || "",
        status: tk.statusLabel || tk.status || "",
        assignee: tk.assigneeLabel || tk.assignee || "",
      })),
      pullRequests: data.pullRequests.map((pr) => ({
        id: pr.idStr,
        title: pr.title,
        author: pr.authorName,
        sourceBranch: pr.sourceBranch,
      })),
      metadataStats: {
        addedCount: data.metadataChanges.addedCount,
        deletedCount: data.metadataChanges.deletedCount,
        addedTypes: Object.keys(data.metadataChanges.added),
        deletedTypes: Object.keys(data.metadataChanges.deleted),
      },
    });
    const version = data.scope.releaseTag || data.scope.targetBranch;
    const prompt = await AiProvider.buildPrompt("PROMPT_RELEASE_SUMMARY" as PromptTemplate, {
      RELEASE_DATA_JSON: releaseDataJson,
      RELEASE_VERSION: version,
    });
    const response = await AiProvider.promptAi(prompt, "PROMPT_RELEASE_SUMMARY" as PromptTemplate);
    if (response?.success && response.promptResponse) {
      return response.promptResponse;
    }
  } catch (e: any) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesAiSummaryFailed") + ": " + e.message));
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Markdown report
// ---------------------------------------------------------------------------

export async function buildReleaseNotesMarkdown(data: ReleaseNotesData, releaseDate: string): Promise<string> {
  const lines: string[] = [];
  const version = data.scope.releaseTag || data.scope.targetBranch;

  // URL lookup maps for cross-reference hyperlinks
  const prUrlMap = new Map<string, string>(data.pullRequests.map((pr) => [pr.idStr, pr.webUrl || ""]));
  const ticketUrlMap = new Map<string, string>(data.tickets.map((tk) => [tk.id, tk.url || ""]));
  const dateStr = releaseDate;
  // A merge into an intermediate major branch is a promotion, not a release
  const promotion = await isPromotionTarget(data.scope.targetBranch);
  const modeLabel =
    data.scope.mode === "prepare"
      ? promotion
        ? t("releaseNotesPromotionPrepareTitle")
        : t("releaseNotesPrepareTitle")
      : promotion
        ? t("releaseNotesPromotionTitle")
        : t("releaseNotesPostTitle");

  // Header
  lines.push(`# ${modeLabel} - ${version}`);
  lines.push("");
  lines.push(`**${t("releaseNotesHeaderBranch", { branch: data.scope.targetBranch })}** | **${t("releaseNotesHeaderDate", { date: dateStr })}**`);
  if (data.scope.previousTag && data.scope.releaseTag) {
    lines.push(`**${data.scope.previousTag}** -> **${data.scope.releaseTag}**`);
  }
  lines.push("");
  lines.push("---");
  lines.push("");

  // AI Summary
  if (data.aiSummary) {
    lines.push(`## ${t("releaseNotesSummarySection")}`);
    lines.push("");
    lines.push(data.aiSummary);
    lines.push("");
  }

  // Statistics
  lines.push(`## ${t("releaseNotesStatisticsSection")}`);
  lines.push("");
  lines.push(`| ${t("releaseNotesMetric")} | ${t("releaseNotesValue")} |`);
  lines.push("|--------|-------|");
  lines.push(`| ${t("releaseNotesPullRequestsSection")} | ${data.pullRequests.length} |`);
  lines.push(`| ${t("releaseNotesTicketsSection")} | ${data.tickets.length} |`);
  lines.push(`| ${t("releaseNotesContributorsSection")} | ${data.contributors.length} |`);
  lines.push(`| ${t("releaseNotesAddedMetadata")} | ${data.metadataChanges.addedCount} |`);
  lines.push(`| ${t("releaseNotesDeletedMetadata")} | ${data.metadataChanges.deletedCount} |`);
  lines.push("");

  // Tickets
  if (data.tickets.length > 0) {
    lines.push(`## ${t("releaseNotesTicketsSection")}`);
    lines.push("");
    lines.push(`| ID | ${t("releaseNotesTitle")} | ${t("releaseNotesStatus")} | ${t("releaseNotesAssignee")} | PRs |`);
    lines.push("|----|-------|--------|----------|-----|");
    const sortedTickets = [...data.tickets].sort((a, b) => a.id.localeCompare(b.id));
    for (const tk of sortedTickets) {
      const idCell = tk.url ? `[${tk.id}](${tk.url})` : tk.id;
      const subject = (tk.subject || "").replace(/\|/g, "\\|");
      const status = tk.statusLabel || tk.status || "";
      const assignee = tk.assigneeLabel || tk.assignee || "";
      const relatedPrs = (data.ticketToPrs.get(tk.id) || []).map((id) => {
        const url = prUrlMap.get(id);
        return url ? `[#${id}](${url})` : `#${id}`;
      }).join(", ");
      lines.push(`| ${idCell} | ${subject} | ${status} | ${assignee} | ${relatedPrs} |`);
    }
    lines.push("");
  } else {
    lines.push(`## ${t("releaseNotesTicketsSection")}`);
    lines.push("");
    lines.push(`*${t("releaseNotesNoTicketsFound")}*`);
    lines.push("");
  }

  // Pull Requests
  if (data.pullRequests.length > 0) {
    lines.push(`## ${t("releaseNotesPullRequestsSection")}`);
    lines.push("");
    lines.push(`| # | ${t("releaseNotesTitle")} | ${t("releaseNotesAuthor")} | ${t("releaseNotesMergedDate")} | ${t("releaseNotesTicketsSection")} |`);
    lines.push("|---|-------|--------|-------------|---------|");
    const sortedPrs = [...data.pullRequests].sort((a, b) => a.idNumber - b.idNumber);
    for (const pr of sortedPrs) {
      const idCell = pr.webUrl ? `[#${pr.idStr}](${pr.webUrl})` : `#${pr.idStr}`;
      const title = (pr.title || "").replace(/\|/g, "\\|");
      const author = pr.authorName || "";
      const mergedDate = pr.mergedDate ? pr.mergedDate.split("T")[0] : "";
      const relatedTickets = (data.prToTickets.get(pr.idStr) || []).map((id) => {
        const url = ticketUrlMap.get(id);
        return url ? `[${id}](${url})` : id;
      }).join(", ");
      lines.push(`| ${idCell} | ${title} | ${author} | ${mergedDate} | ${relatedTickets} |`);
    }
    lines.push("");
  } else {
    lines.push(`## ${t("releaseNotesPullRequestsSection")}`);
    lines.push("");
    lines.push(`*${t("releaseNotesNoPrsFound")}*`);
    lines.push("");
  }

  // Contributors
  if (data.contributors.length > 0) {
    lines.push(`## ${t("releaseNotesContributorsSection")}`);
    lines.push("");
    lines.push(`| ${t("releaseNotesContributor")} | ${t("releaseNotesPrCount")} |`);
    lines.push("|-------------|-----|");
    for (const contrib of data.contributors) {
      lines.push(`| ${contrib.name} | ${contrib.prCount} |`);
    }
    lines.push("");
  }

  // Metadata Changes
  const hasMetadataChanges = data.metadataChanges.addedCount > 0 || data.metadataChanges.deletedCount > 0;
  if (hasMetadataChanges) {
    lines.push(`<details><summary>${t("releaseNotesMetadataChangesSection")}</summary>`);
    lines.push("");

    if (data.metadataChanges.addedCount > 0) {
      lines.push(`### ${t("releaseNotesAddedMetadata")} (${data.metadataChanges.addedCount} items)`);
      lines.push("");
      const sortedAddedTypes = Object.entries(data.metadataChanges.added).sort(([a], [b]) => prettifyMetadataType(a).localeCompare(prettifyMetadataType(b)));
      for (const [mdType, members] of sortedAddedTypes) {
        lines.push(`**${prettifyMetadataType(mdType)} (${members.length})**`);
        lines.push("");
        for (const member of members) {
          lines.push(`- ${member}`);
        }
        lines.push("");
      }
    }

    if (data.metadataChanges.deletedCount > 0) {
      lines.push(`### ${t("releaseNotesDeletedMetadata")} (${data.metadataChanges.deletedCount} items)`);
      lines.push("");
      const sortedDeletedTypes = Object.entries(data.metadataChanges.deleted).sort(([a], [b]) => prettifyMetadataType(a).localeCompare(prettifyMetadataType(b)));
      for (const [mdType, members] of sortedDeletedTypes) {
        lines.push(`**${prettifyMetadataType(mdType)} (${members.length})**`);
        lines.push("");
        for (const member of members) {
          lines.push(`- ${member}`);
        }
        lines.push("");
      }
    }

    lines.push("</details>");
    lines.push("");
  } else {
    lines.push(`<details><summary>${t("releaseNotesMetadataChangesSection")}</summary>`);
    lines.push("");
    lines.push(`*${t("releaseNotesNoMetadataChanges")}*`);
    lines.push("");
    lines.push("</details>");
    lines.push("");
  }

  // Deployment Actions
  if (data.deploymentActions.length > 0) {
    lines.push(`<details><summary>${t("releaseNotesDeploymentActionsSection")}</summary>`);
    lines.push("");
    lines.push(`| ${t("releaseNotesAction")} | ${t("releaseNotesWhen")} | ${t("releaseNotesStatus")} | PR |`);
    lines.push("|--------|------|--------|-----|");
    for (const action of data.deploymentActions) {
      const statusIcon = getStatusIcon(action.status);
      const prCell = action.prUrl ? `[#${action.prNumber}](${action.prUrl})` : ((action.prNumber ?? 0) > 0 ? `#${action.prNumber}` : "");
      lines.push(`| ${action.actionLabel} | ${action.when} | ${statusIcon} ${action.status} | ${prCell} |`);
    }
    lines.push("");
    lines.push("</details>");
    lines.push("");
  } else {
    lines.push(`<details><summary>${t("releaseNotesDeploymentActionsSection")}</summary>`);
    lines.push("");
    lines.push(`*${t("releaseNotesNoActionsFound")}*`);
    lines.push("");
    lines.push("</details>");
    lines.push("");
  }

  // External tests: omitted when the project declares no test tool
  if (data.externalTests) {
    lines.push(...buildExternalTestsMarkdown(data.externalTests));
  }

  // Cloudity banner
  lines.push("---");
  lines.push("");
  const bannerUrl = CONSTANTS.BANNER_IMAGE_URL;
  lines.push(`[![Cloudity - Salesforce DevOps toolbox by Cloudity](${bannerUrl})](${CONSTANTS.WEBSITE_URL})`);
  lines.push("");
  const generatedDate = new Date().toISOString().split("T")[0];
  let jobUrl: string | null = null;
  try {
    jobUrl = await GitProvider.getJobUrl();
  } catch {
    // ignore
  }
  const jobPart = jobUrl ? ` - [CI job](${jobUrl})` : "";
  lines.push(`_Generated by [sfdx-hardis](${CONSTANTS.DOC_URL_ROOT}) on ${generatedDate}${jobPart}_`);
  lines.push("");

  return lines.join("\n");
}

/**
 * The External tests section: one row per external test and phase on the target org, then, folded
 * under each one, the tests its latest run ran with their results.
 */
function buildExternalTestsMarkdown(entries: ExternalTestStateEntry[]): string[] {
  const lines = [`## ${t("releaseNotesExternalTestsSection")}`, ""];
  if (entries.length === 0) {
    return [...lines, `*${t("releaseNotesNoExternalTestResults")}*`, ""];
  }
  lines.push(`| ${t("releaseNotesExternalTest")} | ${t("releaseNotesWhen")} | ${t("releaseNotesTool")} | ${t("releaseNotesStatus")} | ${t("releaseNotesTests")} | ${t("releaseNotesRun")} |`);
  lines.push("|---|---|---|---|---|---|");
  for (const entry of entries) {
    const link = entry.runs.find((run) => run.url)?.url || entry.jobUrl;
    const counts = t("releaseNotesTestsCounts", { passed: entry.passed, failed: entry.failed + entry.missing });
    const date = formatReleaseNotesDate(entry.date);
    lines.push(`| ${escapePrCommentCell(entry.label)} | ${entry.when} | ${escapePrCommentCell(entry.providerLabel)} | ${externalTestStateIcon(entry.status)} ${entry.status} | ${counts} | ${link ? `[${date}](${link})` : date} |`);
  }
  lines.push("");
  for (const entry of entries.filter((candidate) => candidate.tests.length > 0)) {
    lines.push(`<details><summary>${escapePrCommentInline(entry.label)} (${entry.when}): ${t("releaseNotesExternalTestsRunTests")}</summary>`);
    lines.push("");
    lines.push(`| | ${t("releaseNotesTest")} | ${t("releaseNotesSuiteOrTicket")} | ${t("releaseNotesDuration")} | ${t("releaseNotesFinishedAt")} |`);
    lines.push("|---|---|---|---|---|");
    for (const test of entry.tests) {
      const name = test.url ? `[${escapePrCommentCell(test.name)}](${test.url})` : escapePrCommentCell(test.name);
      lines.push(`| ${externalTestCaseIcon(test.status)} | ${name} | ${escapePrCommentCell(test.suite || test.ticket || "")} | ${formatExternalTestDuration(test.durationSeconds)} | ${formatReleaseNotesDate(test.finishedAt, true)} |`);
    }
    if (entry.testsLeftOut) {
      lines.push("", `*${t("releaseNotesExternalTestsLeftOut", { count: entry.testsLeftOut })}*`);
    }
    lines.push("", "</details>", "");
  }
  return lines;
}

// "2026-12-01", or "2026-12-01 17:41 UTC" with the time; a date a tool wrote its own way is read first
function formatReleaseNotesDate(value: string | undefined, withTime = false): string {
  const time = Date.parse(value || "");
  if (Number.isNaN(time)) {
    return value || "";
  }
  const iso = new Date(time).toISOString();
  return withTime ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : iso.slice(0, 10);
}

function getStatusIcon(status: string): string {
  switch (status) {
    case "success": return "\u2705";
    case "failed": return "\u274c";
    case "manual": return "\ud83d\udc4b";
    case "skipped": return "\u26aa";
    case "pending": return "\u23f3";
    case "not-run": return "\u23f8\ufe0f";
    case "moved": return "\u21aa\ufe0f";
    default: return "\u2753";
  }
}

export function prettifyMetadataType(typeName: string): string {
  // Well-known Salesforce metadata type display names
  const knownTypes: Record<string, string> = {
    "ApexClass": "Apex Class",
    "ApexComponent": "Apex Component",
    "ApexPage": "Visualforce Page",
    "ApexTestSuite": "Apex Test Suite",
    "ApexTrigger": "Apex Trigger",
    "ApprovalProcess": "Approval Process",
    "AssignmentRules": "Assignment Rules",
    "AuraDefinitionBundle": "Aura Component",
    "CustomApplication": "Application",
    "CustomField": "Custom Field",
    "CustomLabel": "Custom Label",
    "CustomMetadata": "Custom Metadata",
    "CustomObject": "Custom Object",
    "CustomPermission": "Custom Permission",
    "CustomTab": "Custom Tab",
    "EmailTemplate": "Email Template",
    "EscalationRules": "Escalation Rules",
    "FlexiPage": "Lightning Page",
    "Flow": "Flow",
    "GlobalValueSet": "Global Value Set",
    "Layout": "Page Layout",
    "LightningComponentBundle": "Lightning Web Component",
    "PermissionSet": "Permission Set",
    "PermissionSetGroup": "Permission Set Group",
    "Profile": "Profile",
    "RecordType": "Record Type",
    "ReportFolder": "Report Folder",
    "StaticResource": "Static Resource",
    "ValidationRule": "Validation Rule",
    "WorkflowRule": "Workflow Rule",
  };
  if (knownTypes[typeName]) {
    return knownTypes[typeName];
  }
  return typeName.replace(/([A-Z])/g, " $1").trim();
}

// ---------------------------------------------------------------------------
// XLSX generation
// ---------------------------------------------------------------------------

export async function buildReleaseNotesXlsx(
  data: ReleaseNotesData,
  outputBasePath: string,
  commandRef: any,
): Promise<string | undefined> {
  const tmpDir = path.join(os.tmpdir(), `sfdx-hardis-release-xlsx-${Date.now()}`);
  await fs.ensureDir(tmpDir);
  const csvFiles: string[] = [];

  try {
    // Tab 1: Tickets
    if (data.tickets.length > 0) {
      const ticketRows = data.tickets.map((tk) => ({
        ID: tk.id,
        Title: tk.subject || "",
        Status: tk.statusLabel || tk.status || "",
        Assignee: tk.assigneeLabel || tk.assignee || "",
        Reporter: tk.reporterLabel || tk.reporter || "",
        URL: tk.url || "",
        "Related PRs": (data.ticketToPrs.get(tk.id) || []).map((id) => `#${id}`).join(", "),
      }));
      const ticketsCsv = path.join(tmpDir, "Tickets.csv");
      await fs.writeFile(ticketsCsv, Papa.unparse(ticketRows), "utf8");
      csvFiles.push(ticketsCsv);
    }

    // Tab 2: Pull Requests
    if (data.pullRequests.length > 0) {
      const prRows = data.pullRequests.map((pr) => ({
        Number: pr.idStr,
        Title: pr.title || "",
        Author: pr.authorName || "",
        "Source Branch": pr.sourceBranch || "",
        "Target Branch": pr.targetBranch || "",
        "Merged Date": pr.mergedDate ? pr.mergedDate.split("T")[0] : "",
        URL: pr.webUrl || "",
        Tickets: (data.prToTickets.get(pr.idStr) || []).join(", "),
      }));
      const prsCsv = path.join(tmpDir, "Pull Requests.csv");
      await fs.writeFile(prsCsv, Papa.unparse(prRows), "utf8");
      csvFiles.push(prsCsv);
    }

    // Tab 3: Metadata Changes
    const attribution = data.metadataChanges.attribution;
    const buildAttributionCells = (mdType: string, member: string) => {
      const entry = attribution?.get(`${mdType}::${member}`);
      return {
        "Pull Requests": (entry?.pullRequests || [])
          .map((pr) => `#${pr.idStr} - ${pr.title.replace(/\s+/g, " ")} by ${pr.authorName}`.trim())
          .join("\n"),
        Commits: (entry?.commits || [])
          .map((commitInfo) => `${commitInfo.title} by ${commitInfo.author} on ${commitInfo.date.split("T")[0]}`)
          .join("\n"),
      };
    };
    const metadataRows: any[] = [];
    for (const [mdType, members] of Object.entries(data.metadataChanges.added)) {
      for (const member of members) {
        metadataRows.push({ Type: prettifyMetadataType(mdType), Member: member, Change: "Added/Modified", ...buildAttributionCells(mdType, member) });
      }
    }
    for (const [mdType, members] of Object.entries(data.metadataChanges.deleted)) {
      for (const member of members) {
        metadataRows.push({ Type: prettifyMetadataType(mdType), Member: member, Change: "Deleted", ...buildAttributionCells(mdType, member) });
      }
    }
    if (metadataRows.length > 0) {
      const metadataCsv = path.join(tmpDir, "Metadata Changes.csv");
      await fs.writeFile(metadataCsv, Papa.unparse(metadataRows), "utf8");
      csvFiles.push(metadataCsv);
    }

    // Tab 4: Deployment Actions
    if (data.deploymentActions.length > 0) {
      const actionRows = data.deploymentActions.map((a) => ({
        "Action ID": a.actionId,
        Label: a.actionLabel,
        When: a.when,
        Status: a.status,
        "Org Branch": a.orgBranch || "",
        "PR Number": (a.prNumber ?? 0) > 0 ? `#${a.prNumber}` : "",
        "PR URL": a.prUrl || "",
      }));
      const actionsCsv = path.join(tmpDir, "Deployment Actions.csv");
      await fs.writeFile(actionsCsv, Papa.unparse(actionRows), "utf8");
      csvFiles.push(actionsCsv);
    }

    // Tabs 5 and 6: External tests, then every test they ran
    if (data.externalTests && data.externalTests.length > 0) {
      const testRows = data.externalTests.map((entry) => ({
        "External Test ID": entry.id,
        Label: entry.label,
        When: entry.when,
        Tool: entry.providerLabel,
        Environment: entry.environment,
        Status: entry.status,
        Passed: entry.passed,
        Failed: entry.failed,
        "Never Ran": entry.missing,
        Date: entry.date,
        "Run URL": entry.runs.find((run) => run.url)?.url || entry.jobUrl || "",
        "PR Number": entry.prNumber > 0 ? `#${entry.prNumber}` : "",
      }));
      const externalTestsCsv = path.join(tmpDir, "External Tests.csv");
      await fs.writeFile(externalTestsCsv, Papa.unparse(testRows), "utf8");
      csvFiles.push(externalTestsCsv);
      const resultRows = data.externalTests.flatMap((entry) =>
        entry.tests.map((test) => ({
          "External Test": entry.label,
          When: entry.when,
          Tool: entry.providerLabel,
          Test: test.name,
          "Suite or Ticket": test.suite || test.ticket || "",
          Status: test.status,
          Duration: formatExternalTestDuration(test.durationSeconds),
          "Finished At": formatReleaseNotesDate(test.finishedAt, true),
          Message: test.message || "",
          "Run URL": test.url || "",
        }))
      );
      if (resultRows.length > 0) {
        const resultsCsv = path.join(tmpDir, "External Test Results.csv");
        await fs.writeFile(resultsCsv, Papa.unparse(resultRows), "utf8");
        csvFiles.push(resultsCsv);
      }
    }

    if (csvFiles.length === 0) {
      return undefined;
    }

    // Build multi-tab XLSX directly in the output directory
    const xlsxFileName = path.basename(outputBasePath).replace(/\.\w+$/, ".xlsx");
    const targetXlsxFile = path.join(path.dirname(outputBasePath), xlsxFileName);
    const ExcelJSLib = await loadExcelJs();
    const workbook = new ExcelJSLib.Workbook();
    for (const csvFile of csvFiles) {
      const worksheet = await workbook.csv.readFile(csvFile);
      worksheet.name = path.basename(csvFile, ".csv");
      applyWorksheetFormatting(worksheet, {
        // Multiline traceability columns of the Metadata Changes tab (one PR / commit per line)
        columnsCustomStyles: {
          "Pull Requests": { wrap: true, width: 60, maxHeight: 150, verticalAlignment: "top" },
          "Commits": { wrap: true, width: 60, maxHeight: 150, verticalAlignment: "top" },
        },
      });
    }
    // Another name when the usual file is open in Excel
    const xlsxFile = await writeReportFile(targetXlsxFile, (filePath) => workbook.xlsx.writeFile(filePath), commandRef);
    uxLog("action", commandRef, c.cyan(t("pleaseSeeDetailedXlsxLogIn", { xslxFile: c.bold(xlsxFile) })));
    WebSocketClient.sendReportFileMessage(xlsxFile, `${t("releaseNotesReportTitle")} (XLSX)`, "report");
    return xlsxFile;
  } catch (e: any) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesXlsxGenerationFailed", { message: e.message })));
    return undefined;
  } finally {
    try {
      await fs.remove(tmpDir);
    } catch {
      // Ignore cleanup errors
    }
  }
}

// ---------------------------------------------------------------------------
// Notification
// ---------------------------------------------------------------------------

export async function sendReleaseNotification(
  data: ReleaseNotesData,
  pdfFile: string | undefined,
  xlsxFile: string | undefined,
  commandRef: any,
  // A plain version of release versioning is a production release, whatever its branch is named;
  // releaseUrl: the Release of the git provider, linked by a button
  options: { finalVersion?: boolean; releaseUrl?: string | null } = {}
): Promise<void> {
  // Only send in post mode for production branches
  if (data.scope.mode !== "post" || !(isProduction(data.scope.targetBranch) || options.finalVersion === true)) {
    return;
  }

  try {
    const version = data.scope.releaseTag || data.scope.targetBranch;
    const notifButtons = await getNotificationButtons();
    if (options.releaseUrl) {
      notifButtons.push({ text: "View Release", url: options.releaseUrl });
    }

    const attachedFiles: string[] = [];
    if (pdfFile) attachedFiles.push(pdfFile);
    if (xlsxFile) attachedFiles.push(xlsxFile);

    await NotifProvider.postNotifications({
      type: "RELEASE_NOTES",
      text: t("releaseNotesNotifSummary", {
        version,
        branch: data.scope.targetBranch,
        prCount: String(data.pullRequests.length),
        ticketCount: String(data.tickets.length),
        contributorCount: String(data.contributors.length),
      }),
      buttons: notifButtons,
      severity: "success" as NotifSeverity,
      attachedFiles,
      logElements: [],
      data: {
        version,
        branch: data.scope.targetBranch,
        prCount: data.pullRequests.length,
        ticketCount: data.tickets.length,
        contributorCount: data.contributors.length,
      },
      metrics: {
        prCount: data.pullRequests.length,
        ticketCount: data.tickets.length,
        contributorCount: data.contributors.length,
      },
    });
  } catch (e: any) {
    uxLog("warning", commandRef, c.yellow(t("releaseNotesNotifFailed", { message: e.message })));
  }
}
/* jscpd:ignore-end */
