import { strict as assert } from 'node:assert';
import { AuthInfo, Connection } from '@salesforce/core';
import { ActionResult, ActionsProvider, PrePostCommand } from '../../../src/common/actionsProvider/actionsProvider.js';
import { runAsyncOrgInit, runOrgInitToCompletion } from '../../../src/common/utils/asyncOrgInit.js';
import { reinitI18n, SUPPORTED_LOCALES, t } from '../../../src/common/utils/i18n.js';
import { OrgInitRunOptions, runOneStep } from '../../../src/common/utils/orgInitUtils.js';
import {
  WAIT_FOR_ORG_USERNAME_PLACEHOLDER,
  bindOrgUsername,
  resolveWaitForOptions,
  waitForActionConditions,
  waitForDeploymentConditions,
} from '../../../src/common/utils/waitForUtils.js';
import { setupTmpDir } from './actionTestHelper.js';

const DEPLOYER = 'deployer@example.invalid';
const OTHER = 'other@example.invalid';
const ASSIGNED = "SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = 'ExampleAccess'";
const LICENSED = "SELECT Id FROM PermissionSetLicenseAssign WHERE PermissionSetLicense.DeveloperName = 'ExampleUserPsl'";
const forUser = (soql: string) => `${soql} AND Assignee.Username = '{{orgUsername}}' LIMIT 1`;
const USER_FILTER = /^(.*) AND Assignee\.Username = '((?:[^'\\]|\\.)*)'( LIMIT \d+)?$/;

// Permission set and licence assignments held by each username. A query filtered on one username counts
// the rows of that user only, as the org does, and an unbound or broken literal is a malformed query.
function fakeOrg(rows: Record<string, string[]>) {
  const queries: string[] = [];
  const conn: any = {
    instanceUrl: 'https://example.my.salesforce.com',
    query: async (soql: string) => {
      queries.push(soql);
      const filter = USER_FILTER.exec(soql);
      if (soql.includes('{{') || (soql.includes('Assignee.Username') && !filter)) {
        throw Object.assign(new Error(`unexpected token: ${soql}`), { errorCode: 'MALFORMED_QUERY' });
      }
      const base = filter ? filter[1] : soql;
      const users = filter ? [filter[2].replace(/\\(.)/g, '$1')] : Object.keys(rows);
      const count = users.flatMap(user => rows[user] || []).filter(held => held === base).length;
      return { totalSize: count, done: true, records: new Array(count).fill({}) };
    },
  };
  return { conn, queries, rows };
}

describe('waitFor conditions bound to the org initialization user', () => {
  const tmp = setupTmpDir('wait-for-org-username');
  const original = { now: Date.now, auth: AuthInfo.create, conn: Connection.create, build: ActionsProvider.buildActionInstance };
  let now: number;
  let actions: string[];
  let org: ReturnType<typeof fakeOrg>;
  let options: OrgInitRunOptions;
  const run = (id?: string) => runAsyncOrgInit('test', options, id ? { id } : undefined, tmp.getDir());
  const pause = async (ms: number) => { now += ms; };

  class AssignAction extends ActionsProvider {
    public getLabel(): string {
      return 'AssignAction';
    }

    public getAllowedWhen(): null {
      return null;
    }

    public async getDefinitionErrors(): Promise<null> {
      return null;
    }

    public async checkParameters(): Promise<null> {
      return null;
    }

    public async run(cmd: PrePostCommand): Promise<ActionResult> {
      actions.push(cmd.id);
      return { statusCode: 'success', output: 'assigned' };
    }
  }

  beforeEach(() => {
    now = original.now();
    Date.now = () => now;
    actions = [];
    org = fakeOrg({ [OTHER]: [ASSIGNED, LICENSED] });
    options = {
      orgType: 'sandbox', phase: 'all', orgUsername: DEPLOYER,
      config: { orgInitSteps: [
        { id: 'assign', command: 'assign', waitFor: [
          { soql: forUser(ASSIGNED), until: 'has-rows', waitTimeoutMinutes: 1 },
          { soql: forUser(LICENSED), until: 'has-rows', waitTimeoutMinutes: 1 },
        ] },
        { id: 'deploy', command: 'deploy' },
      ] },
    };
    (AuthInfo as any).create = async () => ({});
    (Connection as any).create = async () => org.conn;
    ActionsProvider.buildActionInstance = (async () => new AssignAction()) as any;
  });
  afterEach(() => {
    Date.now = original.now;
    AuthInfo.create = original.auth;
    Connection.create = original.conn;
    ActionsProvider.buildActionInstance = original.build;
  });

  const bound = (soql: string, literal: string) => forUser(soql).replace('{{orgUsername}}', literal);

  describe('bindOrgUsername', () => {
    it('replaces every placeholder with the username as a SOQL string literal, backslash first', () => {
      assert.equal(
        bindOrgUsername("WHERE A = '{{orgUsername}}' OR B = '{{orgUsername}}'", "o\\'brien@example.invalid"),
        "WHERE A = 'o\\\\\\'brien@example.invalid' OR B = 'o\\\\\\'brien@example.invalid'"
      );
    });

    it('leaves queries without the placeholder unchanged, and leaves the placeholder without a username', () => {
      assert.equal(bindOrgUsername(ASSIGNED, DEPLOYER), ASSIGNED);
      assert.equal(bindOrgUsername(forUser(ASSIGNED), undefined), forUser(ASSIGNED));
      assert.equal(bindOrgUsername(forUser(ASSIGNED), ''), forUser(ASSIGNED));
      assert.equal(bindOrgUsername(forUser(ASSIGNED), '  '), forUser(ASSIGNED));
      assert.equal(WAIT_FOR_ORG_USERNAME_PLACEHOLDER, '{{orgUsername}}');
    });

    it('binds after the query is trimmed', () => {
      assert.equal(resolveWaitForOptions({ soql: `  ${forUser(ASSIGNED)}\n`, until: 'has-rows' }, DEPLOYER).soql, bound(ASSIGNED, DEPLOYER));
      assert.equal(resolveWaitForOptions({ soql: `  ${ASSIGNED}\n`, until: 'has-rows' }, DEPLOYER).soql, ASSIGNED);
    });
  });

  describe('synchronous org initialization', () => {
    it('releases the next step when the initialized user holds the assignment and the licence', async () => {
      org.rows[DEPLOYER] = [ASSIGNED, LICENSED];
      const results = await runOrgInitToCompletion('test', options, org.conn, tmp.getDir(), pause);
      assert.deepEqual(results.map(step => step.status), ['success', 'success']);
      assert.deepEqual(actions, ['assign', 'deploy']);
      assert.deepEqual(org.queries, [bound(ASSIGNED, DEPLOYER), bound(LICENSED, DEPLOYER)]);
    });

    it('is not released by the rows of another user, and skips the next step at the timeout', async () => {
      org.rows[DEPLOYER] = [LICENSED];
      await assert.rejects(runOrgInitToCompletion('test', options, org.conn, tmp.getDir(), pause), /not met within 1 min/i);
      assert.deepEqual(actions, ['assign']);
      assert.ok(org.queries.length > 1, 'the condition is polled until the timeout');
      assert.ok(org.queries.every(query => query === bound(ASSIGNED, DEPLOYER)), 'every check names the initialized user');
    });

    it('binds the user through the action connection too', async () => {
      org.rows[DEPLOYER] = [ASSIGNED, LICENSED];
      const previous = globalThis.jsForceConn;
      globalThis.jsForceConn = org.conn;
      try {
        const result = await runOneStep(options.config.orgInitSteps[0], options);
        assert.equal(result.statusCode, 'success');
      } finally {
        globalThis.jsForceConn = previous;
      }
      assert.deepEqual(org.queries, [bound(ASSIGNED, DEPLOYER), bound(LICENSED, DEPLOYER)]);
    });

    it('escapes quotes and backslashes of the username, so the literal matches that user only', async () => {
      const unusual = "o\\'brien@example.invalid";
      options.orgUsername = unusual;
      org.rows[unusual] = [ASSIGNED, LICENSED];
      const results = await runOrgInitToCompletion('test', options, org.conn, tmp.getDir(), pause);
      assert.deepEqual(results.map(step => step.status), ['success', 'success']);
      assert.equal(org.queries[0], bound(ASSIGNED, "o\\\\\\'brien@example.invalid"));
    });

    it('cannot widen the filter with a crafted username', async () => {
      options.orgUsername = `x@example.invalid' OR Assignee.Username != '`;
      const results = await runOrgInitToCompletion('test', { ...options, config: { ...options.config, orgInitSteps: [
        { ...options.config.orgInitSteps[0], allowFailure: true },
      ] } }, org.conn, tmp.getDir(), pause);
      assert.deepEqual(results.map(step => step.status), ['warning']);
      assert.ok(org.queries.length > 1, 'the condition is polled until the timeout');
      assert.ok(org.queries.every(query => query === bound(ASSIGNED, `x@example.invalid\\' OR Assignee.Username != \\'`)), 'the crafted username stays one literal');
    });
  });

  describe('resumed org initialization', () => {
    it('binds the same user on every check, and starts the next step only once it holds both', async () => {
      const { id, status } = await run();
      assert.equal(status, 'Waiting');
      now += 15000;
      org.rows[DEPLOYER] = [ASSIGNED];
      assert.equal((await run(id)).status, 'Waiting');
      assert.equal((await run(id)).status, 'Waiting');
      org.rows[DEPLOYER].push(LICENSED);
      now += 15000;
      assert.equal((await run(id)).status, 'InProgress');
      assert.deepEqual(actions, ['assign']);
      assert.equal((await run(id)).success, true);
      assert.deepEqual(actions, ['assign', 'deploy']);
      assert.deepEqual(org.queries, [bound(ASSIGNED, DEPLOYER), bound(ASSIGNED, DEPLOYER), bound(LICENSED, DEPLOYER), bound(LICENSED, DEPLOYER)]);
    });

    it('is not released by the rows of another user, and fails at the deadline without the next step', async () => {
      const { id } = await run();
      now += 15000;
      assert.equal((await run(id)).done, false);
      now += 60001;
      await assert.rejects(run(id), /not met within 1 min/i);
      assert.deepEqual(actions, ['assign']);
      assert.deepEqual(org.queries, [bound(ASSIGNED, DEPLOYER), bound(ASSIGNED, DEPLOYER)]);
    });

    it('refuses a resume as another user before any check', async () => {
      const { id } = await run();
      options.orgUsername = OTHER;
      await assert.rejects(run(id), /target user/);
      assert.equal(org.queries.length, 1);
    });
  });

  describe('without the initialized user', () => {
    const unbound = (soql: string) => t('waitForOrgUsernameUnbound', { placeholder: '{{orgUsername}}', soql: forUser(soql) });

    it('has a message in every locale that names the placeholder and the query', () => {
      const original = process.env.SFDX_HARDIS_LANG;
      try {
        for (const locale of SUPPORTED_LOCALES) {
          process.env.SFDX_HARDIS_LANG = locale;
          reinitI18n();
          const message = unbound(ASSIGNED);
          assert.ok(message.startsWith('{{orgUsername}} '), locale);
          assert.ok(message.endsWith(': ' + forUser(ASSIGNED)), locale);
        }
      } finally {
        if (original === undefined) delete process.env.SFDX_HARDIS_LANG;
        else process.env.SFDX_HARDIS_LANG = original;
        reinitI18n();
      }
    });

    it('fails a deployment action at once, without any query', async () => {
      const cmd = { id: 'a', label: 'A', type: 'command', command: 'echo', context: 'all', waitFor: [{ soql: forUser(ASSIGNED), until: 'has-rows' }] } as PrePostCommand;
      const start = now;
      const result = await waitForActionConditions(cmd, { statusCode: 'success', output: 'done' }, org.conn, pause);
      assert.equal(result.statusCode, 'failed');
      assert.equal(result.output?.split('\n')[0], unbound(ASSIGNED));
      assert.deepEqual(org.queries, []);
      assert.equal(now, start);
    });

    it('fails the deployment conditions at once, without any query', async () => {
      await assert.rejects(waitForDeploymentConditions([{ soql: forUser(ASSIGNED), until: 'no-rows' }], org.conn), /orgUsername/);
      assert.deepEqual(org.queries, []);
    });

    for (const username of ['', '  ']) {
      it(`fails an org initialization step at once with ${JSON.stringify(username)} as user, synchronous and resumed`, async () => {
        options.orgUsername = username;
        await assert.rejects(runOrgInitToCompletion('test', options, org.conn, tmp.getDir(), pause), /orgUsername/);
        await assert.rejects(run(), /orgUsername/);
        assert.deepEqual(actions, ['assign', 'assign']);
        assert.deepEqual(org.queries, []);
      });
    }
  });

  describe('backwards compatibility', () => {
    it('runs queries without the placeholder as written, for org-wide rows', async () => {
      options.config.orgInitSteps[0].waitFor = [{ soql: ASSIGNED, until: 'has-rows', waitTimeoutMinutes: 1 }];
      assert.deepEqual((await runOrgInitToCompletion('test', options, org.conn, tmp.getDir(), pause)).map(step => step.status), ['success', 'success']);
      const { id } = await run();
      assert.equal((await run(id)).success, true);
      const cmd = { id: 'a', label: 'A', type: 'command', command: 'echo', context: 'all', waitFor: [{ soql: ASSIGNED, until: 'has-rows' }] } as PrePostCommand;
      assert.equal((await waitForActionConditions(cmd, { statusCode: 'success' }, org.conn, pause)).statusCode, 'success');
      await waitForDeploymentConditions([{ soql: LICENSED, until: 'has-rows' }], org.conn);
      assert.deepEqual(org.queries, [ASSIGNED, ASSIGNED, ASSIGNED, LICENSED]);
    });
  });
});
