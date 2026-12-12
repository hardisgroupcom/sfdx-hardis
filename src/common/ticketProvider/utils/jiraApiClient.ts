// Minimal JIRA REST client covering only the calls of the JIRA ticket provider, so jira.js is not a
// dependency. Built on the shared httpUtils requests (proxy support, errors carrying `status` and
// `response.data`).
//
// It keeps the shape of the jira.js 5 clients the provider was written for: the same namespaces, method
// names and parameters, the same requests (REST API v3 on Jira Cloud, v2 on Jira Server / Data Center),
// and the JSON answered by JIRA returned as is.
import { httpDelete, httpGet, httpPost, httpPut } from '../../utils/httpUtils.js';

export type JiraApiVersion = 2 | 3;

export type JiraParams = Record<string, any>;

export interface JiraRequest {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  params?: JiraParams;
  data?: any;
}

// The query parameters and body fields each call sends, as jira.js 5 did
const ISSUE_QUERY = ['fields', 'fieldsByKeys', 'expand', 'properties', 'updateHistory', 'failFast'];
const EDIT_QUERY = ['notifyUsers', 'overrideScreenSecurity', 'overrideEditableFlag', 'returnIssue', 'expand'];
const EDIT_BODY = ['fields', 'historyMetadata', 'properties', 'transition', 'update'];
const TRANSITIONS_QUERY = ['expand', 'transitionId', 'skipRemoteOnlyCondition', 'includeUnavailableTransitions', 'sortByOpsBarAndStatus'];
const COMMENTS_QUERY = ['startAt', 'maxResults', 'orderBy', 'expand'];
const COMMENT_FIELDS = ['author', 'created', 'id', 'jsdAuthorCanSeeRequest', 'jsdPublic', 'parentId', 'properties', 'renderedBody', 'self', 'updateAuthor', 'updated', 'visibility'];
const SEARCH_BODY = ['expand', 'fields', 'fieldsByKeys', 'jql', 'maxResults', 'properties', 'startAt', 'validateQuery'];
const ENHANCED_SEARCH_BODY = ['expand', 'fields', 'fieldsByKeys', 'jql', 'maxResults', 'nextPageToken', 'properties', 'reconcileIssues'];
const PROJECT_SEARCH_QUERY = ['startAt', 'maxResults', 'orderBy', 'id', 'keys', 'query', 'typeKey', 'categoryId', 'action', 'expand', 'status', 'properties', 'propertyQuery'];
const VERSION_FIELDS = [
  'approvers', 'archived', 'description', 'driver', 'expand', 'id', 'issuesStatusForFixVersion', 'moveUnfixedIssuesTo', 'name', 'operations',
  'overdue', 'projectId', 'releaseDate', 'released', 'self', 'startDate', 'userReleaseDate', 'userStartDate',
];
const VERSION_UPDATE_FIELDS = ['approvers', 'driver', 'expand', 'description', 'name', 'archived', 'released', 'startDate', 'releaseDate', 'projectId', 'moveUnfixedIssuesTo'];

export class JiraApiClient {
  public readonly issues = {
    getIssue: (params: JiraParams) => this.get(`/issue/${params.issueIdOrKey}`, pick(params, ISSUE_QUERY)),
    editIssue: (params: JiraParams) => this.send('PUT', `/issue/${params.issueIdOrKey}`, pick(params, EDIT_BODY), pick(params, EDIT_QUERY)),
    getTransitions: (params: JiraParams) => this.get(`/issue/${params.issueIdOrKey}/transitions`, pick(params, TRANSITIONS_QUERY)),
    doTransition: (params: JiraParams) => this.send('POST', `/issue/${params.issueIdOrKey}/transitions`, pick(params, EDIT_BODY)),
  };

  public readonly issueComments = {
    getComments: (params: JiraParams) => this.get(`/issue/${params.issueIdOrKey}/comment`, pick(params, COMMENTS_QUERY)),
    // body: an Atlassian document on Jira Cloud, wiki markup on Jira Server / Data Center
    addComment: (params: JiraParams) =>
      this.send('POST', `/issue/${params.issueIdOrKey}/comment`, { ...pick(params, COMMENT_FIELDS), body: this.commentBody(params.body) }, pick(params, ['expand'])),
    updateComment: (params: JiraParams) =>
      this.send(
        'PUT',
        `/issue/${params.issueIdOrKey}/comment/${params.id}`,
        { body: this.commentBody(params.body), ...pick(params, ['visibility', 'properties']) },
        pick(params, ['notifyUsers', 'overrideEditableFlag', 'expand'])
      ),
  };

  public readonly issueSearch = {
    // Jira Server / Data Center: the search paged by startAt
    searchForIssuesUsingJqlPost: (params: JiraParams) => this.send('POST', '/search', pick(params, SEARCH_BODY)),
    // Jira Cloud: the search paged by nextPageToken
    searchForIssuesUsingJqlEnhancedSearchPost: (params: JiraParams) => this.send('POST', '/search/jql', pick(params, ENHANCED_SEARCH_BODY)),
  };

  public readonly myself = {
    getCurrentUser: (params: JiraParams = {}) => this.get('/myself', pick(params, ['expand'])),
  };

  public readonly projects = {
    // Jira Server / Data Center only: every visible project at once (Jira Cloud removed it)
    getAllProjects: () => this.get('/project'),
    getProject: (params: JiraParams) => this.get(`/project/${params.projectIdOrKey}`, pick(params, ['expand', 'properties'])),
    getAllStatuses: (params: JiraParams) => this.get(`/project/${params.projectIdOrKey}/statuses`),
    searchProjects: (params: JiraParams = {}) => this.get('/project/search', pick(params, PROJECT_SEARCH_QUERY)),
  };

  public readonly projectVersions = {
    getProjectVersions: (params: JiraParams) => this.get(`/project/${params.projectIdOrKey}/versions`, pick(params, ['expand'])),
    createVersion: (params: JiraParams) => this.send('POST', '/version', pick(params, VERSION_FIELDS)),
    updateVersion: (params: JiraParams) => this.send('PUT', `/version/${params.id}`, pick(params, VERSION_UPDATE_FIELDS)),
  };

  /**
   * host: the JIRA base URL, context path included (https://acme.atlassian.net, https://jira.acme.com/jira),
   * or the Atlassian API gateway URL of a cloud id.
   * apiVersion: 3 on Jira Cloud (Atlassian documents), 2 on Jira Server / Data Center (wiki markup).
   * authorization: the value of the Authorization header.
   */
  constructor(
    private readonly host: string,
    public readonly apiVersion: JiraApiVersion,
    private readonly authorization: string
  ) {
    // Same check jira.js made when the client was built: a malformed host fails here, not at the first call
    new URL(host);
  }

  /** A raw call, for the endpoints the methods above do not cover. url starts with /rest/ */
  public async sendRequest<T = any>(request: JiraRequest): Promise<T> {
    const url = this.host.replace(/\/+$/, '') + request.url + buildQueryString(request.params || {});
    const config = { headers: { Authorization: this.authorization, Accept: 'application/json, text/plain, */*' } };
    const method = request.method || 'GET';
    const response =
      method === 'GET'
        ? await httpGet<T>(url, config)
        : method === 'DELETE'
          ? await httpDelete<T>(url, config)
          : method === 'POST'
            ? await httpPost<T>(url, request.data, config)
            : await httpPut<T>(url, request.data, config);
    return response.data;
  }

  private get(path: string, params: JiraParams = {}): Promise<any> {
    return this.sendRequest({ url: `/rest/api/${this.apiVersion}${path}`, method: 'GET', params });
  }

  private send(method: 'POST' | 'PUT', path: string, data: any, params: JiraParams = {}): Promise<any> {
    return this.sendRequest({ url: `/rest/api/${this.apiVersion}${path}`, method, params, data });
  }

  // REST API v3 only takes Atlassian documents: a plain text becomes one paragraph, as jira.js 5 did
  private commentBody(body: any): any {
    if (this.apiVersion === 3 && typeof body === 'string') {
      return { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: body }] }] };
    }
    return body;
  }
}

function pick(params: JiraParams, keys: string[]): JiraParams {
  const picked: JiraParams = {};
  for (const key of keys) {
    if (params[key] !== undefined) {
      picked[key] = params[key];
    }
  }
  return picked;
}

// Query string as jira.js 5 built it: null and undefined skipped, arrays joined by commas, objects as
// JSON, and `:`, `$`, `,`, `[` and `]` left readable, spaces as `+`
function buildQueryString(params: JiraParams): string {
  const parts: string[] = [];
  for (const [key, rawValue] of Object.entries(params)) {
    if (rawValue === null || rawValue === undefined) {
      continue;
    }
    let value = rawValue;
    if (Array.isArray(value)) {
      value = value.join(',');
    }
    if (value instanceof Date) {
      value = value.toISOString();
    } else if (typeof value === 'object') {
      value = JSON.stringify(value);
    }
    parts.push(`${encodeQueryPart(key)}=${encodeQueryPart(String(value))}`);
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

function encodeQueryPart(value: string): string {
  return encodeURIComponent(value)
    .replace(/%3A/gi, ':')
    .replace(/%24/g, '$')
    .replace(/%2C/gi, ',')
    .replace(/%20/g, '+')
    .replace(/%5B/gi, '[')
    .replace(/%5D/gi, ']');
}
