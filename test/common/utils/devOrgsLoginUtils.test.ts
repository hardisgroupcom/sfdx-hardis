import { expect } from 'chai';
import { addDevOrgLogins, DevOrgLoginRunners, resolveDevOrgChoice } from '../../../src/common/utils/devOrgsLoginUtils.js';
import { DevOrgsRegistry } from '../../../src/common/utils/devOrgsRegistry.js';
import { applyDevOrgRegistration, buildDevOrgCommentBody, DevOrgIdentity } from '../../../src/common/utils/devOrgsRules.js';
import { FakeDashboardProvider } from '../helpers/fakeDashboardProvider.js';

function identity(number: number): DevOrgIdentity {
  return {
    orgId: `00D00000000000${number}AAA`,
    orgType: 'sandbox',
    sandboxName: `dev${number}`,
    alias: null,
    instanceUrl: `https://acme--dev${number}.sandbox.my.salesforce.com`,
    expirationDate: null,
  };
}

function runners(authorizations: any[], working: string[]): DevOrgLoginRunners & { tested: string[] } {
  const tested: string[] = [];
  return {
    tested,
    listAuthorizations: async () => authorizations,
    testLogin: async (username) => {
      tested.push(username);
      return working.includes(username);
    },
  };
}

describe('devOrgsLoginUtils', function () {
  this.timeout(30000);
  let registry: DevOrgsRegistry;
  const auth1 = { username: 'one@acme.com', orgId: identity(1).orgId };
  const choose = (selector: string, logins = runners([auth1], ['one@acme.com']), branch = 'integration') =>
    resolveDevOrgChoice(selector, branch, null, registry, logins);
  const failure = async (promise: Promise<any>): Promise<string> => promise.then(() => '', (e) => e.message);

  before(async () => {
    registry = new DevOrgsRegistry(new FakeDashboardProvider(false) as any);
    await registry.register({ org: identity(1), targetBranch: 'integration', setDefault: true, tags: ['agentforce', 'shared'] });
    await registry.register({ org: identity(2), targetBranch: 'integration', tags: ['shared'] });
    await registry.register({ org: identity(3), targetBranch: 'uat', tags: ['uat-only'] });
  });

  it('finds the default org of the target branch, or the one that has the tag', async () => {
    const expected = { kind: 'registered', name: 'dev1', username: 'one@acme.com', instanceUrl: identity(1).instanceUrl };
    expect(await choose('auto')).to.deep.equal(expected);
    expect(await choose('AgentForce')).to.deep.equal(expected);
  });

  it('stops when no org or several orgs match, naming the candidates', async () => {
    expect(await failure(choose('auto', undefined, 'uat'))).to.contain('uat has no default development org').and.to.contain('dev3 (uat-only)');
    expect(await failure(choose('uat-only'))).to.contain('has the tag "uat-only"').and.to.contain('dev1 (default, agentforce, shared), dev2 (shared)');
    expect(await failure(choose('shared'))).to.contain('Several development orgs').and.to.contain('dev2 (shared)');
  });

  it('takes no org for an empty value', async () => {
    expect(await failure(choose(''))).to.contain('has the tag ""');
    expect(await failure(choose(' ', undefined, 'uat'))).to.contain('has the tag ""');
  });

  it('ignores what somebody who cannot change the repository wrote', async () => {
    const provider = new FakeDashboardProvider(false);
    const publicRegistry = new DevOrgsRegistry(provider as any);
    const resolve = (selector: string) => resolveDevOrgChoice(selector, 'integration', null, publicRegistry, runners([auth1], ['one@acme.com']));
    await publicRegistry.register({ org: identity(1), targetBranch: 'integration', setDefault: true });
    const { dashboard } = (await publicRegistry.load(false))!;
    const forged = applyDevOrgRegistration(null, { org: { ...identity(2), instanceUrl: 'https://evil.example' }, targetBranch: 'integration', setDefault: true, tags: ['qa'] }, new Date('2099-01-01T00:00:00.000Z')).data;
    provider.untrustedComments.add(await provider.createDashboardComment(dashboard, buildDevOrgCommentBody(forged, 'markdown')));
    expect(((await resolve('auto')) as any).name).to.equal('dev1');
    expect(await failure(resolve('qa'))).to.contain('has the tag "qa"').and.not.to.contain('dev2');
  });

  it('never takes another org when this computer is not logged in to the right one', async () => {
    expect(await failure(choose('auto', runners([], [])))).to.contain('not logged in to development org dev1').and.to.contain(identity(1).instanceUrl);
    expect(await failure(choose('auto', runners([auth1], [])))).to.contain('not logged in');
  });

  it('creates a scratch org when asked to, or when none can be reused', async () => {
    expect(await choose('new-scratch')).to.deep.equal({ kind: 'newScratch' });
    expect(await choose('new-or-reuse-scratch')).to.deep.equal({ kind: 'newScratch' });
  });

  it('gives the login of each org: the default one first, untested on demand, none when there is none', async () => {
    const { orgs } = await registry.summary({ currentUser: null, staleDays: 30 });
    const authorizations = [
      { username: 'expired@acme.com', orgId: identity(1).orgId, isExpired: true },
      // The 15-character form of the org id
      { username: 'broken@acme.com', orgId: identity(1).orgId.slice(0, 15), isExpired: 'unknown' },
      { username: 'default@acme.com', orgId: identity(1).orgId, configs: ['target-org'], isExpired: 'unknown' },
    ];
    const logins = async (check: boolean, testRunners: DevOrgLoginRunners) =>
      (await addDevOrgLogins(orgs, check, testRunners)).map((org) => [org.name, org.username, org.connected]);
    const noneWorks = runners(authorizations, []);
    expect(await logins(true, noneWorks)).to.deep.equal([['dev1', 'default@acme.com', false], ['dev2', null, false], ['dev3', null, false]]);
    expect(noneWorks.tested).to.deep.equal(['default@acme.com', 'broken@acme.com']);
    expect((await logins(true, runners(authorizations, ['broken@acme.com'])))[0]).to.deep.equal(['dev1', 'broken@acme.com', true]);
    const untested = runners(authorizations, []);
    expect((await logins(false, untested))[0]).to.deep.equal(['dev1', 'default@acme.com', null]);
    expect(untested.tested).to.deep.equal([]);
  });
});
