// The Bitbucket REST client: the requests it sends and what it returns, as the `bitbucket` package did.
import { expect } from 'chai';
import { BitbucketApiClient, BitbucketApiError } from '../../../src/common/gitProvider/utils/bitbucketApiClient.js';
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

function jsonResponse(body: any, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), { status, statusText, headers: { 'Content-Type': 'application/json' } });
}

describe('BitbucketApiClient', () => {
  afterEach(() => {
    setFetchForTests(null);
  });

  it('puts path parameters in the route and the other ones in the query string', async () => {
    const calls = recordCalls(() => jsonResponse({ values: [{ id: 3 }], next: 'x' }));
    const client = new BitbucketApiClient('Bearer tok');
    const result = await client.pullrequests.list({
      workspace: 'acme',
      repo_slug: 'my repo',
      q: 'state="MERGED" AND destination.branch.name="main"',
      state: ['OPEN', 'MERGED'],
      sort: '-updated_on',
      pagelen: 50,
      page: undefined,
    });
    expect(calls[0].method).to.equal('GET');
    expect(calls[0].url).to.equal(
      'https://api.bitbucket.org/2.0/repositories/acme/my%20repo/pullrequests' +
        '?q=state%3D%22MERGED%22+AND+destination.branch.name%3D%22main%22&state=OPEN&state=MERGED&sort=-updated_on&pagelen=50'
    );
    expect(calls[0].headers.Authorization).to.equal('Bearer tok');
    expect(result.status).to.equal(200);
    expect(result.data).to.deep.equal({ values: [{ id: 3 }], next: 'x' });
    expect(result.url).to.equal(calls[0].url);
  });

  it('encodes a pipeline uuid and reaches every alias the provider calls', async () => {
    const calls = recordCalls(() => jsonResponse({ values: [] }));
    const client = new BitbucketApiClient('Basic abc');
    await client.pipelines.listSteps({ workspace: 'w', repo_slug: 'r', pipeline_uuid: '{1234-abcd}', page: 2 });
    await client.commits.list({ workspace: 'w', repo_slug: 'r', include: 'feat/x', exclude: 'main' });
    await client.pullrequests.listCommits({ workspace: 'w', repo_slug: 'r', pull_request_id: 7 });
    await client.repositories.listPullrequestsForCommit({ workspace: 'w', repo_slug: 'r', commit: 'abc123' });
    await client.users.get({ selected_user: '{user-uuid}' });
    expect(calls.map((call) => call.url.replace('https://api.bitbucket.org/2.0', ''))).to.deep.equal([
      '/repositories/w/r/pipelines/%7B1234-abcd%7D/steps?page=2',
      '/repositories/w/r/commits?include=feat%2Fx&exclude=main',
      '/repositories/w/r/pullrequests/7/commits',
      '/repositories/w/r/commit/abc123/pullrequests',
      '/users/%7Buser-uuid%7D',
    ]);
  });

  it('sends _body as the JSON body of a POST or PUT, and nothing for a decline', async () => {
    const calls = recordCalls(() => jsonResponse({ id: 9 }, 201, 'Created'));
    const client = new BitbucketApiClient('Bearer tok');
    await client.repositories.createPullRequestComment({ workspace: 'w', repo_slug: 'r', pull_request_id: 4, _body: { content: { raw: 'Hi' } } });
    await client.repositories.updatePullRequest({ workspace: 'w', repo_slug: 'r', pull_request_id: 4, _body: { title: 'T' } });
    await client.repositories.declinePullRequest({ workspace: 'w', repo_slug: 'r', pull_request_id: 4 });
    expect(calls.map((call) => [call.method, call.url.replace('https://api.bitbucket.org/2.0', ''), call.body])).to.deep.equal([
      ['POST', '/repositories/w/r/pullrequests/4/comments', { content: { raw: 'Hi' } }],
      ['PUT', '/repositories/w/r/pullrequests/4', { title: 'T' }],
      ['POST', '/repositories/w/r/pullrequests/4/decline', undefined],
    ]);
  });

  it('returns no data for an empty answer, such as a deleted comment', async () => {
    recordCalls(() => new Response(null, { status: 204 }));
    const client = new BitbucketApiClient('Bearer tok');
    const result = await client.repositories.deletePullRequestComment({ workspace: 'w', repo_slug: 'r', pull_request_id: 4, comment_id: 8 });
    expect(result.status).to.equal(204);
    expect(result.data).to.equal(undefined);
  });

  it('throws an error with the status, the status text and the parsed body', async () => {
    recordCalls(() => jsonResponse({ type: 'error', error: { message: 'tag "v1" already exists' } }, 400, 'Bad Request'));
    const client = new BitbucketApiClient('Bearer tok');
    const error: any = await client.refs.createTag({ workspace: 'w', repo_slug: 'r', _body: { name: 'v1', target: { hash: 'abc' } } }).catch((e) => e);
    expect(error).to.be.instanceOf(BitbucketApiError);
    expect(error.status).to.equal(400);
    expect(error.message).to.equal('Bad Request');
    expect(error.error).to.deep.equal({ type: 'error', error: { message: 'tag "v1" already exists' } });
    expect(error.request).to.deep.equal({ method: 'POST', url: 'https://api.bitbucket.org/2.0/repositories/w/r/refs/tags' });
  });

  it('reports a network error with the status 500', async () => {
    setFetchForTests(async () => {
      throw new Error('getaddrinfo ENOTFOUND api.bitbucket.org');
    });
    const client = new BitbucketApiClient('Bearer tok');
    const error: any = await client.repositories.get({ workspace: 'w', repo_slug: 'r' }).catch((e) => e);
    expect(error).to.be.instanceOf(BitbucketApiError);
    expect(error.status).to.equal(500);
    expect(error.message).to.contain('ENOTFOUND');
  });
});
