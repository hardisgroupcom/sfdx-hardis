import { strict as assert } from 'node:assert';
import { AuthInfo, Connection } from '@salesforce/core';
import sinon from 'sinon';
import { ActionsProvider } from '../../../src/common/actionsProvider/actionsProvider.js';
import { MetadataUtils } from '../../../src/common/metadata-utils/index.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { runOrgInitToCompletion } from '../../../src/common/utils/asyncOrgInit.js';
import { commandSignal } from '../../../src/common/utils/commandSignal.js';
import { OrgInitRunOptions, runOneStep, runOrgInitSteps } from '../../../src/common/utils/orgInitUtils.js';
import { setupTmpDir } from './actionTestHelper.js';

function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

describe('org initialization cancellation', () => {
  const tmp = setupTmpDir('init-interrupt');
  const conn = {} as Connection;
  let controller: AbortController;
  let options: OrgInitRunOptions;
  let install: sinon.SinonStub;

  beforeEach(() => {
    controller = new AbortController();
    options = {
      orgUsername: 'target', orgType: 'scratch', phase: 'all',
      config: {
        orgInitSteps: ['first', 'later'].map(id => ({ id, type: 'install-packages' })),
        installedPackages: [{ SubscriberPackageVersionId: '04t000000000001AAA' }],
      },
    };
    sinon.stub(AuthInfo, 'create').resolves({} as AuthInfo);
    sinon.stub(Connection, 'create').resolves(conn);
    install = sinon.stub(MetadataUtils, 'installPackagesOnOrg');
  });
  afterEach(() => sinon.restore());

  it('does not prepare the first action if interrupted during target setup', async () => {
    const build = sinon.spy(ActionsProvider, 'buildActionInstance');
    const previous = globalThis.jsForceConn;
    (Connection.create as sinon.SinonStub).callsFake(async () => {
      controller.abort();
      return conn;
    });
    await assert.rejects(commandSignal.run(controller.signal, () => runOrgInitSteps(options)),
      error => error === controller.signal.reason);
    assert.equal(build.callCount, 0);
    assert.equal(globalThis.jsForceConn, previous);
  });

  it('checks cancellation after preparing a provider', async () => {
    const build = ActionsProvider.buildActionInstance;
    sinon.stub(ActionsProvider, 'buildActionInstance').callsFake(async cmd => {
      const provider = await build(cmd);
      controller.abort();
      return provider;
    });
    await assert.rejects(commandSignal.run(controller.signal, () => runOrgInitSteps(options)),
      error => error === controller.signal.reason);
    assert.equal(install.callCount, 0);
  });

  it('does not dispatch a queued foreground action after interruption', async () => {
    const entered = barrier();
    const release = barrier();
    const queued = barrier();
    const run = sinon.stub().callsFake(async () => {
      entered.resolve();
      await release.promise;
      return { statusCode: 'success' };
    });
    const build = sinon.stub(ActionsProvider, 'buildActionInstance').resolves({ run } as unknown as ActionsProvider);
    build.onSecondCall().callsFake(async () => {
      queued.resolve();
      return { run } as unknown as ActionsProvider;
    });
    const step = { id: 'fixture', context: 'all', type: 'command', label: 'fixture', command: 'fixture' } as const;
    const previous = globalThis.jsForceConn;
    const first = runOneStep(step, options, false, { conn });
    try {
      await entered.promise;
      const second = commandSignal.run(controller.signal, () => runOneStep(step, options, false, { conn }));
      await queued.promise;
      await new Promise<void>(resolve => setImmediate(resolve));
      controller.abort();
      release.resolve();
      await assert.rejects(second, error => error === controller.signal.reason);
    } finally {
      release.resolve();
      await first;
    }
    assert.equal(run.callCount, 1);
    assert.equal(globalThis.jsForceConn, previous);
  });

  it('restores the scratch target without starting another step', async () => {
    const build = sinon.spy(ActionsProvider, 'buildActionInstance');
    const previous = globalThis.jsForceConn;
    const target = process.env.SF_TARGET_ORG;
    install.callsFake(async () => controller.abort());
    const outcome = await commandSignal.run(controller.signal, () => runOrgInitSteps(options)).catch(error => error);
    assert.equal(install.callCount, 1);
    assert.equal(build.callCount, 1);
    assert.equal(outcome, controller.signal.reason);
    assert.equal(globalThis.jsForceConn, previous);
    assert.equal(process.env.SF_TARGET_ORG, target);
  });

  it('returns an accepted resumable action to its caller for recording', async () => {
    const accepted = { statusCode: 'success', output: 'accepted' };
    const run = sinon.stub().callsFake(async () => {
      controller.abort();
      return accepted;
    });
    sinon.stub(ActionsProvider, 'buildActionInstance').resolves({ run } as unknown as ActionsProvider);
    const step = { id: 'fixture', context: 'all', type: 'command', label: 'fixture', command: 'fixture' } as const;
    const result = await commandSignal.run(controller.signal, () => runOneStep(step, options, true, { conn })).catch(error => error);
    assert.equal(result, accepted);
    assert.equal(run.callCount, 1);
  });

  it('stops the foreground report even after its caller has rejected', async () => {
    const query = sinon.stub().resolves({ totalSize: 1, records: [], done: true });
    options.config.orgInitSteps[0].waitFor = [{ soql: 'SELECT Id FROM Account', until: 'has-rows' }];
    const gate = barrier();
    let pending: Promise<unknown> | undefined;
    const resume = AsyncJob.prototype.resume;
    sinon.stub(AsyncJob.prototype, 'resume').callsFake(function (this: AsyncJob<null>, id, report, complete) {
      return resume.call(this, id, (...args) => {
        const running = report(...args);
        pending = running;
        return running;
      }, complete);
    });
    install.callsFake(async () => {
      controller.abort();
      await gate.promise;
    });
    try {
      await assert.rejects(commandSignal.run(controller.signal, () =>
        runOrgInitToCompletion('test', options, { query } as unknown as Connection, tmp.getDir())), error => error === controller.signal.reason);
      assert.equal(install.callCount, 1);
    } finally {
      gate.resolve();
      await pending;
    }
    assert.equal(install.callCount, 1);
    assert.equal(query.callCount, 0);
  });
});
