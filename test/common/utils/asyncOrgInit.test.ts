import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuthInfo, Connection } from '@salesforce/core';
import OrgInit from '../../../src/commands/hardis/org/init.js';
import { ActionsProvider, PrePostCommand } from '../../../src/common/actionsProvider/actionsProvider.js';
import { runAsyncOrgInit, runOrgInitToCompletion } from '../../../src/common/utils/asyncOrgInit.js';
import { t } from '../../../src/common/utils/i18n.js';
import { OrgInitRunOptions } from '../../../src/common/utils/orgInitUtils.js';
import { setupTmpDir } from './actionTestHelper.js';

describe('async org initialization', () => {
  const tmp = setupTmpDir('async-org-init');
  const original = { now: Date.now, auth: AuthInfo.create, conn: Connection.create, build: ActionsProvider.buildActionInstance };
  const run = (id?: string, org = 'test') => runAsyncOrgInit(org, options, id ? { id } : undefined, tmp.getDir());
  let options: OrgInitRunOptions;
  let now: number;
  let actions: string[];
  let onAction: (() => void) | undefined;
  let queries: string[];
  let answers: (number | Error)[];
  beforeEach(() => {
    now = original.now();
    Date.now = () => now;
    actions = [];
    onAction = undefined;
    queries = [];
    answers = [];
    options = {
      orgType: 'sandbox', phase: 'all', orgUsername: 'user@example.com',
      config: { orgInitSteps: [
        { id: 'first', command: 'private-command', waitFor: [{ soql: 'SELECT Id FROM Account', until: 'has-rows', waitTimeoutMinutes: 1 }] },
        { id: 'second', command: 'other' },
      ] },
    };
    (AuthInfo as any).create = async () => ({});
    (Connection as any).create = async () => ({
      instanceUrl: 'https://example.my.salesforce.com',
      query: async (query: string) => {
        queries.push(query);
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return { totalSize: answer ?? 0, done: true, records: [] };
      },
    });
    ActionsProvider.buildActionInstance = (async () => ({
      getAllowedWhen: () => null,
      getDefinitionErrors: async () => null,
      run: async (cmd: PrePostCommand) => {
        actions.push(cmd.id);
        onAction?.();
        return { statusCode: 'success', output: 'private-output' };
      },
    })) as any;
  });
  afterEach(() => {
    Date.now = original.now;
    AuthInfo.create = original.auth;
    Connection.create = original.conn;
    ActionsProvider.buildActionInstance = original.build;
  });

  it('preserves pending state and the requested job ID through the command', async () => {
    const previousHome = process.env.HOME;
    const previousProfile = process.env.USERPROFILE;
    const target = {
      getOrgId: () => 'sandbox-fixture',
      getUsername: () => options.orgUsername,
      getConnection: () => ({ query: async () => ({ records: [{ IsSandbox: true }] }) }),
    };
    const invoke = (flags: Record<string, unknown>) => OrgInit.prototype.run.call({
      parse: async () => ({ flags: { agent: true, 'target-org': target, ...flags } }),
    } as any) as Promise<any>;
    try {
      process.env.HOME = process.env.USERPROFILE = tmp.getDir();
      // Git membership is cached across directory changes, so branch config needs a repository here too.
      execFileSync('git', ['init', '--quiet'], { cwd: tmp.getDir() });
      writeFileSync('.sfdx-hardis.yml', JSON.stringify(options.config));
      answers = [1];
      const start = await invoke({ async: true });
      assert.equal(start.done, false);
      assert.equal(start.success, false);
      await assert.rejects(invoke({ resume: true, 'job-id': '00000000-0000-0000-0000-000000000000' }), /matching job/i);
      assert.deepEqual(actions, ['first']);
      const finish = await invoke({ resume: true, 'job-id': start.id });
      assert.equal(finish.done, true);
      assert.equal(finish.success, true);
      assert.deepEqual(actions, ['first', 'second']);
    } finally {
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
      if (previousProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = previousProfile;
    }
  });

  it('rejects scratch definition drift before continuing a pending action', async () => {
    options.orgType = 'scratch';
    options.projectScratchDef = { edition: 'Developer' };
    const { id, success } = await run();
    assert.equal(success, false);
    options.projectScratchDef.edition = 'Enterprise';
    await assert.rejects(run(id), /configuration/);
    assert.deepEqual(actions, ['first']);
    assert.equal(queries.length, 1);
  });

  it('returns full results after pending checks and matches the explicit action order', async () => {
    const previous = globalThis.jsForceConn;
    const target = process.env.SF_TARGET_ORG;
    options.config.orgInitSteps[0].waitFor[0].pollIntervalSeconds = 7;
    const conn = await Connection.create({} as any);
    answers = [0, 1];
    const pauses: number[] = [];
    const results = await runOrgInitToCompletion('test', options, conn, tmp.getDir(), async ms => {
      pauses.push(ms);
      assert.equal(globalThis.jsForceConn, previous);
      assert.equal(process.env.SF_TARGET_ORG, target);
      await assert.rejects(run());
      const other = { ...options, orgUsername: 'other@example.com', stepIds: ['second'] };
      await runOrgInitToCompletion('other', other, conn, tmp.getDir());
      assert.deepEqual(actions, ['first', 'second']);
      now += ms;
    });
    assert.deepEqual(pauses, [7000]);
    assert.deepEqual(results.map(step => step.status), ['success', 'success']);
    assert.match(results[0].output!, /private-output/);
    assert.equal(results[0].durationSeconds, 7);
    assert.deepEqual(actions, ['first', 'second', 'second']);
    actions = [];
    answers = [1];
    const start = await run();
    assert.equal(start.done, false);
    assert.deepEqual(actions, ['first']);
    assert.equal((await run(start.id)).success, true);
    assert.deepEqual(actions, results.map(step => step.id));
  });

  it('isolates legacy action targets across concurrent ordinary and explicit calls', async () => {
    const previous = globalThis.jsForceConn;
    const target = process.env.SF_TARGET_ORG;
    const other = { ...options, orgUsername: 'other@example.com', stepIds: ['second'] };
    options.stepIds = ['second'];
    const conn = await Connection.create({} as any);
    const build = ActionsProvider.buildActionInstance;
    ActionsProvider.buildActionInstance = (async (cmd: PrePostCommand) => {
      const provider = await build(cmd);
      provider!.run = async () => {
        const user = cmd.orgInitContext!.orgUsername;
        const active = globalThis.jsForceConn;
        assert.equal(active === conn, user === other.orgUsername);
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(globalThis.jsForceConn, active);
        assert.equal(process.env.SF_TARGET_ORG, user);
        return { statusCode: 'success' };
      };
      return provider;
    }) as any;
    await Promise.all([run(), runOrgInitToCompletion('other', other, conn, tmp.getDir())]);
    assert.equal(globalThis.jsForceConn, previous);
    assert.equal(process.env.SF_TARGET_ORG, target);
  });

  it('releases the reservation after timeout and skips dependent actions', async () => {
    const conn = await Connection.create({} as any);
    const execute = () => runOrgInitToCompletion('test', options, conn, tmp.getDir(), async ms => { now += ms; });
    await assert.rejects(execute(), /not met within 1 min/i);
    assert.deepEqual(actions, ['first']);
    assert.equal(queries.length, 5);
    options.config.orgInitSteps[0].allowFailure = true;
    assert.deepEqual((await execute()).map(step => step.status), ['warning', 'success']);
  });

  it('checks once, respects the interval, and advances conditions and actions in order', async () => {
    options.config.orgInitSteps[0].waitFor.push({ soql: 'SELECT Id FROM Contact', until: 'no-rows' });
    answers = [0, 1, 0];
    const { id, status } = await run();
    assert.equal(status, 'Waiting');
    assert.equal((await runAsyncOrgInit('test', options, {}, tmp.getDir())).done, false);
    assert.equal(queries.length, 1);
    const saved = readdirSync(tmp.getDir(), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile()).map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8')).join('');
    assert.doesNotMatch(saved, /private-|SELECT|user@example/);
    now += 15000;
    assert.equal((await run(id)).status, 'Waiting');
    assert.equal(queries.length, 2);
    assert.equal((await run(id)).status, 'InProgress');
    assert.match(queries[2], /Contact/);
    assert.deepEqual(actions, ['first']);
    assert.equal((await run(id)).success, true);
    await assert.rejects(run(id));
    assert.deepEqual(actions, ['first', 'second']);
  });

  it('binds org, user, plan and selected steps, restoring the original selection on resume', async () => {
    options.config.orgInitSteps[1].id = 'third';
    options.stepIds = ['first'];
    const { id } = await run();
    await assert.rejects(run(id, 'other'));
    options.stepIds = ['third'];
    await assert.rejects(run(id), /selection/);
    delete options.stepIds;
    options.config.changed = true;
    await assert.rejects(run(id), /configuration/);
    delete options.config.changed;
    options.orgUsername = 'other@example.com';
    await assert.rejects(run(id), /target user/);
    options.orgUsername = 'user@example.com';
    now += 15000;
    answers = [1];
    assert.equal((await run(id)).done, true);
    assert.deepEqual(actions, ['first']);
  });

  it('records the final action before claiming completion and refuses to replay it', async () => {
    answers = [1];
    const { id } = await run();
    const job = readdirSync(tmp.getDir(), { recursive: true, withFileTypes: true })
      .find(entry => entry.name === 'job');
    assert.ok(job);
    const claim = join(job.parentPath, 'completing');
    // Simulate losing the completion claim after the last action has started.
    onAction = () => writeFileSync(claim, 'other-runner', { flag: 'wx' });
    await assert.rejects(run(id), { message: `${id} Succeeded - ${t('asyncJobClaimed')}` });
    assert.equal(readFileSync(claim, 'utf8'), 'other-runner');
    onAction = undefined;
    rmSync(claim);
    const running = join(tmp.getDir(), `init-${id}.json.running`);
    assert.deepEqual(JSON.parse(readFileSync(running, 'utf8')), { statuses: ['success', 'success'] });
    await assert.rejects(run(id), /interrupted/);
    assert.deepEqual(actions, ['first', 'second']);
  });

  it('refuses an interrupted action', async () => {
    const { id } = await run();
    const path = join(tmp.getDir(), `init-${id}.json`);
    renameSync(path, path + '.running');
    await assert.rejects(run(id), /interrupted/);
    assert.deepEqual(actions, ['first']);
  });

  it('allows only one concurrent resume to start the next action', async () => {
    answers = [1];
    const { id } = await run();
    const attempts = await Promise.allSettled([run(id), run(id)]);
    assert.equal(attempts.filter((item) => item.status === 'fulfilled').length, 1);
    assert.deepEqual(actions, ['first', 'second']);
  });

  it('allows retry after connection setup fails before an action', async () => {
    answers = [1];
    const { id } = await run();
    const create = Connection.create;
    (Connection as any).create = async () => { throw new Error('offline'); };
    await assert.rejects(run(id), /offline/);
    Connection.create = create;
    assert.equal((await run(id)).success, true);
    assert.deepEqual(actions, ['first', 'second']);
  });

  it('fails an expired condition without querying or starting dependent work', async () => {
    const { id } = await run();
    now += 60001;
    await assert.rejects(run(id), /not met within 1 min/i);
    assert.equal(queries.length, 1);
    assert.deepEqual(actions, ['first']);
  });

  it('persists consecutive transient failures and resets them on a successful read', async () => {
    options.config.orgInitSteps[0].waitFor[0].waitTimeoutMinutes = 2;
    const error = new Error('network');
    answers = [error, error, 0, error, error, error];
    const { id } = await run();
    for (let i = 0; i < 4; i++) {
      now += 15000;
      assert.equal((await run(id)).done, false);
    }
    now += 15000;
    await assert.rejects(run(id), /network/);
    assert.deepEqual(actions, ['first']);
  });

  it('applies allowFailure immediately on permanent errors', async () => {
    options.config.orgInitSteps[0].allowFailure = true;
    answers = [Object.assign(new Error('bad field'), { errorCode: 'INVALID_FIELD' })];
    const { id, status } = await run();
    assert.equal(status, 'InProgress');
    const progress = JSON.parse(readFileSync(join(tmp.getDir(), `init-${id}.json`), 'utf8'));
    assert.deepEqual(progress.statuses, ['warning']);
    assert.equal((await run(id)).success, true);
    assert.deepEqual(actions, ['first', 'second']);
  });
});
