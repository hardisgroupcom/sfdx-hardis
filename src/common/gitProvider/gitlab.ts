import { Gitlab } from "@gitbeaker/rest";
import c from "chalk";
import { Agent as HttpsAgent } from "https";
import { CommonPullRequestInfo, CreatePullRequestRequest, CreatePullRequestResult, PullRequestCommitInfo, PullRequestMessageRequest, PullRequestMessageResult } from "./index.js";
import { getCurrentGitBranch, git, uxLog } from "../utils/index.js";
import { cliHostFromServerUrl, cliTokenFound, ProviderCliTokenResult, ProviderCliTokenSource, runProviderCli } from "../utils/providerCliAuthUtils.js";
import { buildPrCreateUrl, CiRunFilters, CiRunStatus, CommonCiRun, CreateReleaseRequest, CreateReleaseResult, CreateVersionTagRequest, CreateVersionTagResult, DashboardComment, DashboardRef, GitProviderConnectionCheck, GitProviderRepositorySettings, GitProviderRoot, JobArtifact, JobArtifactsListing, PullRequestCommentRef, PullRequestCreateUrlResult, getOldestCommitDateWithMargin } from "./gitProviderRoot.js";
import fs from "../utils/fsUtils.js";
import { getBannerMarkdownAndLink } from "../../config/index.js";
import { t } from '../utils/i18n.js';
import { PROVIDER_BATCH_PROFILES, mapInAdaptiveBatchesSettled } from '../utils/adaptiveBatch.js';

import { getPrCommentKind, getPrCommentKindFromMessageKey } from "./utils/prCommentNav.js";
import { parseGitlabJobUrl } from "./utils/jobUrlUtils.js";
import { CiRunCandidate, selectCiRuns } from "./utils/jobKindUtils.js";
import { httpDownloadFile, httpGet } from "../utils/httpUtils.js";
import { SfError } from "@salesforce/core";
import { isJenkins, getJenkinsBranchName, getJenkinsPrNumber, getJenkinsJobUrl, getJenkinsJobName } from "./utils/jenkinsUtils.js";

// Oldest commit date of a window, used to bound the merged MRs listing (see
// getOldestCommitDateWithMargin in gitProviderRoot.ts).
function getOldestCommitDate(commits: any[]): string | null {
  return getOldestCommitDateWithMargin(commits, (commit) => commit?.created_at || commit?.createdAt);
}

export class GitlabProvider extends GitProviderRoot {
  public static readonly providerLabel = "GitLab";
  // ACCESS_TOKEN is a variable of the first CI templates: read in CI only, like PAT for GitHub. On a
  // workstation it never selected GitLab, and many other tools set a variable with that name.
  public static get tokenVariableNames(): string[] {
    return process.env.CI != null ? ["CI_SFDX_HARDIS_GITLAB_TOKEN", "ACCESS_TOKEN"] : ["CI_SFDX_HARDIS_GITLAB_TOKEN"];
  }
  private gitlabApi: InstanceType<typeof Gitlab>;
  private mergeRequestWebUrls: { [key: string]: string } = {};
  public serverUrl: string;
  public token: string;
  // Numeric id or path with namespace of the project the listings are asked for
  private projectId: string | null;

  constructor(repository?: GitProviderRepositorySettings) {
    super();
    if (repository) {
      // Another repository than the one of the current folder: nothing is read from the CI context
      const parsed = GitlabProvider.parseGitlabRepoUrl(repository.remoteUrl);
      if (!parsed) {
        throw new SfError(t('gitProviderRepositoryUrlNotRecognized', { url: repository.remoteUrl, provider: "GitLab" }));
      }
      this.serverUrl = parsed.serverUrl;
      this.token = repository.token;
      // The path with namespace identifies the project: the client URL-encodes it in every call
      this.projectId = parsed.projectPath;
      this.gitlabApi = GitlabProvider.buildApi(this.serverUrl, this.token);
      return;
    }
    this.projectId = process.env.CI_PROJECT_ID || process.env.CI_PROJECT_PATH || null;
    // Gitlab URL is always provided by default CI variables
    this.serverUrl = process.env.CI_SERVER_URL || "";
    // It's better to have a project token defined in a CI_SFDX_HARDIS_GITLAB_TOKEN variable, to have the rights to act on Pull Requests
    this.token = GitlabProvider.getEnvironmentToken();
    this.gitlabApi = GitlabProvider.buildApi(this.serverUrl, this.token);
  }

  // Auto-detect GitLab CI variables from token + local git remote URL
  public static async autoDetectSettings(): Promise<void> {
    try {
      const remoteUrl = (await git().getConfig("remote.origin.url"))?.value || "";
      if (!remoteUrl) {
        uxLog("log", GitlabProvider, c.grey("[GitLab] " + t("autoDetectProviderNoGitRemote", { provider: "GitLab" })));
        return;
      }
      const parsed = GitlabProvider.parseGitlabRepoUrl(remoteUrl);
      if (!parsed) {
        uxLog("log", GitlabProvider, c.grey("[GitLab] " + t("autoDetectProviderParseUrlFailed", { provider: "GitLab" })));
        return;
      }
      // Set CI_SERVER_URL if missing
      if (!process.env.CI_SERVER_URL) {
        process.env.CI_SERVER_URL = parsed.serverUrl;
      }
      // Set CI_PROJECT_PATH if missing
      if (!process.env.CI_PROJECT_PATH) {
        process.env.CI_PROJECT_PATH = parsed.projectPath;
      }
      // Try to resolve project ID via API if missing
      const token = GitlabProvider.getEnvironmentToken();
      if (!process.env.CI_PROJECT_ID) {
        if (token) {
          try {
            const tempApi = GitlabProvider.buildApi(parsed.serverUrl, token);
            const project = await tempApi.Projects.show(parsed.projectPath);
            if (project?.id) {
              process.env.CI_PROJECT_ID = String(project.id);
            }
          } catch (apiErr) {
            uxLog("log", GitlabProvider, c.grey("[GitLab] " + t("autoDetectProviderApiError", { provider: "GitLab", message: (apiErr as Error).message })));
          }
        }
      } else if (!process.env.GITLAB_CI && token) {
        // Outside a GitLab CI job, CI_PROJECT_ID comes from a .env file or the user environment and
        // can be left over from another repository. Every API call would then answer about that
        // other project: a merge request creation fails with "source_branch does not exist" even
        // though the branch was just pushed. The local git remote is the authority here.
        await GitlabProvider.checkProjectIdMatchesRemote(parsed, token);
      }
      // When running on Jenkins, map Jenkins-specific variables to GitLab equivalents
      if (isJenkins()) {
        if (!process.env.CI_COMMIT_REF_NAME) {
          const branch = getJenkinsBranchName();
          if (branch) {
            process.env.CI_COMMIT_REF_NAME = branch;
          }
        }
        if (!process.env.CI_JOB_URL) {
          const jobUrl = getJenkinsJobUrl();
          if (jobUrl) {
            process.env.CI_JOB_URL = jobUrl;
          }
        }
        if (!process.env.CI_JOB_NAME) {
          const jobName = getJenkinsJobName();
          if (jobName) {
            process.env.CI_JOB_NAME = jobName;
          }
        }
        if (!process.env.CI_MERGE_REQUEST_IID) {
          const prNumber = getJenkinsPrNumber();
          if (prNumber) {
            process.env.CI_MERGE_REQUEST_IID = prNumber;
          }
        }
        if (!process.env.CI_PROJECT_URL && process.env.CI_SERVER_URL && process.env.CI_PROJECT_PATH) {
          process.env.CI_PROJECT_URL = `${process.env.CI_SERVER_URL}/${process.env.CI_PROJECT_PATH}`;
        }
        uxLog("log", GitlabProvider, c.grey("[GitLab] " + t("autoDetectProviderJenkinsMapping", { provider: "GitLab" })));
      }
      /* Only log the success summary when Jenkins is involved - on native CI providers this is just noise */
      if (isJenkins()) {
        uxLog("log", GitlabProvider, c.grey("[GitLab] " + t("autoDetectProviderSuccess", {
          provider: "GitLab",
          details: `server=${process.env.CI_SERVER_URL}, project=${process.env.CI_PROJECT_ID || process.env.CI_PROJECT_PATH || "unknown"}`,
        })));
      }
    } catch (e) {
      uxLog("warning", GitlabProvider, c.yellow("[GitLab] " + t("autoDetectProviderFailed", { provider: "GitLab", message: (e as Error).message })));
    }
  }

  public static getCliTokenSource(): ProviderCliTokenSource {
    return {
      cli: "glab",
      installUrl: "https://gitlab.com/gitlab-org/cli#installation",
      loginCommand: (host: string) => `glab auth login --hostname ${host || "gitlab.com"}`,
    };
  }

  // glab auth status --show-token writes the token on a "Token found: <token>" line, among others,
  // and exits with 1 when GitLab refused it. It renews the token of a browser login (2 hours) but
  // prints the one it had before: glab auth credential-helper then gives the current one. The
  // output is only read here, never displayed. The variables glab reads first are removed: glab
  // would otherwise answer with the refused token itself.
  public static async readCliToken(remoteUrl: string): Promise<ProviderCliTokenResult> {
    const source = GitlabProvider.getCliTokenSource();
    const host = cliHostFromServerUrl(GitlabProvider.parseGitlabRepoUrl(remoteUrl)?.serverUrl, remoteUrl);
    if (!host) {
      return { token: null, source, host, reason: "failed" };
    }
    const options = {
      removeEnvVars: ["GITLAB_TOKEN", "GITLAB_ACCESS_TOKEN", "OAUTH_TOKEN", "GITLAB_HOST", "GL_HOST"],
      extraEnv: { NO_PROMPT: "1" },
    };
    const result = await runProviderCli("glab", ["auth", "status", "--hostname", host, "--show-token"], options);
    if (result == null) {
      return { token: null, source, host, reason: "notInstalled" };
    }
    const token = GitlabProvider.parseGlabStatusToken(`${result.stdout}\n${result.stderr}`);
    if (result.status === 0 && token) {
      // Only the host of the URL is used. A glab older than 1.85 does not have this command
      const current = await runProviderCli("glab", ["auth", "credential-helper", "--repo", `https://${host}/owner/repo`], options);
      return cliTokenFound(GitlabProvider.parseGlabCredentialToken(current?.stdout || "") || token, source, host);
    }
    // No token, or a token GitLab refused: logging in again is the fix of both
    const notLoggedIn = token != null || /no token found|not logged in|glab auth login/i.test(result.stderr);
    return { token: null, source, host, reason: notLoggedIn ? "notLoggedIn" : "failed", exitCode: result.status };
  }

  /** The token of the "Token found: <token>" line of glab auth status --show-token, null without it */
  public static parseGlabStatusToken(output: string): string | null {
    // "Token found: <token>", or "Token found in operating system keyring: <token>" (glab 1.116)
    const match = /Token found[^:\r\n]*:\s*(\S+)/i.exec(output || "");
    // Without --show-token, or with an older glab, the token is masked with stars
    if (!match || /^\*+$/.test(match[1])) {
      return null;
    }
    return match[1];
  }

  /** The token in the JSON answer of glab auth credential-helper, null for anything else */
  public static parseGlabCredentialToken(output: string): string | null {
    try {
      const answer = JSON.parse(output);
      return answer?.type === "success" ? answer.token?.token || null : null;
    } catch {
      return null;
    }
  }

  private static getEnvironmentToken(): string {
    const name = GitlabProvider.tokenVariableNames.find((variable) => process.env[variable]);
    return name ? process.env[name] || "" : "";
  }

  // oauthToken sends the token as a Bearer token, which GitLab accepts for every kind of token. The
  // PRIVATE-TOKEN header of the token option refuses the one of a browser login of glab.
  private static buildApi(serverUrl: string, token: string): InstanceType<typeof Gitlab> {
    const gitlabConfig: ConstructorParameters<typeof Gitlab>[0] = { host: serverUrl, oauthToken: token };
    if (process.env.GITLAB_API_REJECT_UNAUTHORIZED === "false") {
      gitlabConfig.agent = new HttpsAgent({ rejectUnauthorized: false });
    }
    return new Gitlab(gitlabConfig);
  }

  /**
   * Replaces CI_PROJECT_ID when it names a project other than the one the local git remote points
   * to. Silence is not an option: acting on the wrong project is worse than not acting at all.
   */
  private static async checkProjectIdMatchesRemote(parsed: { serverUrl: string; projectPath: string }, token: string): Promise<void> {
    const configuredId = process.env.CI_PROJECT_ID as string;
    try {
      const tempApi = GitlabProvider.buildApi(parsed.serverUrl, token);
      const configuredProject = await tempApi.Projects.show(configuredId);
      const configuredPath = String((configuredProject as any)?.path_with_namespace || "");
      if (configuredPath && configuredPath.toLowerCase() === parsed.projectPath.toLowerCase()) {
        return;
      }
      const remoteProject = await tempApi.Projects.show(parsed.projectPath);
      if (!remoteProject?.id) {
        return;
      }
      uxLog("warning", GitlabProvider, c.yellow("[GitLab] " + t("gitlabProjectIdMismatch", {
        projectId: configuredId,
        configuredPath: configuredPath || "?",
        remotePath: parsed.projectPath,
        newProjectId: String(remoteProject.id),
      })));
      process.env.CI_PROJECT_ID = String(remoteProject.id);
      process.env.CI_PROJECT_PATH = parsed.projectPath;
    } catch (apiErr) {
      // Not being able to check is not a reason to overwrite what the user configured
      uxLog("log", GitlabProvider, c.grey("[GitLab] " + t("autoDetectProviderApiError", { provider: "GitLab", message: (apiErr as Error).message })));
    }
  }

  public static parseGitlabRepoUrl(remoteUrl: string): { serverUrl: string; projectPath: string } | null {
    // HTTPS: https://gitlab.com/group/project.git or https://self-hosted.com/group/subgroup/project.git
    if (remoteUrl.startsWith("https://") || remoteUrl.startsWith("http://")) {
      const url = remoteUrl.replace(/\.git$/, "").replace(/\/$/,"");
      // Remove credentials (e.g. https://user:pass@gitlab.com/...)
      const cleanUrl = url.replace(/\/\/([^@/]+@)/gm, "//");
      const match = cleanUrl.match(/^(https?:\/\/[^/]+)\/(.+)$/);
      if (match) {
        return { serverUrl: match[1], projectPath: match[2] };
      }
    }
    // SSH: git@gitlab.com:group/project.git
    if (remoteUrl.startsWith("git@")) {
      const match = remoteUrl.match(/^git@([^:]+):(.+?)(?:\.git)?$/);
      if (match) {
        return { serverUrl: `https://${match[1]}`, projectPath: match[2] };
      }
    }
    // SSH: ssh://git@gitlab.com/group/project.git
    if (remoteUrl.startsWith("ssh://")) {
      const match = remoteUrl.match(/^ssh:\/\/(?:[^@]+@)?([^/]+)\/(.+?)(?:\.git)?$/);
      if (match) {
        return { serverUrl: `https://${match[1]}`, projectPath: match[2] };
      }
    }
    return null;
  }

  /**
   * https://<host>/<group>/<project>/-/merge_requests/new?merge_request[source_branch]=...
   */
  public static getPullRequestCreateUrl(remoteUrl: string, request: CreatePullRequestRequest): PullRequestCreateUrlResult | null {
    const parsed = GitlabProvider.parseGitlabRepoUrl(remoteUrl);
    if (!parsed) {
      return null;
    }
    return buildPrCreateUrl((body) => {
      const params = new URLSearchParams({
        "merge_request[source_branch]": request.sourceBranch,
        "merge_request[target_branch]": request.targetBranch,
        "merge_request[title]": request.title,
      });
      if (body) {
        params.set("merge_request[description]", body);
      }
      return `${parsed.serverUrl}/${parsed.projectPath}/-/merge_requests/new?${params.toString()}`;
    }, request.body || "");
  }

  public getLabel(): string {
    return "sfdx-hardis Gitlab connector";
  }

  public async checkConnection(): Promise<GitProviderConnectionCheck> {
    if (!this.projectId) {
      return { connected: false, reason: "notVisible", message: "No GitLab project found in the git remote" };
    }
    try {
      await this.gitlabApi.Projects.show(this.projectId);
      return { connected: true };
    } catch (e: any) {
      return GitlabProvider.connectionCheckFromStatus(e?.cause?.response?.status ?? e?.response?.status, (e as Error).message);
    }
  }

  public getSafeDirectoryCommand(): string {
    return 'git config --global --add safe.directory "$CI_PROJECT_DIR"';
  }

  // Returns current job URL
  public async getCurrentJobUrl(): Promise<string | null> {
    if (process.env.PIPELINE_JOB_URL) {
      return process.env.PIPELINE_JOB_URL;
    }
    if (process.env.CI_JOB_URL) {
      return process.env.CI_JOB_URL;
    }
    // Jenkins fallback
    const jenkinsUrl = getJenkinsJobUrl();
    if (jenkinsUrl) {
      return jenkinsUrl;
    }
    return null;
  }

  // Returns current job URL
  public async getCurrentBranchUrl(): Promise<string | null> {
    if (process.env.CI_PROJECT_URL && process.env.CI_COMMIT_REF_NAME) return `${process.env.CI_PROJECT_URL}/-/tree/${process.env.CI_COMMIT_REF_NAME}`;
    return null;
  }

  // Gitlab supports mermaid in PR markdown
  public async supportsMermaidInPrMarkdown(): Promise<boolean> {
    return true;
  }

  // Find pull request info
  public async getPullRequestInfo(): Promise<CommonPullRequestInfo | null> {
    // Case when MR is found in the context
    const projectId = process.env.CI_PROJECT_ID || null;
    const mrNumber = process.env.CI_MERGE_REQUEST_IID || null;
    if (mrNumber !== null) {
      const mergeRequests = await this.gitlabApi.MergeRequests.all({
        projectId: projectId || "",
        iids: [parseInt(mrNumber)],
      });
      if (mergeRequests.length > 0) {
        const mergeRequest = mergeRequests[0];
        return this.completePullRequestInfo(mergeRequest);
      }
    }
    // Case when we find MR from a commit
    const sha = await git().revparse(["HEAD"]);
    // Fetch recent merged MRs and pick the one whose merge commit SHA matches the current HEAD
    let allMergedMRs: any[] = [];
    try {
      // Prefer the commit-level endpoint (more efficient) if available:
      // GET /projects/:id/repository/commits/:sha/merge_requests
      // This returns merge requests related to the commit directly.
      try {
        const commitMrs = await this.gitlabApi.Commits.allMergeRequests(projectId || "", sha);
        if (Array.isArray(commitMrs) && commitMrs.length > 0) {
          allMergedMRs = commitMrs;
        }
      } catch (err) {
        // Some GitLab instances or gitbeaker versions may not expose this helper -> fall back below
        uxLog(
          "log",
          this,
          c.grey(`[Gitlab Integration] Commit-level MR lookup not available or failed: ${String(err)}. Falling back to filtered MR list.`),
        );
      }

      // Fallback: fetch merged MRs but narrow the scope to be performant
      if (allMergedMRs.length === 0) {
        // try to limit by the current branch (CI variable or local git)
        const currentBranch = process.env.CI_COMMIT_REF_NAME || (await getCurrentGitBranch());
        allMergedMRs = await this.gitlabApi.MergeRequests.all({
          projectId: projectId || "",
          state: "merged",
          // prefer filtering by targetBranch to reduce results; if unknown, omit the filter
          ...(currentBranch ? { targetBranch: currentBranch } : {}),
          orderBy: "updated_at",
          sort: "desc",
          perPage: 100,
          maxPages: 1,
        });
      }
    } catch (err) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabErrorFetchingMergedMrs', { message: String(err) })));
      // as a last resort try a small unfiltered query to avoid huge responses
      try {
        allMergedMRs = await this.gitlabApi.MergeRequests.all({
          projectId: projectId || "",
          state: "merged",
          perPage: 10,
          maxPages: 1,
          orderBy: "updated_at",
          sort: "desc",
        });
      } catch (innerErr) {
        uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabFallbackQueryFailed', { message: String(innerErr) })));
        allMergedMRs = [];
      }
    }

    const matchedMr = allMergedMRs.find((mr: any) => {
      const mergeSha = mr.mergeCommitSha || mr.merge_commit_sha;
      return mergeSha === sha;
    });

    const latestMergeRequestsOnBranch = matchedMr ? [matchedMr] : [];
    if (latestMergeRequestsOnBranch.length > 0) {
      const currentGitBranch = await getCurrentGitBranch();
      const candidateMergeRequests = latestMergeRequestsOnBranch.filter((pr) => pr.target_branch === currentGitBranch);
      if (candidateMergeRequests.length > 0) {
        return this.completePullRequestInfo(candidateMergeRequests[0]);
      }
    }
    uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabUnableToFindMrInfo')));
    return null;
  }

  public async getBranchDeploymentCheckId(gitBranch: string): Promise<string | null> {
    let deploymentCheckId: string | null = null;
    const projectId = process.env.CI_PROJECT_ID || null;
    const latestMergeRequestsOnBranch = await this.gitlabApi.MergeRequests.all({
      projectId: projectId || "",
      state: "merged",
      sort: "desc",
      targetBranch: gitBranch,
    });
    if (latestMergeRequestsOnBranch.length > 0) {
      // Select the MR whose merge commit matches the commit currently being deployed (HEAD).
      // When several MRs are merged around the same time, the most recently merged MR is not
      // necessarily the one that produced this build's commit. Using its validation id would make
      // QuickDeploy reuse an unrelated MR's deployment and deploy the wrong metadata.
      const sha = await git().revparse(["HEAD"]);
      const matchingMergeRequest = latestMergeRequestsOnBranch.find((mr) => this.isMergeRequestMatchingCommit(mr, sha)) || null;
      if (matchingMergeRequest == null) {
        uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('noPrMatchingDeployedCommit', { sha })));
        return null;
      }
      deploymentCheckId = await this.getDeploymentIdFromPullRequest(projectId || "", matchingMergeRequest.iid, deploymentCheckId, this.completePullRequestInfo(matchingMergeRequest));
    }
    return deploymentCheckId;
  }

  private isMergeRequestMatchingCommit(mr: any, sha: string): boolean {
    // GitLab exposes the resulting target-branch commit in merge_commit_sha (merge) or squash_commit_sha (squash).
    return (mr?.mergeCommitSha || mr?.merge_commit_sha) === sha || (mr?.squashCommitSha || mr?.squash_commit_sha) === sha;
  }

  public async getPullRequestDeploymentCheckId(): Promise<string | null> {
    const pullRequestInfo = await this.getPullRequestInfo();
    if (pullRequestInfo) {
      const projectId = process.env.CI_PROJECT_ID || null;
      return await this.getDeploymentIdFromPullRequest(projectId || "", pullRequestInfo.idNumber, null, pullRequestInfo);
    }
    return null;
  }

  private async getDeploymentIdFromPullRequest(projectId: string, latestMergeRequestId: number, deploymentCheckId: string | null, latestMergeRequest: CommonPullRequestInfo): Promise<string | null> {
    const existingNotes = await this.gitlabApi.MergeRequestNotes.all(projectId, latestMergeRequestId);
    // An MR can hold several deployment-id notes, one per pipeline run. Scan every note and select
    // the most recent one by date, otherwise QuickDeploy would reuse an outdated validation id.
    let latestDeploymentTime = -1;
    for (const existingNote of existingNotes) {
      if (existingNote.body.includes("<!-- sfdx-hardis deployment-id ")) {
        const matches = /<!-- sfdx-hardis deployment-id (.*) -->/gm.exec(existingNote.body);
        if (matches) {
          const noteTime = this.getCommentTimestamp(existingNote);
          if (noteTime >= latestDeploymentTime) {
            latestDeploymentTime = noteTime;
            deploymentCheckId = matches[1];
          }
        }
      }
    }
    if (deploymentCheckId) {
      uxLog("log", this, c.grey(t('foundDeploymentIdOnMr', { deploymentCheckId, latestMergeRequestId, latestMergeRequest: latestMergeRequest.title })));
    }
    return deploymentCheckId;
  }

  // Returns a comparable timestamp (ms) for an MR note.
  private getCommentTimestamp(note: any): number {
    const dateValue = note?.created_at || note?.updated_at;
    if (!dateValue) {
      return 0;
    }
    const time = new Date(dateValue).getTime();
    return isNaN(time) ? 0 : time;
  }

  // Posts a note on the merge request
  public async postPullRequestMessage(prMessage: PullRequestMessageRequest): Promise<PullRequestMessageResult> {
    // Get CI variables
    const prInfo = await this.getPullRequestInfo();
    const projectId = process.env.CI_PROJECT_ID || null;
    const mergeRequestIdRaw = process.env.CI_MERGE_REQUEST_IID || process.env.CI_MERGE_REQUEST_ID || prInfo?.idStr || null;
    const mergeRequestId = mergeRequestIdRaw ? parseInt(String(mergeRequestIdRaw), 10) : NaN;
    if (projectId == null || !Number.isFinite(mergeRequestId)) {
      uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabNoProjectNoNote')));
      return { posted: false, providerResult: { info: "No related merge request" } };
    }
    const gitlabCiJobName = process.env.CI_JOB_NAME;
    const gitlabCIJobUrl = process.env.CI_JOB_URL;
    // Build note message
    const messageKey = prMessage.messageKey + "-" + this.jobMessageKeySegment(gitlabCiJobName) + "-" + mergeRequestId;
    let messageBody = `${this.buildPrCommentBodyHeader(prMessage)}${prMessage.message}

${this.buildPoweredByFooter(gitlabCiJobName, gitlabCIJobUrl)}

${getBannerMarkdownAndLink()}

<!-- sfdx-hardis message-key ${messageKey} -->
`;
    // Add deployment id if present
    if (globalThis.pullRequestDeploymentId) {
      messageBody += `\n<!-- sfdx-hardis deployment-id ${globalThis.pullRequestDeploymentId} -->`;
    }
    messageBody = this.enforceHardCommentLimit(messageBody);
    // Check for existing note from a previous run
    uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabListingMrNotes')));
    const existingNotes = await this.gitlabApi.MergeRequestNotes.all(projectId, mergeRequestId);
    // A comment of the same kind (validation or deployment) matches even when its message key
    // carries another job name: the key holds the CI job name, so renaming the job - or running
    // once inside CI and once outside it - would otherwise leave the old comment in place and add
    // a second one next to it. Same rule as the Azure DevOps provider.
    const currentCommentKind = getPrCommentKindFromMessageKey(prMessage.messageKey);
    let existingNoteId: number | null = null;
    for (const existingNote of existingNotes) {
      const noteBody = existingNote.body || "";
      if (noteBody.includes(`<!-- sfdx-hardis message-key ${messageKey} -->`) ||
        (currentCommentKind !== null && getPrCommentKind(noteBody) === currentCommentKind)) {
        existingNoteId = existingNote.id;
      }
    }

    // Create or update MR note
    if (existingNoteId) {
      // Update existing note
      uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabUpdatingMrNote')));
      const gitlabEditNoteResult = await this.gitlabApi.MergeRequestNotes.edit(projectId, mergeRequestId, existingNoteId, { body: messageBody });
      const prResult: PullRequestMessageResult = {
        posted: gitlabEditNoteResult.id > 0,
        providerResult: gitlabEditNoteResult,
      };
      return prResult;
    } else {
      // Create new note if no existing not was found
      uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabAddingMrNote')));
      const gitlabPostNoteResult = await this.gitlabApi.MergeRequestNotes.create(projectId, mergeRequestId, messageBody);
      const prResult: PullRequestMessageResult = {
        posted: gitlabPostNoteResult.id > 0,
        providerResult: gitlabPostNoteResult,
      };
      return prResult;
    }
  }

  public supportsDashboard(): boolean {
    return true;
  }

  // The dashboard is an issue
  public async findDashboard(title: string): Promise<DashboardRef | null> {
    const issues: any[] = await this.gitlabApi.Issues.all({
      projectId: this.dashboardProjectId(),
      search: title,
      in: 'title',
      state: 'opened',
      orderBy: 'created_at',
      sort: 'asc',
    } as any);
    const issue = issues.find((candidate) => candidate.title === title);
    return issue ? { id: issue.iid, url: issue.web_url } : null;
  }

  public async createDashboard(title: string, body: string): Promise<DashboardRef> {
    const issue: any = await this.gitlabApi.Issues.create(this.dashboardProjectId(), title, { description: body });
    return { id: issue.iid, url: issue.web_url };
  }

  public async updateDashboardBody(dashboard: DashboardRef, title: string, body: string): Promise<void> {
    await this.gitlabApi.Issues.edit(this.dashboardProjectId(), dashboard.id, { title, description: body });
  }

  // Guests and reporters can open issues: only Developer access or more counts
  public async isDashboardAuthorTrusted(dashboard: DashboardRef): Promise<boolean> {
    const issue: any = await this.gitlabApi.Issues.show(dashboard.id, { projectId: this.dashboardProjectId() } as any);
    return this.isProjectDeveloper(Number(issue?.author?.id || 0));
  }

  public async getDashboardBody(dashboard: DashboardRef): Promise<string> {
    const issue: any = await this.gitlabApi.Issues.show(dashboard.id, { projectId: this.dashboardProjectId() } as any);
    return issue?.description || '';
  }

  public async listDashboardComments(dashboard: DashboardRef, options: { onlyTrustedAuthors?: boolean } = {}): Promise<DashboardComment[]> {
    const allNotes: any[] = await this.gitlabApi.IssueNotes.all(this.dashboardProjectId(), dashboard.id, { sort: 'asc', orderBy: 'created_at' } as any);
    let notes = allNotes.filter((note) => note.system !== true);
    if (options.onlyTrustedAuthors) {
      const authorId = (note: any) => Number(note.author?.id || 0);
      const authorIds = [...new Set(notes.map(authorId))];
      const trusted = await Promise.all(authorIds.map((id) => this.isProjectDeveloper(id)));
      notes = notes.filter((note) => trusted[authorIds.indexOf(authorId(note))]);
    }
    return notes
      .map((note) => ({ id: Number(note.id), body: note.body || '', createdDate: note.created_at || '' }))
      .sort((a, b) => a.id - b.id);
  }

  public async createDashboardComment(dashboard: DashboardRef, body: string): Promise<number> {
    const note: any = await this.gitlabApi.IssueNotes.create(this.dashboardProjectId(), dashboard.id, body);
    return Number(note.id);
  }

  public async deleteDashboardComment(dashboard: DashboardRef, commentId: number): Promise<boolean> {
    try {
      await this.gitlabApi.IssueNotes.remove(this.dashboardProjectId(), dashboard.id, commentId);
      return true;
    } catch (e) {
      if ((e as any)?.cause?.response?.status === 404 || /404|not found/i.test((e as Error).message || '')) {
        return false;
      }
      throw e;
    }
  }

  public async closeDashboard(dashboard: DashboardRef): Promise<void> {
    await this.gitlabApi.Issues.edit(this.dashboardProjectId(), dashboard.id, { stateEvent: 'close' });
  }

  // Developer access or more, given on the project or inherited from its groups
  private async isProjectDeveloper(userId: number): Promise<boolean> {
    if (!userId) {
      return false;
    }
    try {
      const member: any = await this.gitlabApi.ProjectMembers.show(this.dashboardProjectId(), userId, { includeInherited: true } as any);
      return Number(member?.access_level || 0) >= 30;
    } catch {
      // Not a member of the project
      return false;
    }
  }

  private dashboardProjectId(): string {
    const projectId = this.projectId || process.env.CI_PROJECT_ID || process.env.CI_PROJECT_PATH || null;
    if (!projectId) {
      throw new SfError('[Gitlab Integration] ' + t('gitlabCiProjectIdRequired'));
    }
    return projectId;
  }

  public async closePullRequest(pullRequestNumber: number): Promise<boolean> {
    const projectId = process.env.CI_PROJECT_ID || process.env.CI_PROJECT_PATH;
    if (!this.gitlabApi || !projectId) {
      return false;
    }
    try {
      await this.gitlabApi.MergeRequests.edit(projectId, pullRequestNumber, { stateEvent: 'close' });
      return true;
    } catch (e: any) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitProviderClosePullRequestFailed', { number: pullRequestNumber, message: e?.message || e })));
      return false;
    }
  }

  public async listPullRequests(
    // minDateOn is accepted and needs nothing: updatedAfter is never older than the merge
    filters: { status?: string; targetBranch?: string; minDate?: Date; minDateOn?: 'created' | 'merged' } = {},
  ): Promise<CommonPullRequestInfo[] | null> {
    if (!this.gitlabApi) {
      return null;
    }

    const projectId = this.projectId;
    if (!projectId) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabCiProjectIdRequired')));
      return null;
    }

    try {
      const state =filters.status === "merged" ? "merged" : filters.status === "open" ? "opened" : "all";
      const params: any = {
        projectId,
        state,
        orderBy: "updated_at" as const,
        sort: "desc" as const,
        perPage: 100,
      };
      if (filters.targetBranch) {
        params.targetBranch = filters.targetBranch;
      }
      if (filters.minDate) {
        params.updatedAfter = filters.minDate.toISOString();
      }

      const mergeRequests = await this.gitlabApi.MergeRequests.all(params);

      return (mergeRequests as any[]).map((mr: any) => this.completePullRequestInfo(mr));
    } catch (e: any) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabErrorListingMergeRequests', { message: e?.message || e })));
      return null;
    }
  }

  public async getPullRequestById(mrIid: number): Promise<CommonPullRequestInfo | null> {
    const projectId = this.projectId;
    if (!this.gitlabApi || !projectId) {
      return null;
    }
    try {
      const mergeRequest = await this.gitlabApi.MergeRequests.show(projectId, mrIid);
      return mergeRequest ? this.completePullRequestInfo(mergeRequest) : null;
    } catch (err) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitProviderPrByIdNotFound', { id: mrIid, message: String(err) })));
      return null;
    }
  }

  public async listPullRequestCommits(mrIid: number): Promise<PullRequestCommitInfo[] | null> {
    const projectId = this.projectId;
    if (!this.gitlabApi || !projectId) {
      return null;
    }
    try {
      // GitLab keeps the commits of a squashed merge request: they are still listed after the merge
      const commits: any[] = (await this.gitlabApi.MergeRequests.allCommits(projectId, mrIid)) as any[];
      return (commits || []).map((commit: any) => ({
        sha: commit.id,
        message: commit.message || commit.title || '',
        parentShas: commit.parent_ids || commit.parentIds || [],
      }));
    } catch (err) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitProviderPullRequestCommitsNotListed', { number: mrIid, message: String(err) })));
      return null;
    }
  }

  public async listPullRequestsInBranchSinceLastMerge(
    currentBranchName: string,
    targetBranchName: string,
    childBranchesNames: string[],
  ): Promise<CommonPullRequestInfo[]> {
    if (!this.gitlabApi) {
      return [];
    }

    try {
      // Get project ID from the API configuration
      const projectId = process.env.CI_PROJECT_ID || process.env.CI_PROJECT_PATH;
      if (!projectId) {
        uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabCiProjectIdRequired')));
        return [];
      }

      // Step 1: Find the last merged MR from currentBranch to targetBranch
      uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabFindingLastMergedMr', { sourceBranch: currentBranchName, targetBranch: targetBranchName })));
      const lastMergeToTarget = await this.findLastMergedMR(currentBranchName, targetBranchName, projectId);

      // Step 2: Get the commits in currentBranch since that merge. When the branches were never
      // merged before (retrofit branch, first promotion), the window is bounded by the target
      // branch instead: such a branch carries the whole repository history, and listing it made
      // the MR scope cover thousands of historical MRs (issue #2115).
      const commitsSinceLastMerge = await this.getCommitsSinceLastMerge(currentBranchName, targetBranchName, lastMergeToTarget, projectId);

      if (commitsSinceLastMerge.length === 0) {
        return [];
      }

      // Create a Set of commit SHAs for fast lookup
      const commitSHAs = new Set(commitsSinceLastMerge.map((c) => c.id));

      // Step 3-6: Match merged MRs targeting currentBranch and child branches against those commits
      /* jscpd:ignore-start */
      const allBranches = [currentBranchName, ...childBranchesNames];
      return await this.collectMergedPrsForCommits(projectId, allBranches, commitSHAs, getOldestCommitDate(commitsSinceLastMerge));
    } catch (err) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabErrorListingMrsSinceLastMerge', { message: String(err), stack: err instanceof Error ? err.stack : "" })));
      return [];
    }
    /* jscpd:ignore-end */
  }

  // List the Merge Requests included in a specific "go live" merge commit (e.g. the merge
  // of preprod into main). Bounds the range by the merge commit's first parent so hotfixes
  // merged to the target branch at other times are excluded.
  public async listPullRequestsInGoLive(
    branchName: string,
    childBranchesNames: string[],
    mergeCommitId: string,
  ): Promise<CommonPullRequestInfo[]> {
    if (!this.gitlabApi || !mergeCommitId) {
      return [];
    }
    try {
      const projectId = process.env.CI_PROJECT_ID || process.env.CI_PROJECT_PATH;
      if (!projectId) {
        uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabCiProjectIdRequired')));
        return [];
      }

      // Step 1: Resolve the merge commit's first parent (the mainline before the go live)
      const mergeCommit: any = await this.gitlabApi.Commits.show(projectId, mergeCommitId);
      const firstParent = mergeCommit?.parent_ids?.[0] || mergeCommit?.parentIds?.[0];
      if (!firstParent) {
        return [];
      }

      // Step 2: Commits introduced by the go live (firstParent..mergeCommit)
      const comparison: any = await this.gitlabApi.Repositories.compare(projectId, firstParent, mergeCommitId, { straight: true });
      const goLiveCommits: any[] = comparison?.commits || [];
      const commitSHAs = new Set<string>(goLiveCommits.map((c: any) => c.id));
      commitSHAs.add(mergeCommitId);

      // Step 3-6: Match merged MRs targeting branchName and child branches against those commits
      /* jscpd:ignore-start */
      const allBranches = [branchName, ...childBranchesNames];
      // The merge commit's own date bounds the listing when the comparison brings no dated
      // commit, so the merged MR scan can never fall back to the whole repository history.
      const updatedAfter = getOldestCommitDate(goLiveCommits) || getOldestCommitDate([mergeCommit]);
      return await this.collectMergedPrsForCommits(projectId, allBranches, commitSHAs, updatedAfter);
    } catch (err) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabErrorListingMrsSinceLastMerge', { message: String(err), stack: err instanceof Error ? err.stack : "" })));
      return [];
    }
    /* jscpd:ignore-end */
  }

  // Shared tail: fetch merged MRs targeting each branch, keep those whose merge commit
  // is part of commitSHAs, dedupe by MR iid and convert to the common shape.
  // updatedAfter bounds the pagination: an MR merged before the oldest commit of the window
  // cannot have its merge commit in it, so fetching the whole merged MR history of each branch
  // (thousands of MRs on an old repository) is useless and slow.
  private async collectMergedPrsForCommits(
    projectId: string | number,
    allBranches: string[],
    commitSHAs: Set<string>,
    updatedAfter: string | null = null,
  ): Promise<CommonPullRequestInfo[]> {
    // Adaptive batches of the Gitlab ladder, shrunk only when the provider throttles
    const mrResults = await mapInAdaptiveBatchesSettled(allBranches, async (branchName) => {
      {
        const mergedMRs = await this.gitlabApi!.MergeRequests.all({
          projectId,
          targetBranch: branchName,
          state: "merged",
          perPage: 100,
          // Safety cap mirroring the Bitbucket provider (fetchAllPages, 50 pages): without it,
          // gitbeaker pages through the whole merged MR history when updatedAfter is null or
          // the window reaches far back.
          maxPages: 50,
          ...(updatedAfter ? { updatedAfter } : {}),
        });
        uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabFetchingMergedMrs', { branchName })));
        return mergedMRs;
      }
    }, {
      sizes: PROVIDER_BATCH_PROFILES.gitlab,
      onError: (err, branchName) => uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabErrorFetchingMergedMrsForBranch', { branchName, message: String(err) }))),
    });
    const allMergedMRs: any[] = mrResults.flatMap((mrs) => mrs || []);

    // Keep MRs whose merge commit SHA (or last commit before merge) is in our commit list
    const relevantMRs = allMergedMRs.filter((mr) => {
      const mergeCommitSha = mr.mergeCommitSha || mr.merge_commit_sha;
      if (mergeCommitSha && commitSHAs.has(mergeCommitSha)) {
        return true;
      }
      if (mr.sha && commitSHAs.has(mr.sha)) {
        return true;
      }
      return false;
    });

    // Remove duplicates by MR iid
    const uniqueMRsMap = new Map<number, any>();
    for (const mr of relevantMRs) {
      if (mr.iid && !uniqueMRsMap.has(mr.iid)) {
        uniqueMRsMap.set(mr.iid, mr);
      }
    }
    return Array.from(uniqueMRsMap.values()).map((mr) => this.completePullRequestInfo(mr));
  }

  private async findLastMergedMR(
    sourceBranch: string,
    targetBranch: string,
    projectId: string | number,
  ): Promise<any | null> {
    try {
      const mergedMRs = await this.gitlabApi!.MergeRequests.all({
        projectId,
        sourceBranch,
        targetBranch,
        state: "merged",
        orderBy: "updated_at",
        sort: "desc",
        perPage: 1,
        maxPages: 1,
      });

      return mergedMRs.length > 0 ? mergedMRs[0] : null;
    } catch (err) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabErrorFindingLastMergedMr', { sourceBranch, targetBranch, message: String(err) })));
      return null;
    }
  }

  private async getCommitsSinceLastMerge(
    branchName: string,
    targetBranchName: string,
    lastMerge: any | null,
    projectId: string | number,
  ): Promise<any[]> {
    try {
      // Previous merge found with a merge or squash commit: list the branch commits since its
      // date (also works with squash promotions, whose squash commit is not an ancestor of the
      // source branch). Not for fast-forward promotions: they leave no merge commit, and the
      // branch can then receive fast-forwarded feature merges whose commits keep committer
      // dates older than the promotion, which the date window would silently miss.
      const lastMergeDate = lastMerge ? (lastMerge.mergedAt || lastMerge.merged_at) : null;
      const lastMergeSha = lastMerge
        ? (lastMerge.mergeCommitSha || lastMerge.merge_commit_sha || lastMerge.squashCommitSha || lastMerge.squash_commit_sha)
        : null;
      if (lastMergeDate && lastMergeSha) {
        const commits = await this.gitlabApi!.Commits.all(projectId, {
          refName: branchName,
          since: lastMergeDate,
          perPage: 100,
        });
        return commits || [];
      }
      // Never merged into the target before (retrofit branch, first promotion), or fast-forward
      // promotions: the branch history is not usable as a window, so keep only the commits the
      // merge would actually bring into the target branch, like the GitHub / Azure / Bitbucket
      // providers do.
      uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabComparingCommits', { base: targetBranchName, head: branchName })));
      const comparison: any = await this.gitlabApi!.Repositories.compare(projectId, targetBranchName, branchName);
      return comparison?.commits || [];
    } catch (err) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabErrorFetchingCommits', { branchName, message: String(err) })));
      return [];
    }
  }

  private completePullRequestInfo(prData: any): CommonPullRequestInfo {
    const prInfo: CommonPullRequestInfo = {
      idNumber: prData?.iid || prData?.id || 0,
      idStr: String(prData?.iid || prData?.id || ""),
      sourceBranch: (prData?.source_branch || "").replace("refs/heads/", ""),
      targetBranch: (prData?.target_branch || "").replace("refs/heads/", ""),
      title: prData?.title || "",
      description: prData?.description || "",
      authorName: prData?.author?.name || "",
      webUrl: prData?.web_url || "",
      createdDate: prData?.created_at || undefined,
      mergedDate: prData?.merged_at || undefined,
      mergeCommitSha: prData?.merge_commit_sha || prData?.mergeCommitSha || undefined,
      squashCommitSha: prData?.squash_commit_sha || prData?.squashCommitSha || undefined,
      // draft since GitLab 13.2, work_in_progress before
      isDraft: prData?.draft === true || prData?.work_in_progress === true,
      providerInfo: prData,
      customBehaviors: {}
    }
    return this.completeWithCustomBehaviors(prInfo);
  }

  public async createPullRequest(request: CreatePullRequestRequest): Promise<CreatePullRequestResult> {
    const projectId = process.env.CI_PROJECT_ID || null;
    if (!projectId) {
      uxLog("warning", this, c.yellow('[Gitlab Integration] ' + t('gitlabCannotCreateMrMissingProjectId')));
      return { created: false, pullRequestUrl: null, providerResult: { error: "Missing CI_PROJECT_ID" } };
    }
    uxLog("log", this, c.grey('[Gitlab Integration] ' + t('gitlabCreatingMergeRequest', { source: request.sourceBranch, target: request.targetBranch })));
    const result = await this.gitlabApi.MergeRequests.create(
      projectId,
      request.sourceBranch,
      request.targetBranch,
      request.title,
      { description: request.body },
    );
    return {
      created: !!(result?.iid),
      pullRequestUrl: (result as any)?.web_url || null,
      providerResult: result,
    };
  }

  public async findOpenPullRequest(sourceBranch: string, targetBranch: string): Promise<{ pullRequestUrl: string; id: any } | null> {
    const projectId = process.env.CI_PROJECT_ID || null;
    if (!projectId) return null;
    const results = await this.gitlabApi.MergeRequests.all({
      projectId,
      state: "opened",
      sourceBranch,
      targetBranch,
    } as any);
    const mr = (results as any[])?.[0];
    if (!mr) return null;
    return { pullRequestUrl: mr.web_url, id: mr.iid };
  }

  public async updatePullRequestDescription(id: any, title: string, body: string): Promise<void> {
    const projectId = process.env.CI_PROJECT_ID || null;
    if (!projectId) return;
    await this.gitlabApi.MergeRequests.edit(projectId, id, { title, description: body });
  }

  private resolveMergeRequestContext(prNumber?: number): { projectId: string; mergeRequestId: number } | null {
    // Same fallback as listPullRequests: outside a GitLab job only CI_PROJECT_PATH may be set, and
    // without it every comment read answers "no comment" instead of saying it could not read
    const projectId = process.env.CI_PROJECT_ID || process.env.CI_PROJECT_PATH || null;
    if (!projectId) return null;
    let mergeRequestId: number;
    if (prNumber) {
      mergeRequestId = prNumber;
    } else {
      const mergeRequestIdRaw = process.env.CI_MERGE_REQUEST_IID || process.env.CI_MERGE_REQUEST_ID || null;
      mergeRequestId = mergeRequestIdRaw ? parseInt(String(mergeRequestIdRaw), 10) : NaN;
    }
    if (!Number.isFinite(mergeRequestId)) return null;
    return { projectId, mergeRequestId };
  }

  public async getPullRequestCommentByMarker(marker: string, prNumber?: number): Promise<string | null> {
    const ctx = this.resolveMergeRequestContext(prNumber);
    if (!ctx) return null;
    const notes = await this.gitlabApi.MergeRequestNotes.all(ctx.projectId, ctx.mergeRequestId);
    for (const note of notes) {
      if ((note.body || '').includes(marker)) {
        return note.body;
      }
    }
    return null;
  }

  public async upsertPullRequestCommentByMarker(marker: string, body: string, prNumber?: number): Promise<boolean> {
    body = this.enforceHardCommentLimit(body);
    const ctx = this.resolveMergeRequestContext(prNumber);
    if (!ctx) return false;
    const { projectId, mergeRequestId } = ctx;
    const notes = await this.gitlabApi.MergeRequestNotes.all(projectId, mergeRequestId);
    let existingNoteId: number | null = null;
    for (const note of notes) {
      if ((note.body || '').includes(marker)) {
        existingNoteId = note.id;
        break;
      }
    }
    if (existingNoteId) {
      await this.gitlabApi.MergeRequestNotes.edit(projectId, mergeRequestId, existingNoteId, { body });
      uxLog("log", this, c.grey(`[GitLab] Updated Deployment Actions note on MR !${mergeRequestId}`));
    } else {
      await this.gitlabApi.MergeRequestNotes.create(projectId, mergeRequestId, body);
      uxLog("log", this, c.grey(`[GitLab] Created Deployment Actions note on MR !${mergeRequestId}`));
    }
    return true;
  }

  public async listPullRequestCommentsByMarker(marker: string, prNumber?: number): Promise<PullRequestCommentRef[]> {
    const ctx = this.resolveMergeRequestContext(prNumber);
    if (!ctx) return [];
    const notes = await this.gitlabApi.MergeRequestNotes.all(ctx.projectId, ctx.mergeRequestId);
    const mergeRequestUrl = await this.getMergeRequestWebUrl(ctx.projectId, ctx.mergeRequestId);
    const results: PullRequestCommentRef[] = [];
    for (const note of notes) {
      if ((note.body || '').includes(marker)) {
        results.push({
          prNumber: ctx.mergeRequestId,
          ref: { projectId: ctx.projectId, noteId: note.id },
          body: note.body || '',
          url: mergeRequestUrl ? `${mergeRequestUrl}#note_${note.id}` : '',
          updatedAt: String(note.updated_at || note.created_at || ''),
        });
      }
    }
    return results;
  }

  // Web URL of a merge request, to build the permalink of its notes. Cached: it never changes
  // during a job, and every comment of the same merge request reuses it.
  private async getMergeRequestWebUrl(projectId: string, mergeRequestId: number): Promise<string> {
    const cacheKey = `${projectId}-${mergeRequestId}`;
    if (this.mergeRequestWebUrls[cacheKey] !== undefined) {
      return this.mergeRequestWebUrls[cacheKey];
    }
    let webUrl = '';
    try {
      const mergeRequest: any = await this.gitlabApi.MergeRequests.show(projectId, mergeRequestId);
      webUrl = mergeRequest?.web_url || '';
    } catch (e) {
      uxLog("log", this, c.grey(`[Gitlab Integration] Unable to get merge request URL: ${(e as Error).message}`));
    }
    this.mergeRequestWebUrls[cacheKey] = webUrl;
    return webUrl;
  }

  public supportsJobArtifacts(): boolean {
    return true;
  }

  public async listJobArtifacts(jobUrl: string): Promise<JobArtifactsListing> {
    const jobApiUrl = this.getOwnJobApiUrl(jobUrl);
    const jobKey = `gitlab-job-${parseGitlabJobUrl(jobUrl)?.jobId}`;
    let job: any;
    try {
      job = (await httpGet<any>(jobApiUrl, { headers: this.jobApiHeaders() })).data;
    } catch (e) {
      // A job erased with its pipeline answers 404
      if ((e as any)?.status === 404) {
        return { status: 'expired', jobKey, artifacts: [] };
      }
      throw e;
    }
    const archive = job?.artifacts_file || (job?.artifacts || []).find((file: any) => file?.file_type === 'archive');
    if (!archive) {
      // GitLab removes the archive at its expiry date and keeps the date
      const expireAt = Date.parse(job?.artifacts_expire_at || '');
      return { status: !isNaN(expireAt) && expireAt < Date.now() ? 'expired' : 'none', jobKey, artifacts: [] };
    }
    const artifact: JobArtifact = {
      id: String(job.id),
      name: archive.filename || 'artifacts.zip',
      sizeBytes: archive.size || 0,
      expired: false,
      updatedAt: job.finished_at || job.created_at || '',
    };
    return { status: 'success', jobKey, artifacts: [artifact] };
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async downloadJobArtifact(jobUrl: string, artifact: JobArtifact, targetZipFile: string): Promise<void> {
    await httpDownloadFile(`${this.getOwnJobApiUrl(jobUrl)}/artifacts`, targetZipFile, { headers: this.jobApiHeaders() });
  }

  public async updatePullRequestCommentByRef(commentRef: PullRequestCommentRef, body: string): Promise<void> {
    body = this.enforceHardCommentLimit(body);
    if (!commentRef?.ref?.noteId) return;
    await this.gitlabApi.MergeRequestNotes.edit(commentRef.ref.projectId, commentRef.prNumber, commentRef.ref.noteId, { body });
    uxLog("log", this, c.grey('[GitLab] ' + t('updatedPullRequestComment', { pr: commentRef.prNumber })));
  }

  // A job is what GitLab lists, and it carries its name, its dates and its ref: one listing of
  // the project jobs answers everything, without a call per pipeline
  public async listCiRuns(filters: CiRunFilters): Promise<CommonCiRun[]> {
    if (!this.projectId) {
      throw new SfError('[Gitlab Integration] ' + t('gitlabCiProjectIdRequired'));
    }
    const jobs = await this.listFinishedJobsSince(this.projectId, filters.minDate);
    return selectCiRuns(this.toCiRunCandidates(jobs, filters), filters.kinds);
  }

  // API URL of the job a job URL points to, refused when it is not a job of this project. The
  // host is always the configured one: the token never goes to the host written in the URL.
  private getOwnJobApiUrl(jobUrl: string): string {
    const job = parseGitlabJobUrl(jobUrl);
    const serverUrl = (this.serverUrl || "").replace(/\/$/, "");
    const ownProjectPath = (process.env.CI_PROJECT_PATH || "").toLowerCase();
    if (!job || !serverUrl || job.serverUrl.toLowerCase() !== serverUrl.toLowerCase() || !ownProjectPath || job.projectPath.toLowerCase() !== ownProjectPath) {
      throw new SfError(t('jobArtifactsUrlNotRecognized', { jobUrl }));
    }
    return `${serverUrl}/api/v4/projects/${encodeURIComponent(job.projectPath)}/jobs/${job.jobId}`;
  }

  private jobApiHeaders(): Record<string, string> {
    return { Authorization: `Bearer ${this.token}` };
  }

  // GET /projects/:id/jobs, finished jobs only. The listing has no date filter and comes newest
  // first (by job id): the paging stops at the first page that is entirely older than minDate
  private async listFinishedJobsSince(projectId: string, minDate: Date): Promise<any[]> {
    const perPage = 100;
    const minTime = minDate.getTime();
    const jobs: any[] = [];
    for (let page = 1; ; page++) {
      // A page number makes the client return that page alone instead of following the next ones
      const pageJobs = (await this.gitlabApi.Jobs.all(projectId, {
        scope: ["success", "failed", "canceled"] as any,
        perPage,
        page,
      })) as any[];
      // A job without a date is kept: dropping it could hide a deployment
      const jobsInWindow = pageJobs.filter((job) => !(Date.parse(job?.created_at || "") < minTime));
      jobs.push(...jobsInWindow);
      if (pageJobs.length < perPage || jobsInWindow.length === 0) {
        break;
      }
    }
    return jobs;
  }

  private toCiRunCandidates(jobs: any[], filters: CiRunFilters): CiRunCandidate[] {
    const withDeployments = filters.kinds.includes('deployment');
    const withValidations = filters.kinds.includes('validation');
    const candidates: CiRunCandidate[] = [];
    for (const job of jobs) {
      const status = GitlabProvider.toCiRunStatus(job.status);
      if (!status) {
        continue;
      }
      const ref = String(job.ref || job.pipeline?.ref || "");
      // A merge request pipeline runs on refs/merge-requests/<iid>/head, /merge or /train
      const mergeRequestRef = /^refs\/merge-requests\/(\d+)\//.exec(ref);
      // The pipeline of a tag is not the deployment of a branch, even when both have the same name
      if (job.tag === true) {
        continue;
      }
      // A job of another branch than the ones asked for is the one of a merge request too: a
      // project can run its deployment check on the branch pipeline of the feature branch
      const isMergeRequest = mergeRequestRef !== null || job.pipeline?.source === "merge_request_event" || !filters.branches.includes(ref);
      if (isMergeRequest ? !withValidations : !withDeployments) {
        continue;
      }
      // A scheduled pipeline, or one started through the API or by another pipeline, runs on a
      // branch without anything having been merged into it. "web" is a run started by hand
      const pipelineSource = job.pipeline?.source;
      if (!isMergeRequest && pipelineSource && pipelineSource !== "push" && pipelineSource !== "web") {
        continue;
      }
      candidates.push({
        id: String(job.id),
        name: job.name || "",
        trigger: isMergeRequest ? 'pullRequest' : 'push',
        // The job does not say the target branch of its merge request: the caller finds it from pullRequestId
        branch: isMergeRequest ? "" : ref,
        ...(isMergeRequest ? { pullRequestId: mergeRequestRef ? mergeRequestRef[1] : "", sourceBranch: mergeRequestRef ? "" : ref } : {}),
        status,
        queuedAt: job.created_at || "",
        startedAt: job.started_at || job.created_at || "",
        finishedAt: job.finished_at || "",
        commitSha: job.commit?.id || job.pipeline?.sha || "",
        triggeredBy: job.user?.name || job.user?.username || "",
        webUrl: job.web_url || "",
      });
    }
    return candidates;
  }

  // Skipped and manual jobs deployed nothing and failed nothing
  private static toCiRunStatus(status: string | null | undefined): CiRunStatus | null {
    if (status === "success") {
      return 'succeeded';
    }
    if (status === "failed") {
      return 'failed';
    }
    if (status === "canceled") {
      return 'canceled';
    }
    return null;
  }

  public supportsVersionTags(): boolean {
    return true;
  }

  // A tag created with a message is an annotated tag. GitLab answers 400 "Tag ... already exists"
  // when another job took the name first. A self-managed server behind a proxy can replace that text
  // with an HTML page: the refusal then says nothing, and only the tag itself tells the name is taken
  public async createAnnotatedTag(request: CreateVersionTagRequest): Promise<CreateVersionTagResult> {
    try {
      await this.gitlabApi.Tags.create(this.requireProjectId(), request.name, request.commitSha, { message: request.message });
    } catch (e: any) {
      const details = `${e?.message || ""} ${e?.cause?.description || ""}`;
      if (/already exists/i.test(details) || (e?.cause?.response?.status === 400 && (await this.tagExists(request.name)))) {
        return { created: false, alreadyExists: true, url: this.getTagUrl(request.name) };
      }
      throw e;
    }
    return { created: true, alreadyExists: false, url: this.getTagUrl(request.name) };
  }

  public supportsReleases(): boolean {
    return true;
  }

  // A GitLab Release has no attachments: each file is uploaded to the project, then linked from the Release
  public async createRelease(request: CreateReleaseRequest): Promise<CreateReleaseResult> {
    const projectId = this.requireProjectId();
    const links: Array<{ name: string; url: string; linkType: string }> = [];
    const assetsNotAttached: string[] = [];
    for (const asset of request.assets) {
      try {
        const content = await fs.readFile(asset.file);
        const upload: any = await this.gitlabApi.Projects.uploadForReference(projectId, {
          content: new Blob([content], { type: asset.contentType }),
          filename: asset.name,
        });
        const url = upload?.full_path
          ? `${this.serverUrl.replace(/\/$/, "")}${upload.full_path}`
          : `${this.projectWebUrl() || ""}${upload?.url || ""}`;
        links.push({ name: asset.name, url, linkType: "other" });
      } catch (e: any) {
        uxLog("other", this, `[GitLab Integration] Asset ${asset.name} not uploaded for Release ${request.tagName}: ${e?.message || e}`);
        assetsNotAttached.push(asset.name);
      }
    }
    const release: any = await this.gitlabApi.ProjectReleases.create(projectId, {
      tagName: request.tagName,
      name: request.title,
      description: request.bodyMarkdown,
      assets: { links },
    } as any);
    return { url: release?._links?.self || this.getReleaseUrl(request.tagName), assetsNotAttached };
  }

  // 404 when the tag has no Release
  public async releaseExists(tagName: string): Promise<boolean | null> {
    try {
      await this.gitlabApi.ProjectReleases.show(this.requireProjectId(), tagName);
      return true;
    } catch (e: any) {
      const status = e?.cause?.response?.status ?? e?.response?.status;
      return status === 404 || /404|not found/i.test(String(e?.message || "")) ? false : null;
    }
  }

  public getTagUrl(tagName: string): string | null {
    return this.projectWebUrl() ? `${this.projectWebUrl()}/-/tags/${encodeURIComponent(tagName)}` : null;
  }

  public getReleaseUrl(tagName: string): string | null {
    return this.projectWebUrl() ? `${this.projectWebUrl()}/-/releases/${encodeURIComponent(tagName)}` : null;
  }

  public getCompareUrl(fromRef: string, toRef: string): string | null {
    return this.projectWebUrl() ? `${this.projectWebUrl()}/-/compare/${encodeURIComponent(fromRef)}...${encodeURIComponent(toRef)}` : null;
  }

  // The project id is numeric in a GitLab job, the path with namespace anywhere else
  private async tagExists(name: string): Promise<boolean> {
    try {
      return (await this.gitlabApi.Tags.show(this.requireProjectId(), name))?.name === name;
    } catch {
      return false;
    }
  }

  private projectWebUrl(): string | null {
    if (process.env.CI_PROJECT_URL) {
      return process.env.CI_PROJECT_URL.replace(/\/$/, "");
    }
    if (this.serverUrl && this.projectId && Number.isNaN(Number(this.projectId))) {
      return `${this.serverUrl.replace(/\/$/, "")}/${this.projectId}`;
    }
    return null;
  }

  private requireProjectId(): string {
    if (!this.projectId) {
      throw new SfError("[GitLab Integration] CI_PROJECT_ID is not defined");
    }
    return this.projectId;
  }
}
