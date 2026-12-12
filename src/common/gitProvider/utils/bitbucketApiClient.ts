// Minimal Bitbucket Cloud REST client covering only the calls of the Bitbucket git provider, so the
// `bitbucket` package (and the node-fetch v2 it ships) is not a dependency. Built on the shared httpUtils
// requests (proxy support).
//
// It keeps the shape of the `bitbucket` package the provider was written for: the same namespaces and
// method names, parameters named as in the Bitbucket API (path parameters, query parameters, `_body`),
// responses `{ data, headers, status, url }`, and errors carrying `status` and the parsed `error` body.
import { HttpError, httpDelete, httpGet, httpPost, httpPut } from '../../utils/httpUtils.js';

export const BITBUCKET_API_URL = 'https://api.bitbucket.org/2.0';

// The fields of a Bitbucket pull request that the provider reads
export interface BitbucketPullRequest {
  id?: number;
  title?: string;
  description?: string;
  state?: 'OPEN' | 'MERGED' | 'DECLINED' | 'SUPERSEDED' | string;
  draft?: boolean;
  created_on?: string;
  updated_on?: string;
  source?: { branch?: { name?: string } };
  destination?: { branch?: { name?: string } };
  rendered?: { title?: { raw?: string; html?: string }; description?: { raw?: string; html?: string } };
  links?: { html?: { href?: string } };
  author?: { display_name?: string };
  merge_commit?: { hash?: string };
  [key: string]: any;
}

export interface BitbucketResponse<T = any> {
  data: T;
  headers: Record<string, string>;
  status: number;
  url: string;
}

// Path parameters, query parameters, and `_body` for the JSON body of a POST or PUT
export type BitbucketParams = Record<string, any>;

// Same fields as the HTTPError of the `bitbucket` package: message (the HTTP status text), status, error
// (the parsed response body), headers and request
export class BitbucketApiError extends Error {
  public status: number;
  public error: any;
  public headers: Record<string, string>;
  public request: { method: string; url: string };

  constructor(message: string, status: number, details: { error?: any; headers?: Record<string, string>; request: { method: string; url: string } }) {
    super(message);
    this.name = 'BitbucketApiError';
    this.status = status;
    this.error = details.error;
    this.headers = details.headers || {};
    this.request = details.request;
  }
}

const REPOSITORY = '/repositories/{workspace}/{repo_slug}';
const PULL_REQUEST = `${REPOSITORY}/pullrequests/{pull_request_id}`;

export class BitbucketApiClient {
  public readonly repositories = {
    get: (params: BitbucketParams) => this.call('GET', REPOSITORY, params),
    getCommit: (params: BitbucketParams) => this.call('GET', `${REPOSITORY}/commit/{commit}`, params),
    listCommits: (params: BitbucketParams) => this.call('GET', `${REPOSITORY}/commits`, params),
    listPullrequestsForCommit: (params: BitbucketParams) => this.call('GET', `${REPOSITORY}/commit/{commit}/pullrequests`, params),
    listPullRequests: (params: BitbucketParams) => this.call('GET', `${REPOSITORY}/pullrequests`, params),
    getPullRequest: (params: BitbucketParams) => this.call<BitbucketPullRequest>('GET', PULL_REQUEST, params),
    createPullRequest: (params: BitbucketParams) => this.call<BitbucketPullRequest>('POST', `${REPOSITORY}/pullrequests`, params),
    updatePullRequest: (params: BitbucketParams) => this.call<BitbucketPullRequest>('PUT', PULL_REQUEST, params),
    declinePullRequest: (params: BitbucketParams) => this.call('POST', `${PULL_REQUEST}/decline`, params),
    listPullRequestCommits: (params: BitbucketParams) => this.call('GET', `${PULL_REQUEST}/commits`, params),
    listPullRequestComments: (params: BitbucketParams) => this.call('GET', `${PULL_REQUEST}/comments`, params),
    createPullRequestComment: (params: BitbucketParams) => this.call('POST', `${PULL_REQUEST}/comments`, params),
    updatePullRequestComment: (params: BitbucketParams) => this.call('PUT', `${PULL_REQUEST}/comments/{comment_id}`, params),
    deletePullRequestComment: (params: BitbucketParams) => this.call('DELETE', `${PULL_REQUEST}/comments/{comment_id}`, params),
    listPipelines: (params: BitbucketParams) => this.call('GET', `${REPOSITORY}/pipelines`, params),
    listPipelineSteps: (params: BitbucketParams) => this.call('GET', `${REPOSITORY}/pipelines/{pipeline_uuid}/steps`, params),
    createTag: (params: BitbucketParams) => this.call('POST', `${REPOSITORY}/refs/tags`, params),
  };

  // Aliases the `bitbucket` package offered, under the names the provider calls
  public readonly pullrequests = {
    list: this.repositories.listPullRequests,
    listCommits: this.repositories.listPullRequestCommits,
  };
  public readonly commits = { list: this.repositories.listCommits };
  public readonly pipelines = { list: this.repositories.listPipelines, listSteps: this.repositories.listPipelineSteps };
  public readonly refs = { createTag: this.repositories.createTag };
  public readonly users = {
    get: (params: BitbucketParams) => this.call('GET', '/users/{selected_user}', params),
  };

  // authorization: the value of the Authorization header (Basic for an account API token, Bearer for an access token)
  constructor(private readonly authorization: string) {}

  private async call<T = any>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', route: string, params: BitbucketParams): Promise<BitbucketResponse<T>> {
    const pathKeys = new Set<string>();
    const routeUrl = route.replace(/\{(\w+)\}/g, (_match, key: string) => {
      pathKeys.add(key);
      return encodeURIComponent(String(params[key] ?? ''));
    });
    const { _body: body, ...rest } = params;
    const others = Object.fromEntries(Object.entries(rest).filter(([key]) => !pathKeys.has(key)));
    let url = BITBUCKET_API_URL + routeUrl;
    const headers = { Authorization: this.authorization };
    try {
      let response;
      if (method === 'GET' || method === 'DELETE') {
        url += buildQueryString(others);
        response = method === 'GET' ? await httpGet(url, { headers }) : await httpDelete(url, { headers });
      } else {
        // As the `bitbucket` package did: the JSON body is `_body`, or else the other parameters
        const payload = body !== undefined ? body : Object.keys(others).length > 0 ? others : undefined;
        response = method === 'POST' ? await httpPost(url, payload, { headers }) : await httpPut(url, payload, { headers });
      }
      return { data: (response.data === '' ? undefined : response.data) as T, headers: response.headers, status: response.status, url };
    } catch (e) {
      if (e instanceof HttpError) {
        throw new BitbucketApiError(e.response.statusText || e.message, e.status, { error: e.response.data, headers: e.response.headers, request: { method, url } });
      }
      // A network error: the `bitbucket` package reported it with the status 500
      throw new BitbucketApiError((e as Error).message, 500, { request: { method, url } });
    }
  }
}

// Query string as the `bitbucket` package built it: undefined values skipped, an array repeats its key,
// and the words of `q` (a Bitbucket filter such as `state="OPEN" AND source.branch.name="x"`) joined by `+`
function buildQueryString(params: BitbucketParams): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) {
      continue;
    }
    if (key === 'q') {
      parts.push(`q=${String(value).split(' ').map(encodeURIComponent).join('+')}`);
    } else if (Array.isArray(value)) {
      parts.push(...value.map((item) => `${key}=${encodeURIComponent(item)}`));
    } else {
      parts.push(`${key}=${encodeURIComponent(value)}`);
    }
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}
