import { expect } from 'chai';
import fs from 'fs';
import os from 'os';
import path from 'path';
// Load the provider index first so the gitProviderRoot / provider module cycle is
// resolved in the same order as in production (see gitProviderRoot.test.ts)
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import { GithubProvider } from '../../../src/common/gitProvider/github.js';
import { getGithubActionsContext, getGithubApiUrls, isGheComHost } from '../../../src/common/gitProvider/utils/githubApiClient.js';

describe('GitHub API roots by host', () => {
  it('calls api.github.com for github.com', () => {
    expect(getGithubApiUrls('https://github.com')).to.deep.equal({
      apiUrl: 'https://api.github.com',
      graphqlUrl: 'https://api.github.com/graphql',
    });
    expect(getGithubApiUrls('https://github.com/').apiUrl).to.equal('https://api.github.com');
  });

  it('calls api.<subdomain>.ghe.com for GitHub Enterprise Cloud with data residency', () => {
    expect(getGithubApiUrls('https://acme.ghe.com')).to.deep.equal({
      apiUrl: 'https://api.acme.ghe.com',
      graphqlUrl: 'https://api.acme.ghe.com/graphql',
    });
    expect(getGithubApiUrls('https://ACME.ghe.com/').apiUrl).to.equal('https://api.acme.ghe.com');
  });

  it('calls /api/v3 and /api/graphql for GitHub Enterprise Server', () => {
    expect(getGithubApiUrls('https://github.acme.com')).to.deep.equal({
      apiUrl: 'https://github.acme.com/api/v3',
      graphqlUrl: 'https://github.acme.com/api/graphql',
    });
    expect(getGithubApiUrls('https://git.acme.com/').apiUrl).to.equal('https://git.acme.com/api/v3');
  });

  it('recognizes only <subdomain>.ghe.com hosts as GitHub Enterprise Cloud', () => {
    expect(isGheComHost('acme.ghe.com')).to.equal(true);
    expect(isGheComHost('my-company.ghe.com')).to.equal(true);
    expect(isGheComHost('ghe.com')).to.equal(false);
    expect(isGheComHost('acme.ghe.com.evil.io')).to.equal(false);
    expect(isGheComHost('ghe.acme.com')).to.equal(false);
  });

  it('derives the API roots from GITHUB_SERVER_URL when they are not set', () => {
    const names = ['GITHUB_SERVER_URL', 'GITHUB_API_URL', 'GITHUB_GRAPHQL_URL'];
    const previous = names.map((name) => process.env[name]);
    try {
      names.forEach((name) => delete process.env[name]);
      expect(getGithubActionsContext().apiUrl).to.equal('https://api.github.com');
      process.env.GITHUB_SERVER_URL = 'https://acme.ghe.com';
      expect(getGithubActionsContext().apiUrl).to.equal('https://api.acme.ghe.com');
      expect(getGithubActionsContext().graphqlUrl).to.equal('https://api.acme.ghe.com/graphql');
      process.env.GITHUB_API_URL = 'https://proxy.acme.com/api';
      expect(getGithubActionsContext().apiUrl).to.equal('https://proxy.acme.com/api');
    } finally {
      names.forEach((name, index) => {
        if (previous[index] === undefined) {
          delete process.env[name];
        } else {
          process.env[name] = previous[index];
        }
      });
    }
  });

  it('builds the provider of another repository on the API of its host', () => {
    const gheCom = new GithubProvider({ remoteUrl: 'https://acme.ghe.com/Acme-CRM/salesforce-source.git', token: 'fake' });
    expect((gheCom as any).api.apiUrl).to.equal('https://api.acme.ghe.com');
    expect((gheCom as any).api.graphqlUrl).to.equal('https://api.acme.ghe.com/graphql');
    expect(gheCom.serverUrl).to.equal('https://acme.ghe.com');
    const server = new GithubProvider({ remoteUrl: 'git@github.acme.com:acme/widgets.git', token: 'fake' });
    expect((server as any).api.apiUrl).to.equal('https://github.acme.com/api/v3');
    const dotCom = new GithubProvider({ remoteUrl: 'https://github.com/acme/widgets.git', token: 'fake' });
    expect((dotCom as any).api.apiUrl).to.equal('https://api.github.com');
  });
});

describe('GitProvider type from a remote URL', () => {
  it('recognizes a *.ghe.com remote as GitHub, over HTTPS and SSH', () => {
    expect(GitProvider.getProviderTypeFromRemoteUrl('https://acme.ghe.com/Acme-CRM/salesforce-source')).to.equal('github');
    expect(GitProvider.getProviderTypeFromRemoteUrl('https://user@acme.ghe.com/Acme-CRM/salesforce-source.git')).to.equal('github');
    expect(GitProvider.getProviderTypeFromRemoteUrl('git@acme.ghe.com:Acme-CRM/salesforce-source.git')).to.equal('github');
  });

  it('still returns null for a host that does not name its product', () => {
    expect(GitProvider.getProviderTypeFromRemoteUrl('https://git.acme.com/acme/widgets.git')).to.equal(null);
  });

  it('reads the provider forced in config/.sfdx-hardis.yml, autodetect and unsupported values forcing nothing', async () => {
    const previousCwd = process.cwd();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfdx-hardis-git-provider-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'config'));
      process.chdir(tmpDir);
      const expected: Array<[string, string | null]> = [
        ['GitHub', 'github'],
        ['gitlab', 'gitlab'],
        ['autodetect', null],
        ['gitea', null],
        ['toString', null],
      ];
      for (const [value, provider] of expected) {
        fs.writeFileSync(path.join(tmpDir, 'config', '.sfdx-hardis.yml'), `gitProvider: ${value}\n`);
        expect(await GitProvider.getConfiguredProviderType(), value).to.equal(provider);
      }
    } finally {
      process.chdir(previousCwd);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('falls back to the remote URL when the config does not force a provider', async () => {
    const original = GitProvider.getConfiguredProviderType;
    try {
      GitProvider.getConfiguredProviderType = async () => null;
      expect(await GitProvider.getCurrentRepositoryProviderType('https://acme.ghe.com/acme/widgets.git')).to.equal('github');
      expect(await GitProvider.getCurrentRepositoryProviderType('https://git.acme.com/acme/widgets.git')).to.equal(null);
      GitProvider.getConfiguredProviderType = async () => 'gitlab';
      expect(await GitProvider.getCurrentRepositoryProviderType('https://git.acme.com/acme/widgets.git')).to.equal('gitlab');
      expect(await GitProvider.getCurrentRepositoryProviderType('https://github.com/acme/widgets.git')).to.equal('gitlab');
    } finally {
      GitProvider.getConfiguredProviderType = original;
    }
  });
});
