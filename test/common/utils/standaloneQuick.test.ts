import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { t } from '../../../src/common/utils/i18n.js';
import { AsyncJob } from "../../../src/common/utils/asyncJob.js";
import { commandSignal } from "../../../src/common/utils/asyncCommand.js";
import { actionConnection, deployHookUsername } from '../../../src/common/utils/deployHookTarget.js';
import { MetadataApiDeploy } from "@salesforce/source-deploy-retrieve";
import assert from 'node:assert/strict';
import { Parser } from "@oclif/core";
import Quick from '../../../src/commands/hardis/project/deploy/quick.js';

describe('standalone Quick target binding', () => {
  const roots: string[] = [];
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
  const id = '0Af000000000001AAA';
  const deploy = '0Af000000000002AAA';
  const username = 'target';
  const orgId = '00D000000000001';
  it('parses native selector names and rejects conflicts without resolving an org', async () => {
    const flags = { ...Quick.flags };
    delete flags['target-org'];
    delete flags["api-version"];
    const parse = (argv: string[]) => Parser.parse(argv, { flags, strict: true });
    assert.equal((await parse(['--job-id', id, '--async'])).flags['job-id'], id);
    assert.equal((await parse(['-r', '-w', '2'])).flags['use-most-recent'], true);
    await assert.rejects(parse(['-i', id, '--use-most-recent']));
    await assert.rejects(parse([]));
    assert.equal((await parse(["--resume"])).flags.resume, true);
    assert.equal((await parse(["--resume", "-i", deploy])).flags["job-id"], deploy);
    for (const args of [["-r"], ["--async"], ["--wait", "2"]]) await assert.rejects(parse(["--resume", ...args]));
    await assert.rejects(parse(['-i', id, '--async', '--wait', '2']));
  });
  function fixture() {
    const events: string[] = [];
    const identity = { username, organization_id: orgId };
    const timestamp = new Date().toISOString();
    const entry = { timestamp, 'target-org': username, 'dry-run': true };
    const cache: Record<string, any> = { [id]: entry };
    const check = { id, checkOnly: true, done: true, success: true, status: 'Succeeded', completedDate: timestamp };
    const connection = {
      identity: async () => identity, getUsername: () => username,
      metadata: {
        checkDeployStatus: async (requested: string) => { events.push('read ' + requested); return check; },
        deployRecentValidation: async ({ id: validation, rest }) => {
          events.push('submit ' + validation);
          assert.equal(rest, true);
          return deploy;
        },
      },
    };
    const org: any = { getUsername: () => username, getOrgId: () => orgId, getConnection: () => connection };
    const root = mkdtempSync(join(tmpdir(), 'quick-test-'));
    roots.push(root);
    const run = async (flags: Record<string, any> = { 'job-id': id }, hook = () => {}) => {
      const cmd: any = new Quick(['--json'], { bin: 'sf' } as any);
      cmd.jobsRoot = root;
      cmd.parse = async () => ({ flags: { ...flags, 'target-org': org, async: true } });
      cmd.configAggregator = { getInfo: () => ({ value: 'true' }) };
      cmd.log = () => {};
      cmd.services = {
        readSfDeployCache: () => cache,
        setConnectionVariables: async conn => assert.equal(conn, connection),
        executePrePostCommands: async () => { events.push('pre'); hook(); },
      };
      return (await cmd.run()).outputstring;
    };
    return { root, org, cache, entry, events, check, connection, identity, run };
  }

  it('rejects cached foreign usernames, aliases and real deployments before hooks', async () => {
    for (const change of [{ 'target-org': 'other' }, { 'target-org': 'old-alias' }, { 'dry-run': false }]) {
      const f = fixture();
      Object.assign(f.entry, change);
      await assert.rejects(f.run());
      assert.deepEqual(f.events, []);
    }
  });

  it('rejects ambiguous selectors, short matches, expired, missing and tied latest entries', async () => {
    const recent = { 'use-most-recent': true };
    const f = fixture();
    await assert.rejects(f.run({ ...recent, 'job-id': id }));
    await assert.rejects(f.run({}));
    f.cache[deploy] = { ...f.entry };
    await assert.rejects(f.run(recent));
    delete f.cache[deploy];
    f.cache[id.slice(0, 15) + 'BBB'] = f.entry;
    await assert.rejects(f.run({ 'job-id': id.slice(0, 15) }));
    f.entry.timestamp = new Date(0).toISOString();
    await assert.rejects(f.run(recent));
    f.entry.timestamp = 'invalid';
    await assert.rejects(f.run(recent));
    delete f.cache[id];
    delete f.cache[id.slice(0, 15) + 'BBB'];
    await assert.rejects(f.run(recent));
    assert.deepEqual(f.events, []);
  });

  it('requires live identity and a matching successful recent validation before pre', async () => {
    const stale = fixture();
    stale.identity.organization_id = '00D000000000002';
    await assert.rejects(stale.run());
    assert.deepEqual(stale.events, []);
    for (const change of [{ id: deploy }, { done: false }, { status: 'Failed' }, { success: false },
      { checkOnly: false }, { completedDate: new Date(0).toISOString() }]) {
      const f = fixture();
      Object.assign(f.check, change);
      await assert.rejects(f.run());
      assert.deepEqual(f.events, ['read ' + id]);
    }
  });

  it('pins the global latest validation across a cache replacement during pre', async () => {
    const f = fixture();
    const result = await f.run({ 'use-most-recent': true }, () => {
      f.entry['target-org'] = 'other';
      f.cache[deploy] = f.entry;
    });
    assert.equal(result.id, deploy);
    assert.deepEqual(f.events, ['read ' + id, 'pre', 'submit ' + id]);
  });

  it('accepts uncached short IDs only through the verified status response', async () => {
    const f = fixture();
    delete f.cache[id];
    await f.run({ 'job-id': id.slice(0, 15) });
    assert.deepEqual(f.events, ['read ' + id.slice(0, 15), 'pre', 'submit ' + id]);
  });

  it('stops if identity changes during hooks', async () => {
    const f = fixture();
    await assert.rejects(f.run(undefined, () => { f.identity.username = 'other'; }));
    assert.deepEqual(f.events, ['read ' + id, 'pre']);
  });

  it('never replays an uncertain submission', async () => {
    const f = fixture();
    f.connection.metadata.deployRecentValidation = async () => { f.events.push('submit'); throw new Error('timeout'); };
    await assert.rejects(f.run(), (error: any) => error.name === "QuickDeploySubmissionUnknown" && error.cause.message === "timeout");
    assert.deepEqual(f.events, ['read ' + id, 'pre', 'submit']);
  });

  function command() {
    const f = fixture();
    const cmd: any = new Quick(['--json'], { bin: 'sf' } as any);
    cmd.jobsRoot = f.root;
    const flags: Record<string, any> = { 'target-org': f.org, 'job-id': id, wait: 2, async: false };
    const response = { id: deploy, checkOnly: false, done: true, success: true, status: 'Succeeded' };
    const logs: string[] = [];
    let json: any;
    cmd.parse = async () => ({ flags });
    cmd.configAggregator = { getInfo: () => ({ value: 'true' }) };
    cmd.log = (line: string) => logs.push(line);
    cmd.logJson = (value: unknown) => { json = JSON.parse(JSON.stringify(value)); };
    cmd.spinner = { stop: () => {} };
    const poll = cmd.services.poll;
    cmd.services = {
      readSfDeployCache: () => f.cache,
      setConnectionVariables: async (conn: unknown) => assert.equal(conn, f.connection),
      executePrePostCommands: async (name: string) => {
        assert.equal(deployHookUsername(), username);
        assert.equal(actionConnection(), f.connection);
        f.events.push(name);
      },
      generateApexCoverageOutputFile: async () => f.events.push('coverage'),
      emitWrappedDeployRunEvent: async () => f.events.push('event'),
      handlePostDeploymentNotifications: async () => f.events.push('notify'),
      analyzeDeployErrorLogs: async () => ({ errLog: 'failed' }),
      poll: async (conn: unknown, job: string, rest: boolean, wait: number) => {
        assert.equal(conn, f.connection);
        assert.deepEqual([job, rest, wait], [deploy, true, 2]);
        return { response };
      },
    };
    const failure = async () => {
      await assert.rejects(cmd.run().catch((error: Error) => cmd.catch(error)));
      assert.equal(process.exitCode, 1);
      assert.equal(json.status, 1);
      assert.equal(json.exitCode, 1);
      if (!json.data?.id) assert.doesNotMatch(json.message, /--resume/);
      return json;
    };
    return { ...f, flags, cmd, response, failure, logs, poll };
  }

  it("rejects another start before hooks while Quick is pending", async () => {
    const f = command();
    f.flags.async = true;
    await f.cmd.run();
    await assert.rejects(f.cmd.run(), /quick.*0Af/);
    assert.deepEqual(f.events, submitted);
  });

  const submitted = ['read ' + id, 'commandsPreDeploy', 'submit ' + id];
  const report = 'sf project deploy report --job-id ' + deploy + ' --target-org ' + username;
  const recovery = 'sf hardis:project:deploy:quick --resume --job-id ' + deploy + ' --target-org ' + username;
  const originalExit = process.exitCode;
  afterEach(() => { process.exitCode = originalExit; });

  it('never reports a validation or guesses a deployment after uncertain submission', async () => {
    for (const result of [undefined, '', 'invalid', id, id.slice(0, 15), id.slice(0, 15) + 'BBB']) {
      const f = command();
      f.connection.metadata.deployRecentValidation = async () => {
        f.events.push('submit ' + id);
        if (result === undefined) throw new Error('reset');
        return result;
      };
      const json = await f.failure();
      assert.deepEqual(json.data, { validation: id, username });
      assert.ok(json.message.includes(username) && json.message.includes(id));
      assert.doesNotMatch(json.message, /deploy report/);
      assert.deepEqual(f.logs, []);
      await assert.rejects(f.cmd.run());
      Object.assign(f.flags, { resume: true, "job-id": deploy });
      await assert.rejects(f.cmd.run());
      assert.deepEqual(f.events, submitted);
    }
  });

  it('preserves the exact report target in error JSON on timeout, mismatch or nonterminal status', async () => {
    for (const change of [null, { id }, { checkOnly: true }, { done: false }, { status: 'InProgress' }]) {
      const f = command();
      if (change) Object.assign(f.response, change);
      else f.cmd.services.poll = async () => { throw new Error('timeout'); };
      const json = await f.failure();
      assert.deepEqual(json.data, { id: deploy, username, validation: id });
      assert.ok(json.message.includes(report));
      assert.ok(json.message.includes(recovery));
      if (!change) assert.match(json.cause, /timeout/);
      assert.deepEqual(f.events, submitted);
    }
  });

  it('prints the bound report command without polling or completion on async acceptance', async () => {
    const f = command();
    f.flags.async = true;
    f.cmd.services.poll = async () => assert.fail('unexpected poll');
    assert.deepEqual(await f.cmd.run(), { outputstring: { id: deploy, done: false } });
    assert.deepEqual(f.logs, [report, recovery]);
    assert.deepEqual(f.events, submitted);
  });

  it('runs completion only for terminal deployments and notifies only on success', async () => {
    for (const status of ['Succeeded', 'SucceededPartial', 'Failed', 'Canceled', 'FinalizingFailed']) {
      const f = command();
      f.response.status = status;
      f.response.success = status === 'Succeeded';
      assert.deepEqual(await f.cmd.run(), { outputstring: f.response });
      assert.equal(process.exitCode, f.response.success ? 0 : status === 'SucceededPartial' ? 68 : 1);
      assert.deepEqual(f.events, [...submitted, 'coverage', 'event', 'commandsPostDeploy', ...(f.response.success ? ['notify'] : [])]);
    }
  });

  it('retains identity and validation read causes without replay', async () => {
    for (const step of ['identity', 'status']) {
      const f = fixture();
      const cause = new Error('offline');
      const fail = async () => { f.events.push(step); throw cause; };
      if (step === 'identity') f.connection.identity = fail;
      else f.connection.metadata.checkDeployStatus = fail;
      await assert.rejects(f.run(), (error: any) => error.cause === cause);
      assert.deepEqual(f.events, [step]);
    }
  });

  it('keeps the accepted job when SDR polling throws on the pinned connection', async () => {
    const f = command();
    f.cmd.services.poll = f.poll;
    const original = MetadataApiDeploy.prototype.pollStatus;
    let calls = 0;
    try {
      MetadataApiDeploy.prototype.pollStatus = async function (this: any, options: any) {
        calls++;
        assert.equal(this.options.usernameOrConnection, f.connection);
        assert.equal(this.options.id, deploy);
        assert.equal(this.options.apiOptions.rest, true);
        assert.equal(options.timeout.minutes, 2);
        throw new Error('synthetic SDR timeout');
      };
      const json = await f.failure();
      assert.match(json.cause, /synthetic SDR timeout/);
      assert.equal(json.data.id, deploy);
      assert.equal(calls, 1);
      assert.deepEqual(f.events, submitted);
    } finally {
      MetadataApiDeploy.prototype.pollStatus = original;
    }
  });

  function recover(f: ReturnType<typeof command>) {
    Object.assign(f.flags, { async: false, resume: true, 'job-id': deploy });
    f.cmd.services.readSfDeployCache = () => assert.fail('resume consulted cache');
    f.connection.metadata.checkDeployStatus = async requested => {
      f.events.push('report ' + requested);
      assert.equal(requested, deploy);
      return { ...f.response, completedDate: f.check.completedDate };
    };
  }

  it('recovers Quick in a later CI run only with the exact terminal deployment and skips completion', async () => {
    const saved = { ...process.env };
    const ci = { GITHUB_REPOSITORY_ID: 'fixture', GITHUB_REF: 'refs/heads/main', GITHUB_RUN_ID: '1' };
    try {
      Object.assign(process.env, ci);
      const f = command();
      f.flags.async = true;
      await f.cmd.run();
      recover(f);
      const install = new AsyncJob('another-org', 'package:install', () => true, f.root);
      await install.start({}, async () => {}, async () => 'install');
      process.env.GITHUB_RUN_ID = '2';
      let reports = 0;
      await assert.rejects(install.resume(undefined, async job => {
        reports++;
        return { ...f.response, id: job };
      }, async () => assert.fail()));
      assert.equal(reports, 0);
      process.env.GITHUB_RUN_ID = '1';
      await install.resume('install', async job => ({ ...f.response, id: job }), async () => {});
      process.env.GITHUB_RUN_ID = '2';
      for (const wrong of [id, deploy.slice(0, 15)]) {
        f.flags['job-id'] = wrong;
        await assert.rejects(f.cmd.run());
      }
      f.flags['job-id'] = deploy;
      f.org.getUsername = f.connection.getUsername = () => 'other';
      f.identity.username = 'other';
      await assert.rejects(f.cmd.run());
      f.org.getUsername = f.connection.getUsername = () => username;
      f.identity.username = username;
      assert.deepEqual(f.events, submitted);

      Object.assign(f.response, { done: false, success: false, status: 'InProgress' });
      assert.equal((await f.cmd.run()).outputstring.done, false);
      Object.assign(f.response, { done: true, success: true, status: 'Succeeded' });
      delete f.flags['job-id'];
      await f.cmd.run();
      assert.equal(f.logs.at(-1), recovery);
      f.flags['job-id'] = deploy;
      await assert.rejects(f.cmd.run(), error => error instanceof Error && error.message.includes(t('asyncJobSkipped')));
      assert.deepEqual(readdirSync(f.root), []);
      await assert.rejects(f.cmd.run());
      assert.deepEqual(f.events, [...submitted, ...Array(3).fill('report ' + deploy)]);
    } finally {
      for (const key of Object.keys(ci)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });

  it('shares the org slot with package installation in both directions, including during pre', async () => {
    const f = command();
    f.org.getOrgId = () => orgId + 'AAA';
    const install = new AsyncJob(orgId, 'package:install', () => true, f.root);
    const start = () => install.start({}, async () => {}, async () => 'install');
    await start();
    await assert.rejects(f.cmd.run(), /package:install/);
    assert.deepEqual(f.events, []);
    await install.resume('install', async job => ({ ...f.response, id: job }), async () => {});
    f.flags.async = true;
    f.cmd.services.executePrePostCommands = async () => { await assert.rejects(start()); };
    await f.cmd.run();
    await assert.rejects(start(), /quick.*0Af/);
  });

  it('binds recovery to the submitted deployment, username and live org, with no replay', async () => {
    const f = command();
    f.flags.async = true;
    await f.cmd.run();
    recover(f);
    for (const wrong of [id, deploy.slice(0, 15), '0Af000000000003AAA']) {
      f.flags['job-id'] = wrong;
      await assert.rejects(f.cmd.run());
    }
    f.flags['job-id'] = deploy;
    f.org.getUsername = () => 'other';
    f.connection.getUsername = () => 'other';
    f.identity.username = 'other';
    await assert.rejects(f.cmd.run());
    f.org.getUsername = f.connection.getUsername = () => username;
    f.identity.username = username;
    f.identity.organization_id = '00D000000000002';
    await assert.rejects(f.cmd.run());
    assert.deepEqual(f.events, submitted);
    f.identity.organization_id = orgId;
    delete f.flags['job-id'];
    Object.assign(f.response, { done: false, success: false, status: 'InProgress' });
    await assert.doesNotReject(async () => assert.equal((await f.cmd.run()).outputstring.done, false));
    Object.assign(f.response, { done: true, success: true, status: 'Succeeded' });
    f.flags['job-id'] = deploy;
    const results = await Promise.allSettled([f.cmd.run(), f.cmd.run()]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    await assert.rejects(f.cmd.run());
    assert.deepEqual(f.events.filter(event => !event.startsWith('report ')),
      [...submitted, 'coverage', 'event', 'commandsPostDeploy', 'notify']);
  });

  it('resumes a foreground timeout and keeps failed completion reserved even for canceled jobs', async () => {
    const f = command();
    f.cmd.services.poll = async () => { throw new Error('timeout'); };
    await assert.rejects(f.cmd.run(), /--resume/);
    recover(f);
    Object.assign(f.response, { status: 'Canceled', success: false });
    f.cmd.services.executePrePostCommands = async () => { f.events.push('post'); throw new Error('post failed'); };
    await assert.rejects(f.cmd.run(), /post failed/);
    const install = new AsyncJob(orgId, "package:install", () => true, f.root);
    await assert.rejects(install.start({}, async () => {}, async () => "install"));
    await assert.rejects(f.cmd.run());
    assert.deepEqual(f.events, [...submitted, 'report ' + deploy, 'coverage', 'event', 'post']);
  });

  it('releases interrupted preparation but keeps an accepted job for exact resume', async () => {
    const f = command();
    const before = new AbortController();
    const pre = f.cmd.services.executePrePostCommands;
    f.cmd.services.executePrePostCommands = async () => before.abort();
    await assert.rejects(commandSignal.run(before.signal, () => f.cmd.run()), { name: 'AbortError' });
    assert.deepEqual(f.events, ['read ' + id]);
    f.cmd.services.executePrePostCommands = pre;
    const after = new AbortController();
    f.cmd.services.poll = async () => { after.abort(); return { response: f.response }; };
    await assert.rejects(commandSignal.run(after.signal, () => f.cmd.run()), { name: 'AbortError' });
    recover(f);
    assert.equal((await f.cmd.run()).outputstring.id, deploy);
    assert.deepEqual(f.events, ['read ' + id, ...submitted, 'report ' + deploy, 'coverage', 'event', 'commandsPostDeploy', 'notify']);
  });

  it('refuses a new target after polling before any completion effect', async () => {
    const f = command();
    f.cmd.services.poll = async () => {
      f.identity.username = 'other';
      return { response: f.response };
    };
    await assert.rejects(f.cmd.run());
    f.identity.username = username;
    recover(f);
    await assert.rejects(f.cmd.run());
    assert.deepEqual(f.events, submitted);
  });

  it('recovers a saved receipt in a fresh command after interruption during submission', async () => {
    const f = command();
    const interrupt = new AbortController();
    const submit = f.connection.metadata.deployRecentValidation;
    f.connection.metadata.deployRecentValidation = async args => {
      interrupt.abort();
      return submit(args);
    };
    await assert.rejects(commandSignal.run(interrupt.signal, () => f.cmd.run()), { name: 'AbortError' });
    assert.deepEqual(f.events, submitted);
    const next = command();
    next.cmd.jobsRoot = f.root;
    recover(next);
    assert.equal((await next.cmd.run()).outputstring.id, deploy);
    assert.deepEqual(next.events, ['report ' + deploy, 'coverage', 'event', 'commandsPostDeploy', 'notify']);
  });
});
