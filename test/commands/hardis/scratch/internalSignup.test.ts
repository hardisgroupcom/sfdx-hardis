import { strict as assert } from 'node:assert';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { Parser } from '@oclif/core';
import { Config, ScratchOrgCache } from '@salesforce/core';
import ScratchCreate from '../../../../src/commands/hardis/scratch/create.js';
import { asyncScratchCreate } from '../../../../src/common/utils/asyncScratchCreate.js';

describe('scratch signup with synchronous callers', () => {
  const username = 'hub@example.invalid';
  let root: string;
  const cache = new Map();
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'signup-'));
    mock.method(ScratchOrgCache, 'create', async () => cache);
  });
  afterEach(() => {
    mock.restoreAll();
    cache.clear();
    rmSync(root, { recursive: true, force: true });
  });

  function fixture(alias: string, id: string, states: string[]) {
    let notify!: () => void;
    const queried = new Promise<void>((resolve) => { notify = resolve; });
    const query = mock.fn(async () => {
      notify();
      return { records: [{ Id: id, Status: states.shift() }] };
    });
    const hub = {
      getUsername: () => username, getOrgId: () => 'hub', isDevHubOrg: () => true,
      getConnection: () => ({ query }),
    };
    const signup = mock.fn(async (options: any) => {
      cache.set(id, { hubUsername: username, alias, setDefault: options.setDefault, definitionjson: options.orgConfig });
      return { scratchOrgInfo: { Id: id } };
    });
    const resume = mock.fn(async (job: string, wait: any) => {
      assert.equal(job, id);
      assert.equal(wait.minutes, 0);
      return {
        username: alias, scratchOrgInfo: { Id: id, Status: 'Active', Username: alias },
        authFields: { username: alias, devHubUsername: username, accessToken: 'private' },
      };
    });
    const command = Object.assign(Object.create(ScratchCreate.prototype), {
      argv: ['--create-only', '--skip-hardis-hooks', '--alias', alias, '-v', username],
      parse: async () => ({ flags: { 'create-only': true, alias, 'target-dev-hub': hub } }),
      isolatedInputs: async () => ({ project: {}, defaults: [], aliases: {}, definition: { edition: 'Developer', orgName: 'Test' } }),
      isolatedAliasOwner: async () => alias,
      signup, resumeSignup: resume, scratchJobRoot: root, scratchOrgAlias: alias, scratchOrgDuration: 7,
    });
    return { command, signup, query, resume, hub, queried };
  }

  it('allows a second alias to finish while the first waits and rejects duplicates', async () => {
    const first = fixture('first', '2SR000000000001AAA', ['Creating', 'Active']);
    const second = fixture('second', '2SR000000000002AAA', ['Active']);
    const pending = first.command.run();
    await Promise.race([pending, first.queried]);
    await assert.rejects(first.command.run());
    await assert.doesNotReject(async () => {
      const result = await second.command.run();
      assert.equal(first.resume.mock.callCount(), 0);
      assert.equal(result.status, 0);
      assert.equal(result.scratchOrgUsername, 'second');
      assert.equal(JSON.stringify(result).includes('private'), false);
    });
    assert.equal((await pending).scratchOrgUsername, 'first');
    assert.equal(first.signup.mock.callCount(), 1);
    assert.equal(first.signup.mock.calls[0].arguments[0].wait.minutes, 0);
    assert.equal(first.resume.mock.callCount(), 1);
  });

  it('preserves duration and definition without switching the default during normal signup', async () => {
    const { command, signup, hub, resume } = fixture('normal', '2SR000000000003AAA', ['Active']);
    const definition = { snapshot: 'test' };
    const created = await command.signupAndWait(hub, 'normal', definition, true);
    const options = signup.mock.calls[0].arguments[0];
    assert.deepEqual([options.wait.minutes, options.durationDays, options.retry, options.setDefault], [0, 7, 0, false]);
    assert.equal(options.orgConfig, definition);
    assert.equal(created.username, 'normal');
    assert.equal(resume.mock.callCount(), 1);
  });

  it('keeps a timed-out signup reserved and allows explicit recovery without another submission', async () => {
    const id = '2SR000000000004AAA';
    const { hub, resume, query } = fixture('pending', id, ['New', 'Active']);
    cache.set(id, { hubUsername: username, alias: 'pending', setDefault: false });
    const submit = mock.fn(async () => id);
    const finish = mock.fn(async () => ({}));
    const run = (recover = false) => asyncScratchCreate({ waitMinutes: 0, resume: recover },
      hub as any, 'pending', submit, finish, root, resume as any);
    await assert.rejects(run(), (error: Error) => error.message.includes(id));
    await assert.rejects(run());
    assert.equal(query.mock.callCount(), 1);
    assert.equal(resume.mock.callCount(), 0);
    assert.equal(finish.mock.callCount(), 0);
    assert.equal((await run(true)).done, true);
    assert.equal(submit.mock.callCount(), 1);
    assert.equal(finish.mock.callCount(), 1);
  });

  it('recovers only the saved ordinary signup with unchanged scope and fresh cache, once', async () => {
    const id = '2SR000000000007AAA';
    const { command, signup, resume, hub, query } = fixture('normal', id, ['Creating']);
    const definition = { username: 'normal', adminEmail: 'private' };
    command.pool = false;
    const run = (job?: string) => command.signupAndWait(hub, 'normal', definition, true, job);
    const previous = process.env.SCRATCH_ORG_WAIT;
    try {
      process.env.SCRATCH_ORG_WAIT = '0';
      await assert.rejects(run(), /--resume --job-id 2SR000000000007AAA/);
    } finally {
      if (previous === undefined) delete process.env.SCRATCH_ORG_WAIT;
      else process.env.SCRATCH_ORG_WAIT = previous;
    }
    await assert.rejects(run());
    await assert.rejects(run('2SR000000000008AAA'));
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      const path = join(root, file);
      if (statSync(path).isFile()) assert.doesNotMatch(readFileSync(path, 'utf8'), /private|normal|hub@example/);
    }
    command.configInfo = { scratchOrgInit: ['changed'] };
    await assert.rejects(run(id));
    command.configInfo = undefined;
    command.scratchOrgDuration = 8;
    await assert.rejects(run(id));
    command.scratchOrgDuration = 7;
    const saved = cache.get(id);
    cache.delete(id);
    await assert.rejects(run(id));
    cache.set(id, { ...saved, definitionjson: {} });
    await assert.rejects(run(id));
    cache.set(id, saved);
    await assert.rejects(run(id)); // Alias already owned
    command.isolatedAliasOwner = async () => null;
    const active = { Id: id, Status: 'Active', Username: 'normal', ScratchOrg: '00D000000000001' };
    query.mock.mockImplementation(async () => {
      cache.delete(id);
      return { records: [active] };
    });
    await assert.rejects(run(id));
    cache.set(id, saved);
    query.mock.mockImplementationOnce(async () => ({ records: [{ Id: id, Status: 'Creating' }] }));
    await assert.rejects(run(id), (error: Error) => error.message.includes(`--resume --job-id ${id}`));
    assert.equal(resume.mock.callCount(), 0);
    query.mock.mockImplementation(async () => ({ records: [{ ...active, Username: 'other' }] }));
    await assert.rejects(run(id));
    assert.equal(resume.mock.callCount(), 0);
    query.mock.mockImplementationOnce(async () => {
      command.isolatedAliasOwner = async () => 'other';
      return { records: [active] };
    });
    await assert.rejects(run(id));
    assert.equal(resume.mock.callCount(), 0);
    command.isolatedAliasOwner = async () => null;
    query.mock.mockImplementation(async () => ({ records: [active] }));
    resume.mock.mockImplementationOnce(async () => {
      command.isolatedAliasOwner = async () => 'normal';
      return { username: 'normal', scratchOrgInfo: { Id: id, Status: 'Active', Username: 'normal' },
        authFields: { username: 'normal', devHubUsername: username, accessToken: 'private', orgId: active.ScratchOrg } };
    });
    const actions: string[] = [];
    mock.method(Config, 'create', async (options: { isGlobal: boolean }) => ({
      set: (name: string, value: string) => actions.push(`${name}=${value}`),
      write: async () => actions.push(options.isGlobal ? 'global write' : 'write'),
    }));
    command.argv = ['--alias', 'normal', '-v', username, '--resume', '--job-id', id];
    command.parse = () => Parser.parse(command.argv, { flags: {
      ...ScratchCreate.flags, 'target-dev-hub': { ...ScratchCreate.flags['target-dev-hub'], parse: async () => hub },
    } });
    command.initConfig = () => {};
    command.createScratchOrg = async (flags: any) => {
      command.scratchOrgUsername = (await run(flags['job-id'])).username;
      command.createdNewOrg = true;
    };
    command.updateScratchOrgUser = () => actions.push('update');
    command.stepsConfig = () => { actions.push('setup'); return { orgInitSteps: [] }; };
    assert.equal((await command.run()).scratchOrgUsername, 'normal');
    await assert.rejects(command.run());
    assert.deepEqual(actions, ['update', 'setup', 'target-org=normal', 'write']);
    assert.equal(signup.mock.callCount(), 1);
    assert.equal(resume.mock.callCount(), 1);
  });

  it('leaves defaults alone when setup changes the alias owner', async () => {
    const { command, hub } = fixture('changed', '2SR'.padEnd(18, '1'), []);
    command.argv = ['--alias', 'changed'];
    command.parse = async () => ({ flags: { alias: 'changed', 'target-dev-hub': hub } });
    command.initConfig = () => {};
    command.createScratchOrg = () => {
      command.scratchOrgUsername = 'changed';
      command.createdNewOrg = true;
    };
    command.updateScratchOrgUser = () => {};
    command.stepsConfig = () => {
      command.isolatedAliasOwner = async () => 'other';
      return { orgInitSteps: [] };
    };
    const config = mock.method(Config, 'create', async () => ({ set() {}, async write() {} }));
    await assert.rejects(command.run());
    assert.equal(config.mock.callCount(), 0);
  });

  for (const mismatch of ['hub', 'org', 'auth username', 'signup username'] as const) {
    it(`rejects a mismatched ${mismatch} and never retries completion`, async () => {
      const id = '2SR'.padEnd(18, '2');
      const alias = 'recovered';
      const { hub, signup, query, resume } = fixture(alias, id, []);
      const definition = { username: alias };
      let owner: string | null = null;
      const ordinary = { definition, duration: 1, setup: [], aliasOwner: async () => owner };
      const active = { Id: id, Status: 'Active', Username: alias, ScratchOrg: '00D'.padEnd(15, '1') };
      query.mock.mockImplementation(async () => ({ records: [active] }));
      resume.mock.mockImplementation(async () => {
        owner = alias;
        return {
          username: alias,
          scratchOrgInfo: { ...active, Username: mismatch === 'signup username' ? 'other' : alias },
          authFields: {
            username: mismatch === 'auth username' ? 'other' : alias,
            devHubUsername: mismatch === 'hub' ? 'other' : username,
            orgId: mismatch === 'org' ? '00D'.padEnd(15, '2') : active.ScratchOrg,
            accessToken: '',
          },
        };
      });
      const finish = mock.fn(async () => ({}));
      const run = (recover: boolean) => asyncScratchCreate({
        ordinary, async: !recover, resume: recover, 'job-id': recover ? id : undefined,
      }, hub as any, alias, async () => (await signup({ orgConfig: definition, setDefault: false })).scratchOrgInfo.Id,
      finish, root, resume as any);
      await run(false);
      await assert.rejects(run(true));
      assert.equal(finish.mock.callCount(), 0);
      owner = null;
      await assert.rejects(run(true));
      assert.equal(resume.mock.callCount(), 1);
      assert.equal(signup.mock.callCount(), 1);
    });
  }

  it('reports a signup limit without leaking the response or attempting authorization', async () => {
    const { command, signup, hub, resume } = fixture('limited', '2SR000000000006AAA', []);
    signup.mock.mockImplementation(async () => { throw new Error('LIMIT_EXCEEDED private'); });
    await assert.rejects(command.signupAndWait(hub, 'limited', {}, true), { message: 'LIMIT_EXCEEDED' });
    assert.equal(signup.mock.callCount(), 1);
    assert.equal(resume.mock.callCount(), 0);
  });

  for (const status of ['Deleted', 'Error', 'Unknown']) {
    it(`does not authorize or replay signup after status ${status}`, async () => {
      const { command, signup, resume } = fixture('failed', '2SR000000000005AAA', [status]);
      await assert.rejects(command.run());
      assert.equal(signup.mock.callCount(), 1);
      assert.equal(resume.mock.callCount(), 0);
    });
  }
});
