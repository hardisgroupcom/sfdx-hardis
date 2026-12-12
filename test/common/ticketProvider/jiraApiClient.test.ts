// The JIRA REST client: the requests it sends and what it returns, as the jira.js 5 clients did.
import { expect } from 'chai';
import { JiraApiClient } from '../../../src/common/ticketProvider/utils/jiraApiClient.js';
import { setFetchForTests } from '../../../src/common/utils/httpUtils.js';

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
}

function recordCalls(response: () => Response): RecordedCall[] {
  const calls: RecordedCall[] = [];
  setFetchForTests(async (url: string, init: any) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    return response();
  });
  return calls;
}

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('JiraApiClient', () => {
  afterEach(() => {
    setFetchForTests(null);
  });

  it('calls REST API v2 under the context path of a Jira Server, with the query string of jira.js 5', async () => {
    const calls = recordCalls(() => jsonResponse({ key: 'ACME-1' }));
    const client = new JiraApiClient('https://jira.acme.com/jira/', 2, 'Bearer pat');
    const issue = await client.issues.getIssue({ issueIdOrKey: 'ACME-1', fields: ['summary', 'status'], expand: 'renderedFields' });
    await client.issueComments.getComments({ issueIdOrKey: 'ACME-1', startAt: 0, maxResults: 100, expand: 'renderedBody' });
    await client.projects.getAllProjects();
    expect(issue).to.deep.equal({ key: 'ACME-1' });
    expect(calls.map((call) => call.url)).to.deep.equal([
      'https://jira.acme.com/jira/rest/api/2/issue/ACME-1?fields=summary,status&expand=renderedFields',
      'https://jira.acme.com/jira/rest/api/2/issue/ACME-1/comment?startAt=0&maxResults=100&expand=renderedBody',
      'https://jira.acme.com/jira/rest/api/2/project',
    ]);
    expect(calls[0].headers.Authorization).to.equal('Bearer pat');
    expect(calls[0].headers.Accept).to.contain('application/json');
  });

  it('calls REST API v3 on Jira Cloud and sends the fields of each body', async () => {
    const calls = recordCalls(() => jsonResponse({ issues: [], nextPageToken: null }));
    const client = new JiraApiClient('https://acme.atlassian.net', 3, 'Basic abc');
    await client.issueSearch.searchForIssuesUsingJqlEnhancedSearchPost({ jql: 'project = ACME', nextPageToken: undefined, maxResults: 50, fields: ['summary'] });
    await client.issues.editIssue({ issueIdOrKey: 'ACME-2', update: { labels: [{ add: 'ready' }] } });
    await client.issues.doTransition({ issueIdOrKey: 'ACME-2', transition: { id: '31' } });
    await client.projectVersions.updateVersion({ id: '10', projectId: 7, released: true, releaseDate: '2026-12-11' });
    expect(calls.map((call) => [call.method, call.url.replace('https://acme.atlassian.net', ''), call.body])).to.deep.equal([
      ['POST', '/rest/api/3/search/jql', { jql: 'project = ACME', maxResults: 50, fields: ['summary'] }],
      ['PUT', '/rest/api/3/issue/ACME-2', { update: { labels: [{ add: 'ready' }] } }],
      ['POST', '/rest/api/3/issue/ACME-2/transitions', { transition: { id: '31' } }],
      ['PUT', '/rest/api/3/version/10', { released: true, releaseDate: '2026-12-11', projectId: 7 }],
    ]);
  });

  it('sends a comment as wiki markup on v2, and a plain text as an Atlassian document on v3', async () => {
    const calls = recordCalls(() => jsonResponse({ id: '5' }));
    const server = new JiraApiClient('https://jira.acme.com', 2, 'Bearer pat');
    const cloud = new JiraApiClient('https://acme.atlassian.net', 3, 'Basic abc');
    await server.issueComments.addComment({ issueIdOrKey: 'ACME-3', body: '*Done*', visibility: { type: 'role', value: 'Developers' } });
    await cloud.issueComments.updateComment({ issueIdOrKey: 'ACME-3', id: '5', body: 'Done' });
    expect(calls[0].body).to.deep.equal({ visibility: { type: 'role', value: 'Developers' }, body: '*Done*' });
    expect(calls[1].url).to.equal('https://acme.atlassian.net/rest/api/3/issue/ACME-3/comment/5');
    expect(calls[1].body).to.deep.equal({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done' }] }] } });
  });

  it('returns the text of an HTML login page, for the provider to detect it', async () => {
    recordCalls(() => new Response('<!DOCTYPE html><html>Log in</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    const client = new JiraApiClient('https://jira.acme.com', 2, 'Bearer pat');
    expect(await client.myself.getCurrentUser()).to.contain('<!DOCTYPE html>');
  });

  it('throws the errors of jira.js 5: status, response data and the status code in the message', async () => {
    recordCalls(() => jsonResponse({ errorMessages: ['Issue does not exist'] }, 404));
    const client = new JiraApiClient('https://jira.acme.com', 2, 'Bearer pat');
    const error: any = await client.issues.getIssue({ issueIdOrKey: 'ACME-404' }).catch((e) => e);
    expect(error.message).to.equal('Request failed with status code 404');
    expect(error.status).to.equal(404);
    expect(error.response.status).to.equal(404);
    expect(error.response.data).to.deep.equal({ errorMessages: ['Issue does not exist'] });
  });

  it('refuses a malformed host when it is built', () => {
    expect(() => new JiraApiClient('not a url', 2, 'Bearer pat')).to.throw();
  });
});
