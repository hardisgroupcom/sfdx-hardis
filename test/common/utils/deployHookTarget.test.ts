import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { execCommand } from '../../../src/common/utils/index.js';
import { CommandAction } from '../../../src/common/actionsProvider/commandAction.js';
import { actionConnection, deployHookUsername } from '../../../src/common/utils/deployHookTarget.js';

const id = '0Af000000000001AAA';
const ambient = 'default@example.invalid';
const target = 'target@example.invalid';
const custom = 'custom@example.invalid';

describe('deployment action target org', () => {
  let root: string;
  let previousTarget: string | undefined;
  let previousExitCode: typeof process.exitCode;
  let previousData: any;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'deploy-hook-target-'));
    previousTarget = process.env.SF_TARGET_ORG;
    previousExitCode = process.exitCode;
    previousData = globalThis.pullRequestData;
    globalThis.pullRequestData = {};
    process.env.SF_TARGET_ORG = ambient;
  });

  afterEach(() => {
    if (previousTarget === undefined) delete process.env.SF_TARGET_ORG;
    else process.env.SF_TARGET_ORG = previousTarget;
    process.exitCode = previousExitCode;
    globalThis.pullRequestData = previousData;
    rmSync(root, { recursive: true, force: true });
  });

  async function childTarget(env?: NodeJS.ProcessEnv) {
    let username: string | undefined;
    await execCommand('sf apex run', null, { output: false, env }, async options => {
      username = options.env?.SF_TARGET_ORG;
      return { stdout: '', stderr: '' };
    });
    return username;
  }

  function deploy(command: 'start' | 'validate', username: string, flags: object,
    hook: (phase: string) => Promise<void>, empty = false) {
    const org = {
      getOrgId: () => username === target ? '00D000000000001AAA' : '00D000000000002AAA',
      getUsername: () => username,
      tracksSource: async () => false,
      getConnection: () => ({
        getUsername: () => username,
        metadata: {
          checkDeployStatus: async (requested: string) =>
            ({ id: requested, checkOnly: command === 'validate', done: true, success: true, status: 'Succeeded' }),
        },
      }),
    };
    return runAsyncDeploy({ argv: [] } as any, command, { 'target-org': org, ...flags },
      new AsyncJob<any>(org.getOrgId().slice(0, 15), command, value => value === id, root),
      async () => empty ? { status: 'Nothing to deploy', files: [] } : { id }, {
        emitDeploymentStartEvent: async () => undefined,
        executePrePostCommands: hook,
        buildCheckDeployCommitSummary: async () => undefined,
        setPullRequestData: () => undefined,
        emitSalesforceRunEvent: async () => undefined,
        checkDeploymentOrgCoverage: async () => undefined,
        comment: async () => undefined,
        handlePostDeploymentNotifications: async () => undefined,
      } as any, async () => ({ status: 0, stdout: '', stderr: '' }));
  }

  for (const command of ['start', 'validate'] as const) {
    it(command + ' scopes submission and resumed completion independently', async () => {
      const seen: string[] = [];
      const hook = async (phase: string) => {
        seen.push(phase);
        assert.equal(await childTarget(), target);
        assert.equal(actionConnection().getUsername(), target);
        assert.equal(process.env.SF_TARGET_ORG, ambient);
      };
      await deploy(command, target, { async: true }, hook);
      assert.deepEqual(seen, ['commandsPreDeploy']);
      assert.equal(await childTarget(), ambient);
      await deploy(command, target, { resume: true, 'job-id': id }, hook);
      assert.deepEqual(seen, ['commandsPreDeploy', 'commandsPostDeploy']);
      assert.equal(await childTarget(), ambient);
    });
  }

  it('keeps interleaved hook children and connections separate', async () => {
    const other = 'other@example.invalid';
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    const first = deploy('start', target, { async: true }, async () => {
      entered();
      await resume;
      assert.equal(await childTarget(), target);
      assert.equal(actionConnection().getUsername(), target);
    });
    await Promise.race([ready, first]);
    try {
      await deploy('validate', other, { async: true }, async () => {
        try {
          assert.equal(await childTarget(), other);
          assert.equal(actionConnection().getUsername(), other);
          assert.equal(process.env.SF_TARGET_ORG, ambient);
        } finally {
          release();
        }
        await first;
        assert.equal(await childTarget(), other);
      });
    } finally {
      release();
      await first;
    }
    assert.equal(await childTarget(), ambient);
  });

  it('preserves explicit child env, flags and authenticated custom usernames', async () => {
    await deploy('start', target, { async: true }, async () => {
      assert.equal(await childTarget({ SF_TARGET_ORG: custom }), custom);
      const action = new CommandAction();
      const echoTarget = process.platform === 'win32' ? 'echo %SF_TARGET_ORG%' : 'echo "$SF_TARGET_ORG"';
      const implicit = await action.run({ command: echoTarget } as any);
      assert.equal(implicit.output, target);
      const explicit = await action.run({ command: 'echo --target-org ' + custom } as any);
      assert.equal(explicit.output, '--target-org ' + custom);
      action.customUsernameToUse = custom;
      const authenticated = await action.run({ command: 'echo', customUsername: custom } as any);
      assert.equal(authenticated.output, '--target-org ' + custom);
    });
  });

  it('expires inherited callbacks after a failed hook with no ambient target', async () => {
    delete process.env.SF_TARGET_ORG;
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    let detached!: Promise<string | undefined>;
    await assert.rejects(deploy('validate', target, { async: true }, async () => {
      assert.equal(await childTarget(), target);
      detached = pending.then(() => childTarget());
      throw new Error('hook rejected');
    }), /hook rejected/);
    release();
    assert.equal(await detached, undefined);
    assert.equal(deployHookUsername(), undefined);
    assert.equal(await childTarget(), undefined);
  });

  it('binds synchronous local completion even without a deployment ID', async () => {
    const phases: string[] = [];
    await deploy('start', target, {}, async phase => {
      phases.push(phase);
      assert.equal(await childTarget(), target);
    }, true);
    assert.deepEqual(phases, ['commandsPreDeploy', 'commandsPostDeploy']);
  });
});
