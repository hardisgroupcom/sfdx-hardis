import c from "chalk";
import { buildPrCreateUrl, CiRunFilters, CiRunStatus, CommonCiRun, CreateReleaseRequest, CreateReleaseResult, CreateVersionTagRequest, CreateVersionTagResult, DashboardComment, DashboardRef, encodePrUrlPathBranch, GitProviderConnectionCheck, GitProviderRepositorySettings, GitProviderRoot, JobArtifact, JobArtifactsListing, PullRequestCommentRef, PullRequestCreateUrlResult } from "./gitProviderRoot.js";
import { cliHostFromServerUrl, cliTokenFound, ProviderCliTokenResult, ProviderCliTokenSource, runProviderCli } from "../utils/providerCliAuthUtils.js";
import { getCurrentGitBranch, git, uxLog } from "../utils/index.js";
import { CommonPullRequestInfo, CreatePullRequestRequest, CreatePullRequestResult, PullRequestCommitInfo, PullRequestMessageRequest, PullRequestMessageResult } from "./index.js";
import { GITHUB_DEFAULT_API_URL, GITHUB_DEFAULT_GRAPHQL_URL, GITHUB_DEFAULT_SERVER_URL, GithubApiClient, GithubApiError, getGithubActionsContext, getGithubApiUrls } from "./utils/githubApiClient.js";
import { getBannerMarkdownAndLink } from "../../config/index.js";
import { t } from '../utils/i18n.js';
import { PROVIDER_BATCH_PROFILES, mapInAdaptiveBatchesSettled } from '../utils/adaptiveBatch.js';

import { getPrCommentKind, getPrCommentKindFromMessageKey } from "./utils/prCommentNav.js";
import { parseGithubRunUrl } from "./utils/jobUrlUtils.js";
import { CiRunCandidate, selectCiRuns } from "./utils/jobKindUtils.js";
import { SfError } from "@salesforce/core";
import { isJenkins, getJenkinsBranchName, getJenkinsPrNumber, getJenkinsBuildNumber, getJenkinsJobName, getJenkinsJobUrl } from "./utils/jenkinsUtils.js";

// Open issues read to find a dashboard by its title, 100 per page
const DASHBOARD_SEARCH_MAX_PAGES = 50;

export class GithubProvider extends GitProviderRoot {
  public static readonly providerLabel = "GitHub";
  // PAT is the variable of the first CI templates: read in CI only. On a workstation, many other
  // tools set a variable with that name.
  public static get tokenVariableNames(): string[] {
    return process.env.CI != null ? ["CI_SFDX_HARDIS_GITHUB_TOKEN", "PAT", "GITHUB_TOKEN"] : ["CI_SFDX_HARDIS_GITHUB_TOKEN", "GITHUB_TOKEN"];
  }
  private api: GithubApiClient;
  private repoOwner: string | null;
  private repoName: string | null;
  public serverUrl: string | null;
  public workflow: string | null;
  public branch: string | null;
  public prNumber: number | null;
  public runId: string | number | null;

  constructor(repository?: GitProviderRepositorySettings) {
    super();
    if (repository) {
      // Another repository than the one of the current folder: nothing is read from the CI context
      const parsed = GithubProvider.parseGithubRepoUrl(repository.remoteUrl);
      if (!parsed) {
        throw new SfError(t('gitProviderRepositoryUrlNotRecognized', { url: repository.remoteUrl, provider: "GitHub" }));
      }
      this.api = new GithubApiClient(repository.token, getGithubApiUrls(parsed.serverUrl));
      this.repoOwner = parsed.owner;
      this.repoName = parsed.repo;
      this.serverUrl = parsed.serverUrl;
      this.workflow = null;
      this.branch = null;
      this.prNumber = null;
      this.runId = null;
      return;
    }
    const tokenName = GithubProvider.tokenVariableNames.find((name) => process.env[name]);
    const token = tokenName ? process.env[tokenName] : "";
    const context = getGithubActionsContext();
    this.api = new GithubApiClient(token || "", { apiUrl: context.apiUrl, graphqlUrl: context.graphqlUrl });
    this.repoOwner = context.repo?.owner || process.env.GITHUB_REPOSITORY_OWNER || null;
    this.repoName = context.repo?.repo || process.env?.GITHUB_REPOSITORY?.split("/")[1] || null
    this.serverUrl = context.serverUrl || process.env.GITHUB_SERVER_URL || null;
    this.workflow = context.workflow || process.env.GITHUB_WORKFLOW || null;
    this.branch = context.ref || process.env.GITHUB_REF || null;
    const ctxPrNumber = context.payload?.pull_request?.number;
    const envRefFirstSegment = process.env.GITHUB_REF_NAME ? process.env.GITHUB_REF_NAME.split("/")?.[0] || "" : "";
    const envPrNumber = envRefFirstSegment ? parseInt(envRefFirstSegment, 10) : NaN;
    const jenkinsPrNumber = isJenkins() ? parseInt(getJenkinsPrNumber() || "", 10) : NaN;
    this.prNumber =
      typeof ctxPrNumber === "number" && ctxPrNumber > 0
        ? ctxPrNumber
        : Number.isFinite(envPrNumber) && envPrNumber > 0
          ? envPrNumber
          : Number.isFinite(jenkinsPrNumber) && jenkinsPrNumber > 0
            ? jenkinsPrNumber
            : null;
    this.runId = context.runId || process.env.GITHUB_RUN_ID || null;
  }

  // Auto-detect GitHub CI variables from token + local git remote URL
  public static async autoDetectSettings(): Promise<void> {
    try {
      const remoteUrl = (await git().getConfig("remote.origin.url"))?.value || "";
      if (!remoteUrl) {
        uxLog("log", GithubProvider, c.grey("[GitHub] " + t("autoDetectProviderNoGitRemote", { provider: "GitHub" })));
        return;
      }
      const parsed = GithubProvider.parseGithubRepoUrl(remoteUrl);
      if (!parsed) {
        uxLog("log", GithubProvider, c.grey("[GitHub] " + t("autoDetectProviderParseUrlFailed", { provider: "GitHub" })));
        return;
      }
      if (!process.env.GITHUB_SERVER_URL) {
        process.env.GITHUB_SERVER_URL = parsed.serverUrl;
      }
      // Outside GitHub Actions nothing sets the API roots: without them, a GitHub Enterprise
      // instance would be called on api.github.com
      const apiUrls = getGithubApiUrls(process.env.GITHUB_SERVER_URL);
      if (!process.env.GITHUB_API_URL && apiUrls.apiUrl !== GITHUB_DEFAULT_API_URL) {
        process.env.GITHUB_API_URL = apiUrls.apiUrl;
      }
      if (!process.env.GITHUB_GRAPHQL_URL && apiUrls.graphqlUrl !== GITHUB_DEFAULT_GRAPHQL_URL) {
        process.env.GITHUB_GRAPHQL_URL = apiUrls.graphqlUrl;
      }
      if (!process.env.GITHUB_REPOSITORY_OWNER) {
        process.env.GITHUB_REPOSITORY_OWNER = parsed.owner;
      }
      if (!process.env.GITHUB_REPOSITORY) {
        process.env.GITHUB_REPOSITORY = `${parsed.owner}/${parsed.repo}`;
      }
      // When running on Jenkins, map Jenkins-specific variables to GitHub equivalents
      if (isJenkins()) {
        if (!process.env.GITHUB_REF_NAME) {
          const branch = getJenkinsBranchName();
          if (branch) {
            process.env.GITHUB_REF_NAME = branch;
          }
        }
        if (!process.env.GITHUB_REF) {
          const branch = getJenkinsBranchName();
          if (branch) {
            process.env.GITHUB_REF = `refs/heads/${branch}`;
          }
        }
        if (!process.env.GITHUB_RUN_ID) {
          const buildNumber = getJenkinsBuildNumber();
          if (buildNumber) {
            process.env.GITHUB_RUN_ID = buildNumber;
          }
        }
        if (!process.env.GITHUB_WORKFLOW) {
          const jobName = getJenkinsJobName();
          if (jobName) {
            process.env.GITHUB_WORKFLOW = jobName;
          }
        }
        uxLog("log", GithubProvider, c.grey("[GitHub] " + t("autoDetectProviderJenkinsMapping", { provider: "GitHub" })));
      }
      /* Only log the success summary when Jenkins is involved - on native CI providers this is just noise */
      if (isJenkins()) {
        uxLog("log", GithubProvider, c.grey("[GitHub] " + t("autoDetectProviderSuccess", {
          provider: "GitHub",
          details: `server=${process.env.GITHUB_SERVER_URL}, repo=${process.env.GITHUB_REPOSITORY}`,
        })));
      }
    } catch (e) {
      uxLog("warning", GithubProvider, c.yellow("[GitHub] " + t("autoDetectProviderFailed", { provider: "GitHub", message: (e as Error).message })));
    }
  }

  public static getCliTokenSource(): ProviderCliTokenSource {
    return {
      cli: "gh",
      installUrl: "https://cli.github.com/",
      loginCommand: (host: string) => `gh auth login --hostname ${host || "github.com"}`,
    };
  }

  // gh auth token prints the token stored for the host, refreshed when it is about to expire. The
  // variables gh reads first are removed: gh would otherwise answer with the refused token itself.
  public static async readCliToken(remoteUrl: string): Promise<ProviderCliTokenResult> {
    const source = GithubProvider.getCliTokenSource();
    const host = cliHostFromServerUrl(GithubProvider.parseGithubRepoUrl(remoteUrl)?.serverUrl, remoteUrl);
    if (!host) {
      return { token: null, source, host, reason: "failed" };
    }
    const result = await runProviderCli("gh", ["auth", "token", "--hostname", host], {
      removeEnvVars: ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_HOST"],
      extraEnv: { GH_PROMPT_DISABLED: "1" },
    });
    if (result == null) {
      return { token: null, source, host, reason: "notInstalled" };
    }
    const token = result.stdout.trim();
    if (result.status === 0 && token && !/\s/.test(token)) {
      return cliTokenFound(token, source, host);
    }
    return { token: null, source, host, reason: /not logged|no oauth token|gh auth login/i.test(result.stderr) ? "notLoggedIn" : "failed", exitCode: result.status };
  }

  public static parseGithubRepoUrl(remoteUrl: string): { serverUrl: string; owner: string; repo: string } | null {
    // HTTPS: https://github.com/owner/repo.git
    if (remoteUrl.startsWith("https://") || remoteUrl.startsWith("http://")) {
      const url = remoteUrl.replace(/\.git$/, "").replace(/\/$/, "");
      const cleanUrl = url.replace(/\/\/([^@/]+@)/gm, "//");
      const match = cleanUrl.match(/^(https?:\/\/[^/]+)\/([^/]+)\/([^/]+)$/);
      if (match) {
        return { serverUrl: match[1], owner: match[2], repo: match[3] };
      }
    }
    // SSH: git@github.com:owner/repo.git
    if (remoteUrl.startsWith("git@")) {
      const match = remoteUrl.match(/^git@([^:]+):([^/]+)\/([^/]+?)(?:\.git)?$/);
      if (match) {
        return { serverUrl: `https://${match[1]}`, owner: match[2], repo: match[3] };
      }
    }
    // SSH: ssh://git@github.com/owner/repo.git
    if (remoteUrl.startsWith("ssh://")) {
      const match = remoteUrl.match(/^ssh:\/\/(?:[^@]+@)?([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/);
      if (match) {
        return { serverUrl: `https://${match[1]}`, owner: match[2], repo: match[3] };
      }
    }
    return null;
  }

  /**
   * https://<host>/<owner>/<repo>/compare/<base>...<head>?expand=1&title=&body=
   */
  public static getPullRequestCreateUrl(remoteUrl: string, request: CreatePullRequestRequest): PullRequestCreateUrlResult | null {
    const parsed = GithubProvider.parseGithubRepoUrl(remoteUrl);
    if (!parsed) {
      return null;
    }
    // GitHub compares the two refs in the path itself, and wants the slashes of a branch name as-is
    const base = encodePrUrlPathBranch(request.targetBranch);
    const head = encodePrUrlPathBranch(request.sourceBranch);
    return buildPrCreateUrl((body) => {
      const params = new URLSearchParams({ expand: "1", title: request.title });
      if (body) {
        params.set("body", body);
      }
      return `${parsed.serverUrl}/${parsed.owner}/${parsed.repo}/compare/${base}...${head}?${params.toString()}`;
    }, request.body || "");
  }

  public getLabel(): string {
    return "sfdx-hardis GitHub connector";
  }

  // A rate limit also answers 403: it says nothing about the token
  public async checkConnection(): Promise<GitProviderConnectionCheck> {
    if (!this.repoOwner || !this.repoName) {
      return { connected: false, reason: "notVisible", message: "No GitHub repository found in the git remote" };
    }
    try {
      await this.api.get(`/repos/${this.repoOwner}/${this.repoName}`);
      return { connected: true };
    } catch (e) {
      const error = e as GithubApiError;
      const rateLimited = error.status === 403 && String((error.response as any)?.headers?.["x-ratelimit-remaining"] ?? "") === "0";
      return GithubProvider.connectionCheckFromStatus(rateLimited ? 429 : error.status, error.message);
    }
  }

  public getSafeDirectoryCommand(): string {
    return 'git config --global --add safe.directory "$GITHUB_WORKSPACE"';
  }

  // REST path of a repository (/repos/{owner}/{repo}), with the given owner and name
  // or the ones detected from the context
  private isTrustedAssociation(issueOrComment: any): boolean {
    return ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(String(issueOrComment?.author_association || ''));
  }

  // The CI jobs comment with an application installed on the repository (type Bot). GitHub does not
  // tell every token that somebody is a member of the organization: the others are checked one by one.
  private async keepTrustedAuthors(comments: any[]): Promise<any[]> {
    const isKnown = (comment: any) => comment.user?.type === 'Bot' || this.isTrustedAssociation(comment);
    const logins = [...new Set(comments.filter((comment) => !isKnown(comment)).map((comment) => String(comment.user?.login || '')))];
    const canWrite = await Promise.all(logins.map((login) => this.canWriteRepository(login)));
    return comments.filter((comment) => isKnown(comment) || canWrite[logins.indexOf(String(comment.user?.login || ''))]);
  }

  private async canWriteRepository(login: string): Promise<boolean> {
    if (!login) {
      return false;
    }
    try {
      const response = await this.api.get<any>(`${this.repoPath()}/collaborators/${encodeURIComponent(login)}/permission`);
      return ['admin', 'write'].includes(String(response.data?.permission || ''));
    } catch {
      // Not a collaborator, or a token that may not ask
      return false;
    }
  }

  private repoPath(owner?: string | null, repo?: string | null): string {
    return `/repos/${encodeURIComponent(owner ?? this.repoOwner ?? "")}/${encodeURIComponent(repo ?? this.repoName ?? "")}`;
  }

  // GET /repos/{owner}/{repo}/pulls
  private async listPulls(params: Record<string, any>, owner?: string | null, repo?: string | null): Promise<any[]> {
    const response = await this.api.get<any[]>(`${this.repoPath(owner, repo)}/pulls`, { params });
    return Array.isArray(response.data) ? response.data : [];
  }

  // GET /repos/{owner}/{repo}/issues/{issue_number}/comments, every page: the deployment-id comment
  // or the comment of a previous run can sit past the first 30
  private async listIssueComments(issueNumber: number, owner?: string | null, repo?: string | null): Promise<any[]> {
    return this.api.paginate<any>(`${this.repoPath(owner, repo)}/issues/${issueNumber}/comments`, {
      params: { per_page: 100 },
    });
  }

  // POST /repos/{owner}/{repo}/issues/{issue_number}/comments
  private async createIssueComment(issueNumber: number, body: string) {
    return this.api.post<any>(`${this.repoPath()}/issues/${issueNumber}/comments`, { body });
  }

  // PATCH /repos/{owner}/{repo}/issues/comments/{comment_id}
  private async updateIssueComment(commentId: number, body: string) {
    return this.api.patch<any>(`${this.repoPath()}/issues/comments/${commentId}`, { body });
  }

  private static readonly PULL_REQUEST_COMMITS_LIST_LIMIT = 250;
  private static readonly COMPARE_COMMITS_PAGE_SIZE = 100;
  private static readonly COMPARE_COMMITS_MAX_PAGES = 50;

  /**
   * Every commit of a Pull Request with more than 250 of them: the compare API pages its commits,
   * from the base the Pull Request was compared to up to its head. Null when it cannot answer.
   */
  private async listPullRequestCommitsByCompare(prNumber: number): Promise<any[] | null> {
    try {
      const pullRequest = (await this.api!.get<any>(`${this.repoPath()}/pulls/${prNumber}`)).data;
      const base = pullRequest?.base?.sha;
      const head = pullRequest?.head?.sha;
      if (!base || !head) {
        return null;
      }
      const commits: any[] = [];
      for (let page = 1; page <= GithubProvider.COMPARE_COMMITS_MAX_PAGES; page++) {
        const response = await this.api!.get<any>(
          `${this.repoPath()}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
          { params: { per_page: GithubProvider.COMPARE_COMMITS_PAGE_SIZE, page } },
        );
        const pageCommits: any[] = Array.isArray(response.data?.commits) ? response.data.commits : [];
        commits.push(...pageCommits);
        const total = Number(response.data?.total_commits || 0);
        if (pageCommits.length < GithubProvider.COMPARE_COMMITS_PAGE_SIZE || (total > 0 && commits.length >= total)) {
          return commits;
        }
      }
      return commits;
    } catch (err) {
      uxLog("other", this, `[GitHub Integration] Compare listing of Pull Request ${prNumber} failed: ${String(err)}`);
      return null;
    }
  }

  private toPullRequestCommitInfo(commit: any): PullRequestCommitInfo {
    return {
      sha: commit.sha,
      message: commit.commit?.message || '',
      parentShas: (commit.parents || []).map((parent: any) => parent.sha).filter((sha: string) => sha),
    };
  }

  // GET /repos/{owner}/{repo}/compare/{base}...{head}
  private async compareCommits(base: string, head: string): Promise<any> {
    const response = await this.api.get<any>(
      `${this.repoPath()}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
      { params: { per_page: 1000 } },
    );
    return response.data;
  }

  public async getBranchDeploymentCheckId(gitBranch: string): Promise<string | null> {
    let deploymentCheckId: string | null = null;
    uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubListingClosedPullRequests')));
    // Sort by update date (as the Bitbucket provider does): a PR merged long after its creation must still be found
    const latestPullRequestsOnBranch = await this.listPulls({
      state: "closed",
      sort: "updated",
      direction: "desc",
      per_page: 50,
      base: gitBranch,
    }, this.repoOwner || "", this.repoName || "");
    if (latestPullRequestsOnBranch.length > 0) {
      // Select the PR whose merge commit matches the commit currently being deployed (HEAD).
      // When several PRs are merged around the same time, the most recently closed PR is not
      // necessarily the one that produced this build's commit. Using its validation id would make
      // QuickDeploy reuse an unrelated PR's deployment and deploy the wrong metadata.
      const sha = await git().revparse(["HEAD"]);
      const matchingPullRequest = latestPullRequestsOnBranch.find((pr) => this.isPullRequestMatchingCommit(pr, sha)) || null;
      if (matchingPullRequest == null) {
        uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('noPrMatchingDeployedCommit', { sha })));
        return null;
      }
      deploymentCheckId = await this.getDeploymentIdFromPullRequest(matchingPullRequest.number, this.repoOwner || "", this.repoName || "", deploymentCheckId, matchingPullRequest);
    }
    return deploymentCheckId;
  }

  private isPullRequestMatchingCommit(pr: any, sha: string): boolean {
    // A merged PR exposes the resulting base-branch commit in merge_commit_sha (merge, squash or rebase).
    return pr?.merged_at != null && pr?.merge_commit_sha === sha;
  }

  public async getPullRequestDeploymentCheckId(): Promise<string | null> {
    const pullRequestInfo = await this.getPullRequestInfo();
    if (pullRequestInfo) {
      return await this.getDeploymentIdFromPullRequest(pullRequestInfo.idNumber, this.repoOwner || "", this.repoName || "", null, pullRequestInfo);
    }
    return null;
  }
  private async getDeploymentIdFromPullRequest(
    latestPullRequestId: number,
    repoOwner: string,
    repoName: string,
    deploymentCheckId: string | null,
    latestPullRequest: any,
  ): Promise<string | null> {
    uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubListingPrComments', { prId: latestPullRequestId })));
    const existingComments = await this.listIssueComments(latestPullRequestId, repoOwner, repoName);
    // A PR can hold several deployment-id comments, one per pipeline run. Scan every comment and
    // select the most recent one by date, otherwise QuickDeploy would reuse an outdated validation id.
    let latestDeploymentTime = -1;
    for (const existingComment of existingComments) {
      if ((existingComment.body || "").includes("<!-- sfdx-hardis deployment-id ")) {
        const matches = /<!-- sfdx-hardis deployment-id (.*) -->/gm.exec(existingComment.body || "");
        if (matches) {
          const commentTime = this.getCommentTimestamp(existingComment);
          if (commentTime >= latestDeploymentTime) {
            latestDeploymentTime = commentTime;
            deploymentCheckId = matches[1];
          }
        }
      }
    }
    if (deploymentCheckId) {
      uxLog("log", this, c.grey(t('foundDeploymentIdOnPr', { deploymentCheckId, latestPullRequestId, latestPullRequest: latestPullRequest.title })));
    }
    return deploymentCheckId;
  }

  // Returns a comparable timestamp (ms) for a PR comment.
  private getCommentTimestamp(comment: any): number {
    const dateValue = comment?.created_at || comment?.updated_at;
    if (!dateValue) {
      return 0;
    }
    const time = new Date(dateValue).getTime();
    return isNaN(time) ? 0 : time;
  }

  // Returns current job URL
  public async getCurrentJobUrl(): Promise<string | null> {
    if (process.env.PIPELINE_JOB_URL) {
      return process.env.PIPELINE_JOB_URL;
    }
    // On Jenkins, always return the Jenkins BUILD_URL so PR comments link to the Jenkins build
    const jenkinsUrl = getJenkinsJobUrl();
    if (isJenkins() && jenkinsUrl) {
      return jenkinsUrl;
    }
    try {
      if (this.repoOwner && this.repoName && this.serverUrl && this.runId) {
        return `${this.serverUrl}/${this.repoOwner}/${this.repoName}/actions/runs/${this.runId}`;
      }
    } catch (err: any) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('githubIntegrationWarning', { message: err.message })));
    }
    if (process.env.GITHUB_JOB_URL) {
      return process.env.GITHUB_JOB_URL;
    }
    // Jenkins fallback (when BUILD_URL exists but isJenkins() returned false)
    if (jenkinsUrl) {
      return jenkinsUrl;
    }
    return null;
  }

  // Returns current job URL
  public async getCurrentBranchUrl(): Promise<string | null> {
    try {
      if (this.repoOwner && this.repoName && this.serverUrl && this.branch) {
        return `${this.serverUrl}/${this.repoOwner}/${this.repoName}/tree/${this.branch}`;
      }
    } catch (err: any) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('githubIntegrationWarning', { message: err.message })));
    }
    return null;
  }

  // GitHub supports mermaid in PR markdown
  public async supportsMermaidInPrMarkdown(): Promise<boolean> {
    return true;
  }

  // Find pull request info
  public async getPullRequestInfo(): Promise<CommonPullRequestInfo | null> {
    // Case when PR is found in the context
    if (this.prNumber !== null && this.repoOwner !== null) {
      const pullRequest = await this.api.get<any>(`${this.repoPath(this.repoOwner, this.repoName || "")}/pulls/${this.prNumber}`);
      // Add cross git provider properties used by sfdx-hardis
      if (pullRequest) {
        return this.completePullRequestInfo(pullRequest.data);
      }
    }
    // Case when we find PRs from a commit
    const sha = await git().revparse(["HEAD"]);
    let graphQlRes: any = null;
    try {
      graphQlRes = await this.api.graphql(
        `
      query associatedPRs($sha: String, $repo: String!, $owner: String!){
        repository(name: $repo, owner: $owner) {
          commit: object(expression: $sha) {
            ... on Commit {
              associatedPullRequests(first:10){
                edges{
                  node{
                    title
                    number
                    body
                    url
                    merged,
                    headRefName
                    baseRefName
                    mergeCommit {
                      oid
                    }
                    createdAt
                    mergedAt
                    baseRef {
                      id
                      name
                    }
                    author {
                      login
                    }
                  }
                }
              }
            }
          }
        }
      }
    `,
        {
          sha: sha,
          repo: this.repoName,
          owner: this.repoOwner,
        },
      );
    } catch (error) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('githubErrorGraphQLPr', { sha, message: (error as any).message })));
    }
    if (graphQlRes?.repository?.commit?.associatedPullRequests?.edges?.length > 0) {
      const currentGitBranch = await getCurrentGitBranch();
      const candidatePullRequests = graphQlRes.repository.commit.associatedPullRequests.edges.filter(
        (pr: any) => pr.node.merged === true && pr.node.baseRef.name === currentGitBranch,
      );
      if (candidatePullRequests.length > 0) {
        // The GraphQL node does not have the REST shape completePullRequestInfo reads
        // (head.ref / base.ref / merge_commit_sha / user.login / html_url), so map it first.
        // Without this, push-triggered deployments got a Pull Request with empty source and
        // target branches, and the deployment actions engine could not resolve its scope.
        const node = candidatePullRequests[0].node;
        return this.completePullRequestInfo({
          ...node,
          head: { ref: node.headRefName || "" },
          base: { ref: node.baseRefName || node.baseRef?.name || "" },
          merge_commit_sha: node.mergeCommit?.oid || undefined,
          created_at: node.createdAt || undefined,
          merged_at: node.mergedAt || undefined,
          user: { login: node.author?.login || "" },
          html_url: node.url || "",
        });
      }
    }
    uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubUnableToFindPrInfo')));
    return null;
  }

  // Posts a note on the merge request
  public async postPullRequestMessage(prMessage: PullRequestMessageRequest): Promise<PullRequestMessageResult> {
    const prInfo = await this.getPullRequestInfo();
    this.prNumber = this.prNumber || prInfo?.idNumber || null;
    if (this.repoName == null || this.prNumber == null) {
      uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubNoProjectNoNote')));
      return { posted: false, providerResult: { info: "No related pull request" } };
    }
    const githubJobUrl = await this.getCurrentJobUrl();
    // Build note message
    const messageKey = prMessage.messageKey + "-" + this.jobMessageKeySegment(this.workflow) + "-" + this.prNumber;
    let messageBody = `${this.buildPrCommentBodyHeader(prMessage)}${prMessage.message}

${this.buildPoweredByFooter(this.workflow, githubJobUrl)}

${getBannerMarkdownAndLink()}

<!-- sfdx-hardis message-key ${messageKey} -->
`;
    // Add deployment id if present
    if (globalThis.pullRequestDeploymentId) {
      messageBody += `\n<!-- sfdx-hardis deployment-id ${globalThis.pullRequestDeploymentId} -->`;
    }
    messageBody = this.enforceHardCommentLimit(messageBody);

    // Check for existing note from a previous run
    uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubListingPrCommentsAll')));
    const existingComments = await this.listIssueComments(this.prNumber, this.repoOwner || "", this.repoName);
    // A comment of the same kind (validation or deployment) matches even when its message key
    // carries another workflow name: the key holds it, so renaming the workflow - or running once
    // inside GitHub Actions and once outside it - would otherwise leave the old comment in place
    // and add a second one next to it. Same rule as the Azure DevOps provider.
    const currentCommentKind = getPrCommentKindFromMessageKey(prMessage.messageKey);
    let existingCommentId: number | null = null;
    for (const existingComment of existingComments) {
      const commentBody = existingComment?.body || "";
      if (commentBody.includes(`<!-- sfdx-hardis message-key ${messageKey} -->`) ||
        (currentCommentKind !== null && getPrCommentKind(commentBody) === currentCommentKind)) {
        existingCommentId = existingComment.id;
      }
    }

    // Create or update MR note
    if (existingCommentId) {
      // Update existing note
      uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubUpdatingPrComment')));
      const githubCommentEditResult = await this.updateIssueComment(existingCommentId, messageBody);
      const prResult: PullRequestMessageResult = {
        posted: githubCommentEditResult.data.id > 0,
        providerResult: githubCommentEditResult,
      };
      return prResult;
    } else {
      // Create new note if no existing not was found
      uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubAddingPrComment')));
      const githubCommentCreateResult = await this.createIssueComment(this.prNumber, messageBody);
      const prResult: PullRequestMessageResult = {
        posted: githubCommentCreateResult.data.id > 0,
        providerResult: githubCommentCreateResult,
      };
      return prResult;
    }
  }

  public supportsDashboard(): boolean {
    return true;
  }

  // The dashboard is an issue. The open issues are read rather than searched: the search index
  // lags behind, and an issue created a second ago would be created again.
  public async findDashboard(title: string): Promise<DashboardRef | null> {
    // Oldest first, one page at a time: the dashboard is usually among the oldest open issues
    for (let page = 1; page <= DASHBOARD_SEARCH_MAX_PAGES; page++) {
      const response = await this.api.get<any[]>(`${this.repoPath()}/issues`, { params: { state: 'open', sort: 'created', direction: 'asc', per_page: 100, page } });
      const issues = Array.isArray(response.data) ? response.data : [];
      const issue = issues.find((candidate) => !candidate.pull_request && candidate.title === title);
      if (issue) {
        return { id: issue.number, url: issue.html_url };
      }
      if (issues.length < 100) {
        break;
      }
    }
    return null;
  }

  public async createDashboard(title: string, body: string): Promise<DashboardRef> {
    try {
      const response = await this.api.post<any>(`${this.repoPath()}/issues`, { title, body });
      return { id: response.data.number, url: response.data.html_url };
    } catch (e) {
      // 410: the repository has its issues switched off, as every new fork has
      if ((e as any)?.status === 410) {
        throw new SfError(t('githubIssuesDisabled', { repo: `${this.repoOwner}/${this.repoName}` }));
      }
      throw e;
    }
  }

  public async updateDashboardBody(dashboard: DashboardRef, title: string, body: string): Promise<void> {
    await this.api.patch<any>(`${this.repoPath()}/issues/${dashboard.id}`, { title, body });
  }

  // Anyone who can read a repository can open an issue: only owners, members and collaborators count
  public async isDashboardAuthorTrusted(dashboard: DashboardRef): Promise<boolean> {
    const response = await this.api.get<any>(`${this.repoPath()}/issues/${dashboard.id}`);
    return this.isTrustedAssociation(response.data);
  }

  public async getDashboardBody(dashboard: DashboardRef): Promise<string> {
    const response = await this.api.get<any>(`${this.repoPath()}/issues/${dashboard.id}`);
    return response.data?.body || '';
  }

  public async listDashboardComments(dashboard: DashboardRef, options: { onlyTrustedAuthors?: boolean } = {}): Promise<DashboardComment[]> {
    let comments = await this.api.paginate<any>(`${this.repoPath()}/issues/${dashboard.id}/comments`);
    if (options.onlyTrustedAuthors) {
      comments = await this.keepTrustedAuthors(comments);
    }
    return comments
      .map((comment) => ({ id: Number(comment.id), body: comment.body || '', createdDate: comment.created_at || '' }))
      .sort((a, b) => a.id - b.id);
  }

  public async createDashboardComment(dashboard: DashboardRef, body: string): Promise<number> {
    const response = await this.createIssueComment(dashboard.id, body);
    return Number(response.data.id);
  }

  public async deleteDashboardComment(_dashboard: DashboardRef, commentId: number): Promise<boolean> {
    try {
      await this.api.delete<any>(`${this.repoPath()}/issues/comments/${commentId}`);
      return true;
    } catch (e) {
      if ((e as any)?.status === 404) {
        return false;
      }
      throw e;
    }
  }

  public async closeDashboard(dashboard: DashboardRef): Promise<void> {
    await this.api.patch<any>(`${this.repoPath()}/issues/${dashboard.id}`, { state: 'closed' });
  }

  public async closePullRequest(pullRequestNumber: number): Promise<boolean> {
    if (!this.repoOwner || !this.repoName) {
      return false;
    }
    try {
      await this.api.patch<any>(`${this.repoPath()}/pulls/${pullRequestNumber}`, { state: 'closed' });
      return true;
    } catch (e: any) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('gitProviderClosePullRequestFailed', { number: pullRequestNumber, message: e?.message || e })));
      return false;
    }
  }

  public async listPullRequests(
    filters: { status?: string; targetBranch?: string; minDate?: Date; minDateOn?: 'created' | 'merged' } = {},
  ): Promise<CommonPullRequestInfo[] | null> {
    if (!this.api || !this.repoOwner || !this.repoName) {
      return null;
    }
    const state = filters.status === "merged" || filters.status === "closed" ? "closed" : filters.status === "open" ? "open" : "all";
    const allPrs: CommonPullRequestInfo[] = [];
    let page = 1;
    const maxPages = 10; // Safety limit

    try {
      while (page <= maxPages) {
        const params: any = {
          state,
          sort: "updated",
          direction: "desc",
          per_page: 100,
          page,
        };
        if (filters.targetBranch) {
          params.base = filters.targetBranch;
        }
        const prs = await this.listPulls(params);
        if (prs.length === 0) break;

        for (const pr of prs) {
          // Filter merged-only when requested
          if (filters.status === "merged" && !pr.merged_at) continue;
          // Filter by minDate on creation, or on merge (closed_at for a closed one never merged)
          const minDateField = filters.minDateOn === "merged" ? (pr.merged_at || pr.closed_at || pr.updated_at) : pr.created_at;
          if (filters.minDate && new Date(minDateField) < filters.minDate) continue;

          allPrs.push(this.completePullRequestInfo(pr));
        }

        // Stop if we have gone past the date window
        const lastPr = prs[prs.length - 1];
        if (filters.minDate && new Date(lastPr.updated_at) < filters.minDate) break;
        if (prs.length < 100) break;
        page++;
      }
    } catch (e: any) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('githubErrorListingPullRequests', { message: e?.message || e })));
      return null;
    }

    return allPrs;
  }

  public async listPullRequestsInBranchSinceLastMerge(
    currentBranchName: string,
    targetBranchName: string,
    childBranchesNames: string[],
  ): Promise<CommonPullRequestInfo[]> {
    if (!this.api || !this.repoOwner || !this.repoName) {
      return [];
    }

    try {
      // Step 1: Find the last merged PR from currentBranch to targetBranch
      const mergedPRs = await this.listPulls({
        state: "closed",
        head: `${this.repoOwner}:${currentBranchName}`,
        base: targetBranchName,
        sort: "updated",
        direction: "desc",
        per_page: 1,
      });
      uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubFindingLastMergedPr', { sourceBranch: currentBranchName, targetBranch: targetBranchName })));

      const lastMergeToTarget = mergedPRs.find((pr) => pr.merged_at);

      // Step 2: Get commits since last merge
      const compareOptions: any = {
        owner: this.repoOwner,
        repo: this.repoName,
        base: lastMergeToTarget
          ? lastMergeToTarget.merge_commit_sha!
          : targetBranchName,
        head: currentBranchName,
        per_page: 1000,
      };

      const comparison = await this.compareCommits(compareOptions.base, compareOptions.head);
      uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubComparingCommits', { base: compareOptions.base, head: compareOptions.head })));

      if (!comparison.commits || comparison.commits.length === 0) {
        return [];
      }

      const commitSHAs = new Set<string>(comparison.commits.map((c) => c.sha));

      // Step 3-6: Match merged PRs targeting currentBranch and child branches against those commits
      const allBranches = [currentBranchName, ...childBranchesNames];
      return await this.collectMergedPrsForCommits(allBranches, commitSHAs);
    } catch (err) {
      uxLog(
        "warning",
        this,
        c.yellow('[GitHub Integration] ' + t('githubErrorListingPrsSinceLastMerge', { message: String(err), stack: err instanceof Error ? err.stack : "" })),
      );
      return [];
    }
  }

  // List the Pull Requests included in a specific "go live" merge commit (e.g. the merge
  // of preprod into main). Bounds the range by the merge commit's first parent so hotfixes
  // merged to the target branch at other times are excluded.
  public async listPullRequestsInGoLive(
    branchName: string,
    childBranchesNames: string[],
    mergeCommitId: string,
  ): Promise<CommonPullRequestInfo[]> {
    if (!this.api || !this.repoOwner || !this.repoName || !mergeCommitId) {
      return [];
    }
    try {
      // Step 1: Resolve the merge commit's first parent (the mainline before the go live)
      const { data: mergeCommit } = await this.api.get<any>(`${this.repoPath()}/commits/${encodeURIComponent(mergeCommitId)}`);
      const firstParent = mergeCommit?.parents?.[0]?.sha;
      if (!firstParent) {
        return [];
      }

      // Step 2: Commits introduced by the go live
      const comparison = await this.compareCommits(firstParent, mergeCommitId);
      const commitSHAs = new Set<string>((comparison.commits || []).map((c) => c.sha));
      commitSHAs.add(mergeCommitId);

      // Step 3-6: Match merged PRs targeting branchName and child branches against those commits
      const allBranches = [branchName, ...childBranchesNames];
      return await this.collectMergedPrsForCommits(allBranches, commitSHAs);
    } catch (err) {
      uxLog(
        "warning",
        this,
        c.yellow('[GitHub Integration] ' + t('githubErrorListingPrsSinceLastMerge', { message: String(err), stack: err instanceof Error ? err.stack : "" })),
      );
      return [];
    }
  }

  public async getPullRequestById(prNumber: number): Promise<CommonPullRequestInfo | null> {
    if (!this.api || !this.repoOwner || !this.repoName) {
      return null;
    }
    try {
      const { data } = await this.api.get<any>(`${this.repoPath()}/pulls/${prNumber}`);
      return data ? this.completePullRequestInfo(data) : null;
    } catch (err) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('gitProviderPrByIdNotFound', { id: prNumber, message: String(err) })));
      return null;
    }
  }

  public async listPullRequestCommits(prNumber: number): Promise<PullRequestCommitInfo[] | null> {
    if (!this.api || !this.repoOwner || !this.repoName) {
      return null;
    }
    try {
      // GitHub keeps the commits of a squashed Pull Request, but this listing stops at 250
      const commits = await this.api.paginate<any>(`${this.repoPath()}/pulls/${prNumber}/commits`);
      if ((commits || []).length >= GithubProvider.PULL_REQUEST_COMMITS_LIST_LIMIT) {
        const complete = await this.listPullRequestCommitsByCompare(prNumber);
        if (complete && complete.length > commits.length) {
          return complete.map((commit: any) => this.toPullRequestCommitInfo(commit));
        }
        uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('gitProviderPullRequestCommitsTruncated', { number: prNumber, count: commits.length })));
      }
      return (commits || []).map((commit: any) => this.toPullRequestCommitInfo(commit));
    } catch (err) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('gitProviderPullRequestCommitsNotListed', { number: prNumber, message: String(err) })));
      return null;
    }
  }

  // Shared tail: fetch merged PRs targeting each branch, keep those whose merge commit
  // is part of commitSHAs, dedupe by PR number and convert to the common shape.
  private async collectMergedPrsForCommits(
    allBranches: string[],
    commitSHAs: Set<string>,
  ): Promise<CommonPullRequestInfo[]> {
    // Adaptive batches of the GitHub ladder, shrunk only when the provider throttles
    const prResults = await mapInAdaptiveBatchesSettled(allBranches, async (branchName) => {
      const prs = await this.listPulls({
        state: "closed",
        base: branchName,
        per_page: 1000,
      });
      uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubFetchingMergedPrs', { branchName })));
      return prs.filter((pr) => pr.merged_at);
    }, {
      sizes: PROVIDER_BATCH_PROFILES.github,
      onError: (err, branchName) => uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('githubErrorFetchingMergedPrs', { branchName, message: String(err) }))),
    });
    const allMergedPRs: any[] = prResults.flatMap((prs) => prs || []);

    // Keep PRs whose merge commit is in our commit list
    const relevantPRs = allMergedPRs.filter((pr) => pr.merge_commit_sha && commitSHAs.has(pr.merge_commit_sha));

    // Remove duplicates by PR number
    const uniquePRsMap = new Map();
    for (const pr of relevantPRs) {
      if (!uniquePRsMap.has(pr.number)) {
        uniquePRsMap.set(pr.number, pr);
      }
    }
    return Array.from(uniquePRsMap.values()).map((pr) => this.completePullRequestInfo(pr));
  }

  // Upgrade a GitHub login (GITHUB_ACTOR) to the account's full name and public email, so
  // notifications can name the person who triggered the run rather than showing a bare handle.
  // Most accounts hide their email, in which case only the name is returned.
  public async resolveUserIdentity(login: string): Promise<{ name: string | null; email: string | null } | null> {
    const { data } = await this.api.get<any>(`/users/${encodeURIComponent(login)}`);
    return { name: data?.name || null, email: data?.email || null };
  }

  private completePullRequestInfo(prData: any): CommonPullRequestInfo {
    const prInfo: CommonPullRequestInfo = {
      idNumber: prData?.number || 0,
      idStr: String(prData.number || ""),
      sourceBranch: (prData?.head?.ref || "").replace("refs/heads/", ""),
      targetBranch: (prData?.base?.ref || "").replace("refs/heads/", ""),
      title: prData?.title || "",
      description: prData?.body || "",
      authorName: prData?.user?.login || "",
      webUrl: prData?.html_url || "",
      createdDate: prData?.created_at || undefined,
      mergedDate: prData?.merged_at || undefined,
      mergeCommitSha: prData?.merge_commit_sha || undefined,
      isDraft: prData?.draft === true,
      providerInfo: prData,
      customBehaviors: {}
    }
    return this.completeWithCustomBehaviors(prInfo);
  }

  public async createPullRequest(request: CreatePullRequestRequest): Promise<CreatePullRequestResult> {
    if (!this.repoOwner || !this.repoName) {
      uxLog("warning", this, c.yellow('[GitHub Integration] ' + t('githubCannotCreatePrMissingRepoInfo')));
      return { created: false, pullRequestUrl: null, providerResult: { error: "Missing repo owner or name" } };
    }
    uxLog("log", this, c.grey('[GitHub Integration] ' + t('githubCreatingPullRequest', { source: request.sourceBranch, target: request.targetBranch })));
    const result = await this.api.post<any>(`${this.repoPath()}/pulls`, {
      title: request.title,
      body: request.body,
      head: request.sourceBranch,
      base: request.targetBranch,
    });
    return {
      created: result.data.number > 0,
      pullRequestUrl: result.data.html_url || null,
      providerResult: result,
    };
  }

  public async findOpenPullRequest(sourceBranch: string, targetBranch: string): Promise<{ pullRequestUrl: string; id: any } | null> {
    if (!this.repoOwner || !this.repoName) return null;
    const prs = await this.listPulls({
      state: "open",
      head: `${this.repoOwner}:${sourceBranch}`,
      base: targetBranch,
    });
    const pr = prs?.[0];
    if (!pr) return null;
    return { pullRequestUrl: pr.html_url, id: pr.number };
  }

  public async updatePullRequestDescription(id: any, title: string, body: string): Promise<void> {
    if (!this.repoOwner || !this.repoName) return;
    await this.api.patch<any>(`${this.repoPath()}/pulls/${id}`, { title, body });
  }

  public async getPullRequestCommentByMarker(marker: string, prNumber?: number): Promise<string | null> {
    const issueNumber = prNumber || this.prNumber;
    if (!issueNumber) return null;
    // Paginated like the upsert: a marker comment sitting past the first page must be found, or the
    // upsert rewrites it from an empty state
    const comments = await this.api.paginate<any>(`${this.repoPath(this.repoOwner || '', this.repoName || '')}/issues/${issueNumber}/comments`, {
      params: { per_page: 100 },
    });
    for (const comment of comments) {
      if (comment?.body?.includes(marker)) {
        return comment.body;
      }
    }
    return null;
  }

  public async upsertPullRequestCommentByMarker(marker: string, body: string, prNumber?: number): Promise<boolean> {
    body = this.enforceHardCommentLimit(body);
    const issueNumber = prNumber || this.prNumber;
    if (!issueNumber) return false;
    // Paginated like the read side: a Pull Request carrying more comments than one page would get
    // a second marker comment at every run, each one notifying the participants again
    const comments = await this.api.paginate<any>(`${this.repoPath(this.repoOwner || '', this.repoName || '')}/issues/${issueNumber}/comments`, {
      params: { per_page: 100 },
    });
    let existingId: number | null = null;
    for (const comment of comments) {
      if (comment?.body?.includes(marker)) {
        existingId = comment.id;
        break;
      }
    }
    if (existingId) {
      await this.updateIssueComment(existingId, body);
      uxLog("log", this, c.grey(`[GitHub] Updated Deployment Actions comment on PR #${issueNumber}`));
    } else {
      await this.createIssueComment(issueNumber, body);
      uxLog("log", this, c.grey(`[GitHub] Created Deployment Actions comment on PR #${issueNumber}`));
    }
    return true;
  }

  public async listPullRequestCommentsByMarker(marker: string, prNumber?: number): Promise<PullRequestCommentRef[]> {
    const issueNumber = prNumber || this.prNumber;
    if (!issueNumber) return [];
    // Paginate: a long-lived PR can carry more comments than a single page,
    // and a ticked checkbox in a later comment must not be missed
    const comments = await this.api.paginate<any>(`${this.repoPath(this.repoOwner || '', this.repoName || '')}/issues/${issueNumber}/comments`, {
      params: { per_page: 100 },
    });
    const results: PullRequestCommentRef[] = [];
    for (const comment of comments) {
      if (comment?.body?.includes(marker)) {
        results.push({ prNumber: issueNumber, ref: comment.id, body: comment.body, url: comment.html_url || '', updatedAt: comment.updated_at || comment.created_at || '' });
      }
    }
    return results;
  }

  public supportsJobArtifacts(): boolean {
    return true;
  }

  public async listJobArtifacts(jobUrl: string): Promise<JobArtifactsListing> {
    const run = this.parseOwnRunUrl(jobUrl);
    const jobKey = `github-run-${run.runId}`;
    let found: any[] = [];
    try {
      const response = await this.api.get<any>(`${this.repoPath(run.owner, run.repo)}/actions/runs/${run.runId}/artifacts`, { params: { per_page: 100 } });
      found = Array.isArray(response.data?.artifacts) ? response.data.artifacts : [];
    } catch (e) {
      // A run deleted by the retention policy of the repository answers 404
      if ((e as any)?.status === 404) {
        return { status: 'expired', jobKey, artifacts: [] };
      }
      throw e;
    }
    const artifacts: JobArtifact[] = found.map((artifact) => ({
      id: String(artifact.id),
      name: artifact.name || String(artifact.id),
      sizeBytes: artifact.size_in_bytes || 0,
      expired: artifact.expired === true,
      updatedAt: artifact.updated_at || artifact.created_at || '',
    }));
    if (artifacts.length === 0) {
      return { status: 'none', jobKey, artifacts };
    }
    return { status: artifacts.every((artifact) => artifact.expired) ? 'expired' : 'success', jobKey, artifacts };
  }

  public async downloadJobArtifact(jobUrl: string, artifact: JobArtifact, targetZipFile: string): Promise<void> {
    const run = this.parseOwnRunUrl(jobUrl);
    await this.api.downloadToFile(`${this.repoPath(run.owner, run.repo)}/actions/artifacts/${encodeURIComponent(artifact.id)}/zip`, targetZipFile);
  }

  public async updatePullRequestCommentByRef(commentRef: PullRequestCommentRef, body: string): Promise<void> {
    body = this.enforceHardCommentLimit(body);
    if (!commentRef?.ref) return;
    await this.updateIssueComment(commentRef.ref, body);
    uxLog("log", this, c.grey('[GitHub] ' + t('updatedPullRequestComment', { pr: commentRef.prNumber })));
  }

  // A workflow run is what GitHub lists, and the sfdx-hardis workflows hold one job each: the name
  // of the workflow says what the run does
  public async listCiRuns(filters: CiRunFilters): Promise<CommonCiRun[]> {
    const candidates: CiRunCandidate[] = [];
    if (filters.kinds.includes('deployment')) {
      for (const branch of filters.branches) {
        const runs = await this.listWorkflowRunsSince({ branch, event: 'push' }, filters.minDate);
        candidates.push(...this.toCiRunCandidates(runs, 'push'));
      }
    }
    if (filters.kinds.includes('validation')) {
      const runs = await this.listWorkflowRunsSince({ event: 'pull_request' }, filters.minDate);
      candidates.push(...this.toCiRunCandidates(runs, 'pullRequest'));
    }
    const selected = selectCiRuns(candidates, filters.kinds);
    // The run does not say when a runner picked it, its jobs do: one more call per deployment
    await mapInAdaptiveBatchesSettled(selected.filter((run) => run.kind === 'deployment'), async (run) => {
      run.startedAt = (await this.getRunJobsStartDate(run.id)) || run.startedAt;
    }, { sizes: PROVIDER_BATCH_PROFILES.github });
    return selected;
  }

  // GET /repos/{owner}/{repo}/actions/runs, completed runs created since minDate. The listing stops
  // at 1,000 results for one query: the window is then asked again up to the oldest run received
  private async listWorkflowRunsSince(params: Record<string, any>, minDate: Date): Promise<any[]> {
    const maxResultsPerQuery = 1000;
    const runsById = new Map<number, any>();
    const from = minDate.toISOString();
    let until: string | null = null;
    for (; ;) {
      const created: string = until ? `${from}..${until}` : `>=${from}`;
      const windowRuns: any[] = [];
      for (let page = 1; windowRuns.length < maxResultsPerQuery; page++) {
        const response = await this.api.get<any>(`${this.repoPath()}/actions/runs`, {
          params: { ...params, status: 'completed', created, per_page: 100, page },
        });
        const pageRuns: any[] = Array.isArray(response.data?.workflow_runs) ? response.data.workflow_runs : [];
        windowRuns.push(...pageRuns);
        if (pageRuns.length < 100) {
          break;
        }
      }
      const sizeBefore = runsById.size;
      for (const run of windowRuns) {
        runsById.set(run.id, run);
      }
      const oldest = windowRuns.map((run) => String(run.created_at || '')).filter(Boolean).sort()[0];
      // Nothing new means the whole window holds the same second: stop instead of asking it forever
      if (windowRuns.length < maxResultsPerQuery || !oldest || runsById.size === sizeBefore) {
        break;
      }
      until = oldest;
    }
    return [...runsById.values()];
  }

  private toCiRunCandidates(runs: any[], trigger: 'push' | 'pullRequest'): CiRunCandidate[] {
    const candidates: CiRunCandidate[] = [];
    for (const run of runs) {
      const status = GithubProvider.toCiRunStatus(run.conclusion);
      if (!status) {
        continue;
      }
      // Empty once the Pull Request is closed, and on a Pull Request coming from a fork: the caller
      // then finds it from the branch of the run
      const pullRequest = trigger === 'pullRequest' ? run.pull_requests?.[0] : null;
      candidates.push({
        id: String(run.id),
        name: run.name || run.display_title || '',
        trigger,
        branch: trigger === 'push' ? run.head_branch || '' : pullRequest?.base?.ref || '',
        ...(trigger === 'pullRequest' ? { pullRequestId: pullRequest?.number ? String(pullRequest.number) : '', sourceBranch: run.head_branch || '' } : {}),
        status,
        queuedAt: run.created_at || '',
        startedAt: run.run_started_at || run.created_at || '',
        finishedAt: run.updated_at || '',
        commitSha: run.head_sha || '',
        triggeredBy: run.triggering_actor?.login || run.actor?.login || '',
        webUrl: run.html_url || '',
      });
    }
    return candidates;
  }

  // Skipped, neutral and action_required runs deployed nothing and failed nothing
  private static toCiRunStatus(conclusion: string | null | undefined): CiRunStatus | null {
    if (conclusion === 'success') {
      return 'succeeded';
    }
    if (conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'startup_failure') {
      return 'failed';
    }
    if (conclusion === 'cancelled') {
      return 'canceled';
    }
    return null;
  }

  // When the first job of a run started, null when none did
  private async getRunJobsStartDate(runId: string): Promise<string | null> {
    const response = await this.api.get<any>(`${this.repoPath()}/actions/runs/${encodeURIComponent(runId)}/jobs`, { params: { per_page: 100 } });
    const starts = (Array.isArray(response.data?.jobs) ? response.data.jobs : [])
      .map((job: any) => String(job.started_at || ''))
      .filter(Boolean)
      .sort();
    return starts[0] || null;
  }

  public supportsVersionTags(): boolean {
    return true;
  }

  // An annotated tag is a tag object, then a ref pointing to it: POST /git/tags, then POST /git/refs.
  // The ref is what fails (422 "Reference already exists") when another job took the name first
  public async createAnnotatedTag(request: CreateVersionTagRequest): Promise<CreateVersionTagResult> {
    const tagObject = await this.api.post<any>(`${this.repoPath()}/git/tags`, {
      tag: request.name,
      message: request.message,
      object: request.commitSha,
      type: "commit",
    });
    try {
      await this.api.post<any>(`${this.repoPath()}/git/refs`, { ref: `refs/tags/${request.name}`, sha: tagObject.data?.sha });
    } catch (e: any) {
      if (e?.status === 422 && /already exists/i.test(String(e?.message || ""))) {
        return { created: false, alreadyExists: true, url: this.getTagUrl(request.name) };
      }
      throw e;
    }
    return { created: true, alreadyExists: false, url: this.getTagUrl(request.name) };
  }

  public supportsReleases(): boolean {
    return true;
  }

  // The body of a GitHub Release holds 125,000 characters at most. A release candidate is a
  // pre-release, never marked as the latest Release: the Latest badge stays on the production version
  public async createRelease(request: CreateReleaseRequest): Promise<CreateReleaseResult> {
    const maxBodyLength = 125000;
    const body = request.bodyMarkdown.length > maxBodyLength
      ? request.bodyMarkdown.substring(0, maxBodyLength - 200) + "\n\n_The release notes were shortened: the complete version is attached._"
      : request.bodyMarkdown;
    const prerelease = request.prerelease === true;
    const release = await this.api.post<any>(`${this.repoPath()}/releases`, {
      tag_name: request.tagName,
      name: request.title,
      body,
      draft: false,
      prerelease,
      ...(prerelease ? { make_latest: "false" } : {}),
    });
    const assetsNotAttached: string[] = [];
    for (const asset of request.assets) {
      try {
        await this.api.uploadReleaseAsset(release.data?.upload_url || "", asset.file, asset.name, asset.contentType);
      } catch (e: any) {
        uxLog("other", this, `[GitHub Integration] Asset ${asset.name} not attached to Release ${request.tagName}: ${e?.message || e}`);
        assetsNotAttached.push(asset.name);
      }
    }
    return { url: release.data?.html_url || this.getReleaseUrl(request.tagName), assetsNotAttached };
  }

  // GET /repos/{owner}/{repo}/releases/tags/{tag}: 404 when the tag has no Release
  public async releaseExists(tagName: string): Promise<boolean | null> {
    try {
      await this.api.get<any>(`${this.repoPath()}/releases/tags/${encodeURIComponent(tagName)}`);
      return true;
    } catch (e: any) {
      return e?.status === 404 ? false : null;
    }
  }

  public getTagUrl(tagName: string): string | null {
    return this.repoWebUrl() ? `${this.repoWebUrl()}/tree/${encodeURIComponent(tagName)}` : null;
  }

  public getReleaseUrl(tagName: string): string | null {
    return this.repoWebUrl() ? `${this.repoWebUrl()}/releases/tag/${encodeURIComponent(tagName)}` : null;
  }

  public getCompareUrl(fromRef: string, toRef: string): string | null {
    return this.repoWebUrl() ? `${this.repoWebUrl()}/compare/${encodeURIComponent(fromRef)}...${encodeURIComponent(toRef)}` : null;
  }

  private repoWebUrl(): string | null {
    const serverUrl = (this.serverUrl || process.env.GITHUB_SERVER_URL || GITHUB_DEFAULT_SERVER_URL).replace(/\/$/, "");
    return this.repoOwner && this.repoName ? `${serverUrl}/${this.repoOwner}/${this.repoName}` : null;
  }

  // The run a job URL points to, refused when it is not a run of this repository
  private parseOwnRunUrl(jobUrl: string): { owner: string; repo: string; runId: number } {
    const run = parseGithubRunUrl(jobUrl);
    const sameServer = !this.serverUrl || run?.serverUrl.toLowerCase() === this.serverUrl.replace(/\/$/, "").toLowerCase();
    if (!run || !sameServer || run.owner.toLowerCase() !== (this.repoOwner || "").toLowerCase() || run.repo.toLowerCase() !== (this.repoName || "").toLowerCase()) {
      throw new SfError(t('jobArtifactsUrlNotRecognized', { jobUrl }));
    }
    return { owner: run.owner, repo: run.repo, runId: run.runId };
  }
}
