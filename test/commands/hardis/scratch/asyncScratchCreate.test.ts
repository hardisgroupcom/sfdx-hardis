import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { Parser } from '@oclif/core';
import { ScratchOrgCache } from '@salesforce/core';
import ScratchCreate from '../../../../src/commands/hardis/scratch/create.js';
import { asyncScratchCreate } from '../../../../src/common/utils/asyncScratchCreate.js';
import { t } from '../../../../src/common/utils/i18n.js';

describe('hardis:scratch:create asynchronous create-only', () => {
  const id = '2SR000000000001AAA';
  const username = 'hub@example.invalid';
  const alias = 'fresh';
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'scratch-job-')); });
  afterEach(() => {
    mock.restoreAll();
    rmSync(root, { recursive: true, force: true });
  });

  function fixture() {
    const cached = { hubUsername: username, alias, setDefault: false };
    mock.method(ScratchOrgCache, 'create', async () => ({ get: () => cached }));
    const record = { Id: id, Status: 'Creating' };
    const query = mock.fn(async () => ({ records: [record] }));
    const hub = {
      getUsername: () => username, getOrgId: () => 'hub', isDevHubOrg: () => true,
      getConnection: () => ({ query }),
    };
    const signup = mock.fn(async (_options: any) => ({ scratchOrgInfo: { Id: id, AuthCode: 'private' } }));
    const command = Object.assign(Object.create(ScratchCreate.prototype), {
      argv: ['--create-only', '--skip-hardis-hooks', '--alias', alias, '-v', username, '--async'],
      parse: () => Parser.parse(command.argv, { flags: {
        ...ScratchCreate.flags,
        'target-dev-hub': { ...ScratchCreate.flags['target-dev-hub'], parse: async () => hub },
      } }),
      isolatedInputs: async () => ({ project: {}, defaults: [], aliases: {}, definition: { edition: 'Developer', orgName: 'Test' } }),
      signup, scratchJobRoot: root, log: () => {},
    });
    const native = mock.fn(async (jobId, wait) => {
      assert.equal(jobId, id);
      assert.equal(wait.minutes, 0);
      return { scratchOrgInfo: record, warnings: [] } as any;
    });
    const check = (requested = id, name = alias) => asyncScratchCreate({ resume: true, 'job-id': requested },
      hub as any, name, async () => { throw new Error('unexpected signup'); }, async () => ({ verified: true }), root, native);
    return { command, signup, check, native, query, cached, record, hub };
  }

  it('rejects unsupported combinations before signup', async () => {
    const { command, signup } = fixture();
    const args = command.argv;
    for (const extra of [['--resume'], ['--job-id', id], ['--pool']]) {
      command.argv = [...args, ...extra];
      await assert.rejects(command.run());
    }
    command.argv = args.slice(1);
    await assert.rejects(command.run());
    assert.equal(signup.mock.callCount(), 0);
  });

  it('submits once, checks once per call and only finishes an active signup once', async () => {
    const { command, signup, check, native, query, record } = fixture();
    assert.deepEqual(await command.run(), { id, status: 'Queued', done: false });
    await assert.rejects(command.run());
    assert.equal(signup.mock.callCount(), 1);
    const options = signup.mock.calls[0].arguments[0];
    assert.deepEqual([options.wait.minutes, options.setDefault, options.retry, options.durationDays], [0, false, 0, 1]);
    assert.deepEqual(await check(), { id, status: 'Creating', done: false, success: false });
    assert.equal(query.mock.callCount(), 1);
    assert.equal(native.mock.callCount(), 0);
    record.Status = 'Active';
    assert.deepEqual(await check(), { id, status: 'Active', done: true, success: true, verified: true });
    await assert.rejects(check());
    assert.equal(native.mock.callCount(), 1);
  });

  it('does not expose native errors or repeat an uncertain completion', async () => {
    const { command, check, record, native } = fixture();
    await command.run();
    record.Status = 'Active';
    const canary = 'synthetic-scratch-resume-error-84e65c07';
    native.mock.mockImplementation(async () => { throw new Error(canary); });
    await assert.rejects(check(), (error: Error) => {
      assert.ok(error.message.startsWith(`scratch:create-only ${id} `));
      assert.ok(!error.message.includes(canary));
      assert.ok(error.cause instanceof Error);
      assert.equal(error.cause.message, t('scratchCreateOnlyCreated'));
      return true;
    });
    await assert.rejects(check());
    assert.equal(native.mock.callCount(), 1);
  });

  it('rejects changed hub, alias, id and unsafe native cache entries before querying', async () => {
    const { command, check, cached, hub, query } = fixture();
    await command.run();
    await assert.rejects(check('2SR000000000002AAA'));
    await assert.rejects(check(id, 'other'));
    hub.getOrgId = () => 'other';
    await assert.rejects(check());
    hub.getOrgId = () => 'hub';
    cached.hubUsername = 'other';
    await assert.rejects(check());
    cached.hubUsername = username;
    cached.alias = 'other';
    await assert.rejects(check());
    cached.alias = alias;
    cached.setDefault = true;
    await assert.rejects(check());
    assert.equal(query.mock.callCount(), 0);
  });

  it('preserves uncertain status and reports terminal failures without authorizing', async () => {
    const { command, check, record, native } = fixture();
    await command.run();
    record.Status = 'Unknown';
    await assert.rejects(check());
    record.Status = 'Error';
    assert.deepEqual(await check(), { id, status: 'Error', done: true, success: false });
    assert.equal(native.mock.callCount(), 0);
  });
});
