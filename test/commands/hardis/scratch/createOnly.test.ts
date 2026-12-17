import { Parser } from '@oclif/core';
import { expect } from 'chai';
import ScratchCreate from '../../../../src/commands/hardis/scratch/create.js';
import { PROJECT_SCRATCH_DEF_FILE } from '../../../../src/common/utils/orgInitUtils.js';

const username = 'hub@example.invalid';
const alias = 'fresh-test';
const hub = { getUsername: () => username, isDevHubOrg: () => true };
const definition = { edition: 'Developer', orgName: 'Example' };

function probe() {
  const calls: any[] = [];
  const command = Object.assign(Object.create(ScratchCreate.prototype), {
    argv: ['--create-only', '--target-dev-hub', username],
    parse: async () => ({ flags: { 'create-only': true, 'target-dev-hub': hub } }),
    initConfig: () => { throw new Error('normal initialization'); },
    configInfo: { poolConfig: {}, scratchOrgSnapshot: {}, orgInitSteps: [] },
    isolatedInputs: async (file: string) => {
      expect(file).to.equal(PROJECT_SCRATCH_DEF_FILE);
      return { alias, configuredHub: username, aliases: {}, definition };
    },
    isolatedAliasOwner: async () => 'new',
    signup: async (options: any) => {
      calls.push(options);
      return { username: 'new', scratchOrgInfo: { SignupUsername: 'new' }, authFields: { username: 'new', devHubUsername: username, accessToken: 'sensitive' } };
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
  it('signs up once without defaults and returns no credentials', async () => {
    const { command, calls } = probe();
    expect(await command.run()).to.deep.equal({ created: true });
    expect(calls).to.deep.equal([{ alias, hubOrg: hub, orgConfig: definition, setDefault: false, retry: 0, durationDays: 1 }]);
  });

  for (const invalid of [{ aliases: { [alias]: 'existing' } }, { configuredHub: 'other' }, { alias: '' },
    { definition: {} }, { definition: { ...definition, snapshot: 'old' } }]) {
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

  it('reports an alias pointing at a different org as uncertain', async () => {
    const { command, calls } = probe();
    command.isolatedAliasOwner = async () => 'other';
    expect(await failure(command)).to.match(/manual/i);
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
      const options = { argv: ['--create-only'], ...(path.startsWith('init/') ? { id } : { Command: { id } }),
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
    expect(await command.run()).to.deep.equal({ created: true });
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
