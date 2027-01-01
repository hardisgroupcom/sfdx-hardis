import { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sinon from 'sinon';
/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
// Loaded first, as the application does: a provider class imported alone meets the import cycle
// between the utils and the git provider index
import '../../../src/common/gitProvider/index.js';
import {
  cliHostFromServerUrl,
  describeCliTokenFailure,
  isProviderCliAuthEnabled,
  isProviderTokenCheckEnabled,
  joinDetailSentences,
  resetProviderCliAuthState,
} from '../../../src/common/utils/providerCliAuthUtils.js';
import { clearRegisteredSecrets } from '../../../src/common/utils/secretMaskingUtils.js';
import { runSilentCommand } from '../../../src/common/utils/silentCommandUtils.js';
import { GitlabProvider } from '../../../src/common/gitProvider/gitlab.js';
import { GithubProvider } from '../../../src/common/gitProvider/github.js';
import { AzureDevopsProvider } from '../../../src/common/gitProvider/azureDevops.js';
import { maskSecretEnvVars } from '../../../src/hooks/init/log.js';

const ENV_KEYS = ['CI', 'SFDX_HARDIS_PROVIDER_CLI_AUTH', 'SFDX_HARDIS_PROVIDER_TOKEN_CHECK'];

describe('providerCliAuthUtils', () => {
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = {};
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  describe('isProviderCliAuthEnabled', () => {
    it('is never enabled in CI, even when the variable asks for it', () => {
      process.env.CI = 'true';
      process.env.SFDX_HARDIS_PROVIDER_CLI_AUTH = 'true';
      expect(isProviderCliAuthEnabled()).to.be.false;
    });

    it('follows SFDX_HARDIS_PROVIDER_CLI_AUTH outside CI', () => {
      process.env.SFDX_HARDIS_PROVIDER_CLI_AUTH = 'true';
      expect(isProviderCliAuthEnabled()).to.be.true;
      process.env.SFDX_HARDIS_PROVIDER_CLI_AUTH = 'false';
      expect(isProviderCliAuthEnabled()).to.be.false;
    });

    it('is off without --agent when the variable is not set', () => {
      // mocha is not started with --agent
      expect(isProviderCliAuthEnabled()).to.be.false;
    });
  });

  it('checks the token unless SFDX_HARDIS_PROVIDER_TOKEN_CHECK=false', () => {
    expect(isProviderTokenCheckEnabled()).to.be.true;
    process.env.SFDX_HARDIS_PROVIDER_TOKEN_CHECK = 'false';
    expect(isProviderTokenCheckEnabled()).to.be.false;
  });

  describe('cliHostFromServerUrl', () => {
    it('keeps the port of an https remote and drops the SSH port', () => {
      expect(cliHostFromServerUrl('https://git.acme.com:8443', 'https://git.acme.com:8443/a/b.git')).to.equal('git.acme.com:8443');
      expect(cliHostFromServerUrl('https://git.acme.com:2222', 'ssh://git@git.acme.com:2222/a/b.git')).to.equal('git.acme.com');
      expect(cliHostFromServerUrl('https://github.com', 'git@github.com:a/b.git')).to.equal('github.com');
    });

    it('refuses what cannot be passed to a CLI', () => {
      expect(cliHostFromServerUrl(null, 'x')).to.equal('');
      expect(cliHostFromServerUrl('not a url', 'x')).to.equal('');
    });
  });

  it('joins the parts of a connection detail as sentences', () => {
    expect(joinDetailSentences(['JIRA refused the connection: fetch failed', null, 'Set JIRA_HOST.', ' '])).to.equal(
      'JIRA refused the connection: fetch failed. Set JIRA_HOST.'
    );
    expect(joinDetailSentences([null, undefined])).to.equal('');
  });

  describe('describeCliTokenFailure', () => {
    it('tells how to install or log in, and says nothing when there is no CLI', () => {
      const source = GithubProvider.getCliTokenSource();
      expect(describeCliTokenFailure({ token: null, source, host: 'github.com', reason: 'notInstalled' })).to.contain('https://cli.github.com/');
      expect(describeCliTokenFailure({ token: null, source, host: 'github.com', reason: 'notLoggedIn' })).to.contain('gh auth login --hostname github.com');
      expect(describeCliTokenFailure({ token: null, source: null, host: '' })).to.be.null;
    });
  });

  describe('GitlabProvider.parseGlabStatusToken', () => {
    it('reads the token of the "Token found" line only', () => {
      // Built at run time so that secret scanners do not see a GitLab token in the source
      const fakeToken = ['glpat', '0'.repeat(24)].join('-');
      const output = [
        'gitlab.acme.com',
        '  ✓ Logged in to gitlab.acme.com as helios-bot (C:\\Users\\x\\config.yml)',
        '  ✓ API calls for gitlab.acme.com are made over https protocol.',
        `  ✓ Token found: ${fakeToken}`,
      ].join('\n');
      expect(GitlabProvider.parseGlabStatusToken(output)).to.equal(fakeToken);
    });

    it('reads a token stored in the keyring of the operating system (glab 1.116)', () => {
      const fakeToken = ['glpat', '1'.repeat(24)].join('-');
      const output = [
        'gitlab.acme.com',
        '  ✓ Logged in to gitlab.acme.com as helios-bot (keyring)',
        `  ✓ Token found in operating system keyring: ${fakeToken}`,
      ].join('\r\n');
      expect(GitlabProvider.parseGlabStatusToken(output)).to.equal(fakeToken);
    });

    it('returns null for a masked token or no token', () => {
      expect(GitlabProvider.parseGlabStatusToken('  ✓ Token found: **************************')).to.be.null;
      expect(GitlabProvider.parseGlabStatusToken('  ! No token found (checked config file, keyring, and environment variables).')).to.be.null;
      expect(GitlabProvider.parseGlabStatusToken('')).to.be.null;
    });
  });

  describe('GitlabProvider.readCliToken', () => {
    let folder: string;
    let savedPath: string | undefined;

    // A fake glab: auth status prints the token it had before renewing it
    const installGlab = (credentialHelperAnswer: string) => {
      const windows = process.platform === 'win32';
      const lines = windows
        ? ['@echo off', 'if "%2"=="status" echo   Token found: old-token', `if "%2"=="credential-helper" echo ${credentialHelperAnswer}`]
        : ['#!/bin/sh', 'if [ "$2" = "status" ]; then echo "  Token found: old-token"; fi', `if [ "$2" = "credential-helper" ]; then echo '${credentialHelperAnswer}'; fi`];
      fs.writeFileSync(path.join(folder, windows ? 'glab.cmd' : 'glab'), lines.join(windows ? '\r\n' : '\n') + '\n', { mode: 0o755 });
    };

    beforeEach(() => {
      folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-glab-'));
      savedPath = process.env.PATH;
      process.env.PATH = `${folder}${path.delimiter}${savedPath}`;
      resetProviderCliAuthState();
    });

    afterEach(() => {
      process.env.PATH = savedPath;
      resetProviderCliAuthState();
      clearRegisteredSecrets();
      fs.rmSync(folder, { recursive: true, force: true });
    });

    it('returns the token glab just renewed, not the one glab auth status prints', async () => {
      installGlab('{"type":"success","token":{"type":"oauth2","token":"new-token"}}');
      const result = await GitlabProvider.readCliToken('https://gitlab.acme.com/group/project.git');
      expect(result.token).to.equal('new-token');
    });

    it('keeps the token of glab auth status with a glab that has no credential-helper', async () => {
      installGlab('Manage the authentication state of glab');
      const result = await GitlabProvider.readCliToken('https://gitlab.acme.com/group/project.git');
      expect(result.token).to.equal('old-token');
    });
  });

  describe('AzureDevopsProvider.describeOrganizationTenant', () => {
    it('asks for a Personal Access Token when the organization uses Microsoft accounts', () => {
      const hint = AzureDevopsProvider.describeOrganizationTenant('00000000-0000-0000-0000-000000000000');
      expect(hint).to.contain('not connected to Microsoft Entra ID');
      expect(hint).to.contain('CI_SFDX_HARDIS_AZURE_TOKEN');
    });

    it('names the tenant of the organization, or stays generic when it is unknown', () => {
      const tenant = '72f988bf-86f1-41af-91ab-2d7cd011db47';
      expect(AzureDevopsProvider.describeOrganizationTenant(tenant)).to.contain(`az login --tenant ${tenant}`);
      expect(AzureDevopsProvider.describeOrganizationTenant(null)).to.contain('az login --tenant <tenant-id>');
      expect(AzureDevopsProvider.describeOrganizationTenant('not-a-tenant')).to.contain('az login --tenant <tenant-id>');
    });
  });

  describe('AzureDevopsProvider.getAuthorizationHeaderForToken', () => {
    it('sends a Personal Access Token as Basic and any other token as Bearer', () => {
      expect(AzureDevopsProvider.getAuthorizationHeaderForToken('a'.repeat(52))).to.match(/^Basic /);
      expect(AzureDevopsProvider.getAuthorizationHeaderForToken('a'.repeat(84))).to.match(/^Basic /);
      expect(AzureDevopsProvider.getAuthorizationHeaderForToken('header.payload.signature')).to.equal('Bearer header.payload.signature');
    });
  });

  it('masks the values of the secret variables of the debug environment dump', () => {
    const masked = maskSecretEnvVars({ GITHUB_TOKEN: 'abc', PAT: 'def', SFDX_AUTH_URL: 'force://x', JIRA_API_KEY: 'k', PATH: '/usr/bin', EMPTY_TOKEN: '' });
    expect(masked).to.deep.equal({ GITHUB_TOKEN: '***', PAT: '***', SFDX_AUTH_URL: '***', JIRA_API_KEY: '***', PATH: '/usr/bin', EMPTY_TOKEN: '' });
    const others = maskSecretEnvVars({ JIRA_PAT: 'a', AZURE_DEVOPS_EXT_PAT: 'b', SFDX_CLIENT_KEY_INTEGRATION: 'c', JIRA_PROJECT_KEY: 'HEL', PATTERN: 'x' });
    expect(others).to.deep.equal({ JIRA_PAT: '***', AZURE_DEVOPS_EXT_PAT: '***', SFDX_CLIENT_KEY_INTEGRATION: '***', JIRA_PROJECT_KEY: 'HEL', PATTERN: 'x' });
  });

  describe('runSilentCommand', () => {
    it('discards both streams on overflow', async () => {
      const result = await runSilentCommand(process.execPath, ['-e', 'console.log("large")'], { maxBuffer: 3 });
      expect(result).to.deep.equal({ status: 1, stdout: '', stderr: '' });
    });

    it('quotes for cmd.exe the arguments that are not plain words', async () => {
      const sandbox = sinon.createSandbox();
      try {
        sandbox.stub(process, 'platform').value('win32');
        const spawn = sandbox.stub(ChildProcess.prototype as any, 'spawn').throws();
        const commandLine = (call: number) => spawn.getCall(call).args[0].args.join(' ');
        const dir = 'C:\\User Name\\Temp\\sf-key-abc123';
        await runSilentCommand('sf.cmd', ['install', '--flags-dir', dir]);
        expect(commandLine(0)).to.include('"sf.cmd" install --flags-dir "' + dir + '"');
        // Windows short names, as in the temporary folder of GitHub Windows runners
        const short = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\sf-key-abc123';
        await runSilentCommand('sf.cmd', ['install', '--flags-dir', short]);
        expect(commandLine(1)).to.include('"sf.cmd" install --flags-dir "' + short + '"');
        // Accented profile folders, parentheses, a + in a username, an installation path with spaces
        // cspell:disable-next-line
        const accented = 'C:\\Users\\Jérôme (dev)\\AppData\\Local\\Temp\\sf-key-abc123';
        await runSilentCommand('C:\\Program Files\\sf\\bin\\sf.cmd', ['-u', 'user+dev@example.com', 'x & calc', '--flags-dir', accented]);
        expect(commandLine(2)).to.include('"C:\\Program Files\\sf\\bin\\sf.cmd" -u "user+dev@example.com" "x & calc" --flags-dir "' + accented + '"');
        // A trailing backslash must not escape the closing quote
        await runSilentCommand('az.cmd', ['--dir', 'C:\\a b\\']);
        expect(commandLine(3)).to.include('"az.cmd" --dir "C:\\a b\\\\"');
        for (const refused of [dir.replace('Name', '%PATH%'), 'a"b', 'a!PATH!', 'a\nb']) {
          // eslint-disable-next-line no-await-in-loop
          const result = await runSilentCommand('sf.cmd', ['install', '--flags-dir', refused]);
          expect(result.status).to.equal(1);
          expect(result.stderr).to.include('Refused argument').and.not.to.include(refused);
        }
        expect(spawn.callCount).to.equal(4);
      } finally {
        sandbox.restore();
      }
    });

    it('returns the output and the exit code without displaying anything', async () => {
      const result = await runSilentCommand(process.execPath, ['-e', 'process.stdout.write("out");process.stderr.write("err");process.exit(3)']);
      expect(result).to.deep.equal({ status: 3, stdout: 'out', stderr: 'err' });
    });

    it('stops a command that does not end in time', async () => {
      const result = await runSilentCommand(process.execPath, ['-e', 'setTimeout(()=>{}, 10000)'], { timeoutMs: 200 });
      expect(result.status).to.equal(1);
    });

    it('answers 1 for a command that does not exist', async () => {
      const result = await runSilentCommand('sfdx-hardis-command-that-does-not-exist', []);
      expect(result.status).to.equal(1);
    });

    if (process.platform === 'win32') {
      it('refuses an argument cmd.exe could read as a command', async () => {
        const result = await runSilentCommand('C:\\tools\\az.cmd', ['account', 'x & calc']);
        expect(result.status).to.equal(1);
      });
    }
  });
});
