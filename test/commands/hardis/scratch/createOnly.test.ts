import { t } from '../../../../src/common/utils/i18n.js';
import { mock } from 'node:test';
import { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigAggregator, StateAggregator } from '@salesforce/core';
import fs from '../../../../src/common/utils/fsUtils.js';
import { Parser } from '@oclif/core';
import { expect } from 'chai';
import ScratchCreate from '../../../../src/commands/hardis/scratch/create.js';
import { PROJECT_SCRATCH_DEF_FILE } from '../../../../src/common/utils/orgInitUtils.js';

const username = 'hub@example.invalid';
const alias = 'fresh-test';
const hub = { getUsername: () => username, isDevHubOrg: () => true };
const definition = { edition: 'Developer', orgName: 'Example' };
// Top-level keys of normal creation, which create-only must return too
const NORMAL_RESULT_KEYS = [
  'status', 'scratchOrgAlias', 'scratchOrgInfo', 'scratchOrgUsername', 'scratchOrgPassword', 'scratchOrgSfdxAuthUrl',
  'authFileJson', 'orgInit', 'outputString', 'scratchOrgId', 'scratchOrgDevHubUsername', 'scratchOrgExpirationDate',
];

function probe() {
  const calls: any[] = [];
  const command = Object.assign(Object.create(ScratchCreate.prototype), {
    argv: ['--create-only', '--skip-hardis-hooks', '--alias', alias, '--target-dev-hub', username],
    parse: async () => ({ flags: { 'create-only': true, alias, 'target-dev-hub': hub } }),
    initConfig: () => { throw new Error('normal initialization'); },
    configInfo: { poolConfig: {}, scratchOrgSnapshot: {}, orgInitSteps: [] },
    isolatedInputs: async (file: string) => {
      expect(file).to.equal(PROJECT_SCRATCH_DEF_FILE);
      return { project: {}, defaults: [], envAlias: undefined, configuredHub: username, aliases: {}, definition };
    },
    isolatedAliasOwner: async () => 'new',
    signup: async (options: any) => {
      calls.push(options);
      return {
        username: 'new',
        scratchOrgInfo: { SignupUsername: 'new', ExpirationDate: '2026-12-18' },
        authFields: {
          username: 'new', devHubUsername: username, orgId: '00D000000000001AAA', expirationDate: '2026-12-18',
          accessToken: 'sensitive', refreshToken: 'sensitive',
        },
      };
    },
  });
  return { command, calls };
}

async function failure(command: any) {
  try {
    await command.run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Expected failure');
}

describe('hardis:scratch:create --create-only', () => {
  it('signs up once without defaults and returns the verified identity without credentials', async () => {
    const { command, calls } = probe();
    const output = await command.run();
    expect(output).to.have.all.keys(NORMAL_RESULT_KEYS);
    expect(output).to.include({
      status: 0,
      scratchOrgAlias: alias,
      scratchOrgUsername: 'new',
      scratchOrgPassword: null,
      scratchOrgSfdxAuthUrl: null,
      authFileJson: null,
      orgInit: null,
      scratchOrgId: '00D000000000001AAA',
      scratchOrgDevHubUsername: username,
      scratchOrgExpirationDate: '2026-12-18',
    });
    // scratchOrgInfo mirrors the sf CLI create result: the AuthCode is dropped and the access token is a marker
    expect(output.scratchOrgInfo).to.have.all.keys(['username', 'scratchOrgInfo', 'authFields', 'warnings', 'orgId']);
    expect(output.scratchOrgInfo.authFields.accessToken).to.match(/^\[REDACTED\]/);
    expect(output.scratchOrgInfo.authFields.refreshToken).to.be.undefined;
    expect(output.scratchOrgInfo.authFields.clientSecret).to.be.undefined;
    expect(JSON.stringify(output)).not.to.include('sensitive');
    expect(JSON.stringify(output)).not.to.match(/"(password|refreshToken|clientSecret|authUrl|sfdxAuthUrl)"/i);
    expect(calls).to.have.length(1);
    const { wait, ...options } = calls[0];
    expect(options).to.deep.equal({ alias, hubOrg: hub, orgConfig: definition, setDefault: false, retry: 0, durationDays: 1 });
    // Same wait as normal creation, not the 6 minutes of @salesforce/core
    expect(wait.minutes).to.equal(15);
  });

  it('signs up with a feature Salesforce accepts but the Salesforce CLI schema does not list', async () => {
    const { command, calls } = probe();
    const withPardot = { ...definition, features: ['Pardot', 'CustomerCommunityPlus'] };
    const inputs = command.isolatedInputs;
    command.isolatedInputs = async (file: string) => ({ ...await inputs(file), definition: withPardot });
    const output = await command.run();
    expect(output.status).to.equal(0);
    expect(calls).to.have.length(1);
    expect(calls[0].orgConfig).to.deep.equal(withPardot);
  });

  it('waits SCRATCH_ORG_WAIT minutes for the signup', async () => {
    const previous = process.env.SCRATCH_ORG_WAIT;
    process.env.SCRATCH_ORG_WAIT = '30';
    try {
      const { command, calls } = probe();
      await command.run();
      expect(calls[0].wait.minutes).to.equal(30);
    } finally {
      if (previous === undefined) delete process.env.SCRATCH_ORG_WAIT;
      else process.env.SCRATCH_ORG_WAIT = previous;
    }
  });

  it('signs up with the connected app of normal creation, then puts the environment back', async () => {
    const previous = { app: process.env.SF_SCRATCH_SIGNUP_CONNECTED_APP, secret: process.env.SFDX_CLIENT_SECRET };
    delete process.env.SF_SCRATCH_SIGNUP_CONNECTED_APP;
    delete process.env.SFDX_CLIENT_SECRET;
    try {
      const { command } = probe();
      const signup = command.signup;
      let appDuringSignup: string | undefined;
      command.signup = async (options: any) => {
        appDuringSignup = process.env.SF_SCRATCH_SIGNUP_CONNECTED_APP;
        return signup(options);
      };
      await command.run();
      expect(appDuringSignup).to.equal('PlatformCLI');
      expect(process.env.SF_SCRATCH_SIGNUP_CONNECTED_APP).to.be.undefined;
    } finally {
      if (previous.app !== undefined) process.env.SF_SCRATCH_SIGNUP_CONNECTED_APP = previous.app;
      if (previous.secret !== undefined) process.env.SFDX_CLIENT_SECRET = previous.secret;
    }
  });

  for (const hubArgs of [['-v', username], ['--targetdevhubusername=' + username], ['--target-dev-hub', 'my-devhub']]) {
    it('accepts the Dev Hub given as ' + hubArgs.join(' '), async () => {
      const { command, calls } = probe();
      command.argv = ['--create-only', '--skip-hardis-hooks', '--alias', alias, ...hubArgs];
      const inputs = command.isolatedInputs;
      command.isolatedInputs = async (file: string) => ({ ...await inputs(file), aliases: { 'my-devhub': username } });
      expect(await command.run()).to.include({ status: 0, scratchOrgAlias: alias });
      expect(calls).to.have.length(1);
    });
  }

  it('rejects a Dev Hub alias that stands for another username', async () => {
    const { command, calls } = probe();
    command.argv = ['--create-only', '--skip-hardis-hooks', '--alias', alias, '--target-dev-hub', 'my-devhub'];
    const inputs = command.isolatedInputs;
    command.isolatedInputs = async (file: string) => ({ ...await inputs(file), aliases: { 'my-devhub': 'other@example.invalid' } });
    expect(await failure(command)).to.include(t('scratchCreateOnlyHub'));
    expect(calls).to.have.length(0);
  });

  it('shows the error behind a failure before the signup', async () => {
    const { command, calls } = probe();
    command.parse = async () => {
      throw new Error('--debug cannot also be provided when using --create-only');
    };
    expect(await failure(command)).to.include(t('scratchCreateOnlyInvalid')).and.include('--debug cannot also be provided');
    expect(calls).to.have.length(0);
  });

  it('shows only the Salesforce error code of a failed signup', async () => {
    const { command } = probe();
    command.signup = async () => {
      throw new Error('The request to create a scratch org failed with error code: C-1016.');
    };
    const message = await failure(command);
    expect(message).to.include(t('scratchCreateOnlyUncertain')).and.include('C-1016');
    expect(message).not.to.include('The request to create');
  });

  it('returns null for orgId and expirationDate when the signup does not give them, with the same keys', async () => {
    const { command } = probe();
    command.signup = async () => ({ username: 'new', scratchOrgInfo: { SignupUsername: 'new' }, authFields: { username: 'new', devHubUsername: username } });
    const output = await command.run();
    expect(output).to.have.all.keys(NORMAL_RESULT_KEYS);
    expect(output).to.include({ scratchOrgId: null, scratchOrgExpirationDate: null, scratchOrgDevHubUsername: username });
  });

  for (const invalid of [{ aliases: { [alias]: 'existing' } }, { configuredHub: 'other' },
    { definition: {} }, { definition: { ...definition, snapshot: 'old' } },
    { definition: { ...definition, settings: { notARealSettings: {} } } }]) {
    it('rejects ' + JSON.stringify(invalid) + ' before signup', async () => {
      const { command, calls } = probe();
      const inputs = command.isolatedInputs;
      command.isolatedInputs = async (file: string) => ({ ...await inputs(file), ...invalid });
      await failure(command);
      expect(calls).to.have.length(0);
    });
  }

  it('rejects an implicit or mismatched hub', async () => {
    for (const argv of [['--create-only'], ['--create-only', '--target-dev-hub=other']]) {
      const { command, calls } = probe();
      command.argv = argv;
      await failure(command);
      expect(calls).to.have.length(0);
    }
  });

  it('does not retry, delete or disclose an uncertain signup', async () => {
    for (const result of [undefined, {}, { username: 'new', authFields: { username: 'other' } }]) {
      const { command, calls } = probe();
      command.signup = async () => {
        calls.push('signup');
        if (!result) throw new Error('sensitive');
        return result;
      };
      expect(await failure(command)).to.match(/manual/i).and.not.include('sensitive');
      expect(calls).to.deep.equal(['signup']);
    }
  });

  it('reports confirmed creation even when authorization cannot be verified', async () => {
    const { command } = probe();
    command.signup = async () => ({ username: 'new', scratchOrgInfo: { Username: 'new' } });
    expect(await failure(command)).to.match(/was created/i);
  });

  it('reports an alias pointing at a different org as created', async () => {
    const { command, calls } = probe();
    command.isolatedAliasOwner = async () => 'other';
    expect(await failure(command)).to.match(/was created/i);
    expect(calls).to.have.length(1);
  });

  it('rejects a flag supplied only after lifecycle hooks ran', async () => {
    const { command, calls } = probe();
    command.argv = [];
    expect(await failure(command)).not.to.equal('normal initialization');
    expect(calls).to.have.length(0);
  });

  it('retains normal initialization by default', async () => {
    const { command } = probe();
    command.argv = [];
    command.parse = async () => ({ flags: {} });
    expect(await failure(command)).to.equal('normal initialization');
  });
});

describe('create-only lifecycle', () => {
  it('returns before any Hardis lifecycle work', async () => {
    for (const path of ['init/log', 'init/check-upgrade', 'init/start-ws-client', 'prerun/auth',
      'prerun/check-dependencies', 'postrun/store-cache', 'finally/notify']) {
      const { default: hook } = await import('../../../../src/hooks/' + path + '.js');
      const id = 'hardis:scratch:create';
      const options = { argv: ['--skip-hardis-hooks'], ...(path.startsWith('init/') ? { id } : { Command: { id } }),
        get config(): never { throw new Error('Unexpected hook configuration access'); } };
      await hook(options);
    }
  });
});

describe('create-only flag parsing', () => {
  const flags = {
    ...ScratchCreate.flags,
    'target-dev-hub': { ...ScratchCreate.flags['target-dev-hub'], parse: async () => hub },
  };

  it('accepts agent mode and defaulted flags', async () => {
    const { command } = probe();
    command.argv.push('--agent');
    command.parse = () => Parser.parse(command.argv, { flags });
    expect(await command.run()).to.include({ status: 0, scratchOrgAlias: alias, scratchOrgUsername: 'new' });
  });

  for (const flag of ['--pool', '--forcenew', '--debug', '--skipauth']) {
    it('rejects ' + flag + ' before signup', async () => {
      const { command, calls } = probe();
      command.argv.push(flag);
      command.parse = () => Parser.parse(command.argv, { flags });
      await failure(command);
      expect(calls).to.have.length(0);
    });
  }
});

describe('create-only project and local state', () => {
  for (const project of [{ devHubAlias: 'other' }, { orgInitSteps: [{}] }, { initPermissionSets: ['Example'] },
    { scratchOrgInitApexScripts: ['example.apex'] }, { installedPackages: [{}] }, { poolConfig: {} }, { useScratchOrgSnapshot: true }, { preCommands: [{}] }, { postCommands: [{}] }]) {
    it('rejects ' + JSON.stringify(project), async () => {
      const { command, calls } = probe();
      const inputs = command.isolatedInputs;
      command.isolatedInputs = async (file: string) => ({ ...await inputs(file), project });
      await failure(command);
      expect(calls).to.be.empty;
    });
  }

  for (const scenario of ['target-org', 'target-dev-hub', 'project conflict', 'success', 'authorization failure']) {
    it('preserves defaults and recovery state for ' + scenario, async () => {
      const { command, calls } = probe();
      delete command.isolatedInputs;
      const cwd = process.cwd();
      const dir = mkdtempSync(join(tmpdir(), 'create-only-'));
      const env = process.env;
      const effects: string[] = [];
      const aliases = { getAll: () => ({ projectHub: scenario === 'project conflict' ? 'other' : username, envHub: username }), set: () => effects.push('alias') };
      try {
        process.chdir(dir);
        process.env = { ...env, SCRATCH_ORG_ALIAS: alias, DEVHUB_ALIAS: scenario.startsWith('target-') ? username : 'envHub' };
        if (scenario === 'project conflict') delete process.env.DEVHUB_ALIAS;
        mkdirSync('config');
        writeFileSync(PROJECT_SCRATCH_DEF_FILE, JSON.stringify(definition));
        writeFileSync('.sfdx-hardis.yml', 'devHubAlias: projectHub\norgInitSteps: []\n');
        mock.method(StateAggregator, 'getInstance', async () => ({ aliases }));
        mock.method(ConfigAggregator, 'create', async () => ({
          getPropertyValue: (key: string) => key === scenario ? alias : 'existing',
          set: () => effects.push('config'),
        }));
        for (const key of ['writeFile', 'writeFileSync', 'writeJson', 'remove'] as const) {
          mock.method(fs, key, () => { effects.push(key); throw new Error(key); });
        }
        mock.method(ChildProcess.prototype as any, 'spawn', () => { effects.push('command'); throw new Error('command'); });
        if (scenario === 'authorization failure') {
          command.signup = async () => {
            calls.push('signup');
            writeFileSync('resume', 'pending');
            throw new Error('sensitive');
          };
          expect(await failure(command)).to.match(/may have created/i).and.not.include('sensitive');
          expect(readFileSync('resume', 'utf8')).to.equal('pending');
          expect(calls).to.have.length(1);
        } else if (scenario === 'success') {
          expect(await command.run()).to.include({ status: 0, scratchOrgAlias: alias, scratchOrgUsername: 'new' });
          expect(calls).to.have.length(1);
        } else {
          expect(await failure(command)).to.include(scenario === 'project conflict' ? 'Dev Hub' : '--alias');
          expect(calls).to.be.empty;
        }
        expect(effects).to.be.empty;
      } finally {
        mock.restoreAll();
        process.env = env;
        process.chdir(cwd);
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  it('continues ordinary creation through the user update', async () => {
    const { command, calls } = probe();
    command.argv = [];
    command.parse = async () => ({ flags: { 'target-dev-hub': hub } });
    command.initConfig = () => calls.push('init');
    command.createScratchOrg = () => calls.push(command.devHubAlias);
    command.updateScratchOrgUser = () => calls.push('update');
    command.stepsConfig = () => { calls.push('steps'); throw new Error('stop'); };
    await failure(command);
    expect(calls).to.deep.equal(['init', username, 'update', 'steps']);
  });
});

describe('create-only needs the generic hooks flag', () => {
  it('rejects --create-only without --skip-hardis-hooks before signup', async () => {
    const { command, calls } = probe();
    command.argv = ['--create-only', '--target-dev-hub', username];
    expect(await failure(command)).to.equal(t('scratchCreateOnlyNeedsSkipHooks'));
    expect(calls).to.have.length(0);
  });

  it('rejects --skip-hardis-hooks only supplied by a flags file', async () => {
    const { command, calls } = probe();
    command.argv = [];
    command.parse = async () => ({ flags: { 'skip-hardis-hooks': true } });
    expect(await failure(command)).to.equal(t('scratchSkipHardisHooksInvalid'));
    expect(calls).to.have.length(0);
  });
});

describe('create-only alias flag', () => {
  async function withEnvAlias(value: string | undefined, run: () => Promise<void>) {
    const previous = process.env.SCRATCH_ORG_ALIAS;
    if (value === undefined) delete process.env.SCRATCH_ORG_ALIAS;
    else process.env.SCRATCH_ORG_ALIAS = value;
    try {
      await run();
    } finally {
      if (previous === undefined) delete process.env.SCRATCH_ORG_ALIAS;
      else process.env.SCRATCH_ORG_ALIAS = previous;
    }
  }

  const bare = ['--create-only', '--skip-hardis-hooks', '--target-dev-hub', username];

  it('requires --alias on the command line', async () => {
    const { command, calls } = probe();
    command.argv = bare;
    command.parse = async () => ({ flags: { 'create-only': true, 'target-dev-hub': hub } });
    expect(await failure(command)).to.equal(t('scratchCreateOnlyAliasRequired'));
    expect(calls).to.have.length(0);
  });

  it('does not accept SCRATCH_ORG_ALIAS alone', async () => {
    await withEnvAlias(alias, async () => {
      const { command, calls } = probe();
      command.argv = bare;
      command.parse = async () => ({ flags: { 'create-only': true, 'target-dev-hub': hub } });
      expect(await failure(command)).to.equal(t('scratchCreateOnlyAliasRequired'));
      expect(calls).to.have.length(0);
    });
  });

  it('does not accept an alias that only comes from a flags file', async () => {
    const { command, calls } = probe();
    command.argv = bare;
    command.parse = async () => ({ flags: { 'create-only': true, alias, 'target-dev-hub': hub } });
    expect(await failure(command)).to.equal(t('scratchCreateOnlyAliasRequired'));
    expect(calls).to.have.length(0);
  });

  it('rejects a flags file alias that differs from the command line', async () => {
    const { command, calls } = probe();
    command.parse = async () => ({ flags: { 'create-only': true, alias: 'other', 'target-dev-hub': hub } });
    expect(await failure(command)).to.equal(t('scratchCreateOnlyInvalid'));
    expect(calls).to.have.length(0);
  });

  it('accepts the short -a form', async () => {
    const { command, calls } = probe();
    command.argv = ['--create-only', '--skip-hardis-hooks', '-a', alias, '--target-dev-hub', username];
    expect(await command.run()).to.include({ status: 0, scratchOrgAlias: alias });
    expect(calls).to.have.length(1);
  });

  it('accepts SCRATCH_ORG_ALIAS when it matches the flag', async () => {
    const { command, calls } = probe();
    const inputs = command.isolatedInputs;
    command.isolatedInputs = async (file: string) => ({ ...await inputs(file), envAlias: alias });
    expect(await command.run()).to.include({ status: 0, scratchOrgAlias: alias });
    expect(calls).to.have.length(1);
  });

  it('rejects a conflicting SCRATCH_ORG_ALIAS before signup', async () => {
    const { command, calls } = probe();
    const inputs = command.isolatedInputs;
    command.isolatedInputs = async (file: string) => ({ ...await inputs(file), envAlias: 'other-name' });
    expect(await failure(command)).to.equal(t('scratchCreateOnlyAliasConflict'));
    expect(calls).to.have.length(0);
  });

  it('applies the existing alias checks to the flag', async () => {
    for (const bad of ['bad name', '-x', 'existing', username]) {
      const { command, calls } = probe();
      command.argv = ['--create-only', '--skip-hardis-hooks', '--alias', bad, '--target-dev-hub', username];
      command.parse = async () => ({ flags: { 'create-only': true, alias: bad, 'target-dev-hub': hub } });
      const inputs = command.isolatedInputs;
      command.isolatedInputs = async (file: string) => ({ ...await inputs(file), aliases: { existing: 'x' }, defaults: [username] });
      await failure(command);
      expect(calls, bad).to.have.length(0);
    }
  });

  it('reaches normal creation with --alias outside --create-only', async () => {
    const { command, calls } = probe();
    command.argv = ['--alias', alias];
    command.parse = async () => ({ flags: { alias } });
    expect(await failure(command)).to.equal('normal initialization');
    expect(calls).to.have.length(0);
  });
});

describe('hardis:scratch:create identity keys in normal creation', () => {
  it('reads the top-level identity from the sf CLI create result', async () => {
    const { scratchOrgIdentity } = await import('../../../../src/commands/hardis/scratch/create.js');
    expect(scratchOrgIdentity({
      username: 'new', orgId: '00D000000000001AAA',
      scratchOrgInfo: { ExpirationDate: '2026-12-18' }, authFields: { devHubUsername: username },
    })).to.deep.equal({ scratchOrgId: '00D000000000001AAA', scratchOrgDevHubUsername: username, scratchOrgExpirationDate: '2026-12-18' });
  });

  it('reads the same keys from an org list entry and gives null when unknown', async () => {
    const { scratchOrgIdentity } = await import('../../../../src/commands/hardis/scratch/create.js');
    expect(scratchOrgIdentity({ orgId: '00D000000000002AAA', devHubUsername: username, expirationDate: '2026-12-19' })).to.deep.equal({
      scratchOrgId: '00D000000000002AAA', scratchOrgDevHubUsername: username, scratchOrgExpirationDate: '2026-12-19',
    });
    expect(scratchOrgIdentity(undefined)).to.deep.equal({ scratchOrgId: null, scratchOrgDevHubUsername: null, scratchOrgExpirationDate: null });
  });
});
