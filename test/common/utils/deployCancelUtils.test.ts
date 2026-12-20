import { expect } from 'chai';
import fs from 'fs';
import os from 'os';
import * as path from 'path';
import {
  cancelRunningDeploymentSimulation,
  findNewDeployJobId,
  readRunningDeploymentSimulation,
  readSfDeployCache,
  startDeployJobIdWatcher,
  trackSimulation,
} from '../../../src/common/utils/deployCancelUtils.js';

const ORG = 'ci@acme.com.uat';

describe('findNewDeployJobId()', () => {
  const before = { '0AfOLD': { 'dry-run': true, 'target-org': ORG, timestamp: '2026-11-20T10:00:00.000Z' } };

  it('returns null when no deployment was started since the snapshot', () => {
    expect(findNewDeployJobId(before, { ...before }, ORG, true)).to.equal(null);
  });

  it('returns the new simulation on the target org', () => {
    const after = { ...before, '0AfNEW': { 'dry-run': true, 'target-org': ORG, timestamp: '2026-11-20T10:05:00.000Z' } };
    expect(findNewDeployJobId(before, after, ORG, true)).to.equal('0AfNEW');
  });

  it('ignores a real deployment when looking for a simulation', () => {
    const after = { ...before, '0AfDEPLOY': { 'target-org': ORG, timestamp: '2026-11-20T10:05:00.000Z' } };
    expect(findNewDeployJobId(before, after, ORG, true)).to.equal(null);
  });

  it('prefers the simulation on the target org over one on another org', () => {
    const after = {
      ...before,
      '0AfOTHER': { 'dry-run': true, 'target-org': 'other@acme.com', timestamp: '2026-11-20T10:06:00.000Z' },
      '0AfMINE': { 'dry-run': true, 'target-org': ORG, timestamp: '2026-11-20T10:05:00.000Z' },
    };
    expect(findNewDeployJobId(before, after, ORG, true)).to.equal('0AfMINE');
  });

  // The org can be given as an alias, while the Salesforce CLI stores the username
  it('rejects an unmatched alias', () => {
    const after = { ...before, '0AfNEW': { 'dry-run': true, 'target-org': ORG, timestamp: '2026-11-20T10:05:00.000Z' } };
    expect(findNewDeployJobId(before, after, 'uat-alias', true)).to.equal(null);
  });

  // A retried deploy command starts a new simulation
  it('rejects competing simulations', () => {
    const after = {
      ...before,
      '0AfFIRST': { 'dry-run': true, 'target-org': ORG, timestamp: '2026-11-20T10:05:00.000Z' },
      '0AfRETRY': { 'dry-run': true, 'target-org': ORG, timestamp: '2026-11-20T10:09:00.000Z' },
    };
    expect(findNewDeployJobId(before, after, ORG, true)).to.equal(null);
  });
});

describe('deployment simulation job id file', () => {
  let tmpDir: string;
  let cacheFile: string;
  let outputFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardis-deploy-cancel-'));
    cacheFile = path.join(tmpDir, 'deploy-cache.json');
    outputFile = path.join(tmpDir, 'running-deployment-simulation.json');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reads an empty deploy cache when the file is missing or invalid', () => {
    expect(readSfDeployCache(cacheFile)).to.deep.equal({});
    fs.writeFileSync(cacheFile, '{ not json');
    expect(readSfDeployCache(cacheFile)).to.deep.equal({});
  });

  const orgId = '00D000000000001';
  const jobId = '0Af000000000001AAA';
  const otherId = '0Af000000000002AAA';
  const otherOrg = '00D000000000002';
  const marker = (org = orgId, id = jobId) => path.join(tmpDir, `running-deployment-simulation-${org}-${id}.json`);
  const entry = { 'target-org': ORG, 'dry-run': true, timestamp: new Date().toISOString() };
  const pending = { id: jobId, done: false, checkOnly: true, status: 'InProgress' };
  const reportCommand = `sf project deploy report --job-id ${jobId} --target-org ${ORG}`;
  const readCache = () => ({ [jobId]: entry, [otherId]: { ...entry, 'target-org': 'other' } });
  const record = () => trackSimulation({ file: outputFile, readCache }, jobId, ORG, false, orgId);
  const calls: string[] = [];
  const options = () => ({
    file: outputFile, readCache, jobId, orgId,
    resolveTarget: async () => ({ orgId, username: ORG }),
    execSfdxJsonFn: async (command: string) => {
      calls.push(command);
      if (command === reportCommand) return { status: 0, result: pending };
      return { status: 0 };
    },
  });

  beforeEach(() => { calls.length = 0; });

  it('cancels only the exact job in a shared checkout and consumes the marker once', async () => {
    record();
    trackSimulation({ file: outputFile, readCache }, otherId, 'other', false, otherOrg);
    expect(readRunningDeploymentSimulation(marker())?.jobId).to.equal(jobId);
    expect((await cancelRunningDeploymentSimulation(null, options())).status).to.equal('cancel-requested');
    expect((await cancelRunningDeploymentSimulation(null, options())).status).to.equal('nothing-to-cancel');
    expect(calls).to.deep.equal([reportCommand, `sf project deploy cancel --job-id ${jobId} --async --target-org ${ORG}`, reportCommand]);
    expect(fs.existsSync(marker())).to.equal(false);
    expect(readRunningDeploymentSimulation(marker(otherOrg, otherId))?.jobId).to.equal(otherId);
  });

  for (const status of ['Failed', 'Succeeded', 'Canceled']) {
    it('checks the terminal CLI report after async acceptance: ' + status, async () => {
      record();
      const result = await cancelRunningDeploymentSimulation(null, {
        ...options(),
        execSfdxJsonFn: async (command: string) => {
          calls.push(command);
          return { status: 0, result: calls.length === 3 ? { ...pending, done: true, status } : pending };
        },
      });
      expect(result.status).to.equal(status === 'Canceled' ? 'canceled' : 'already-completed');
      if (status !== 'Canceled') expect(result.message).to.equal(status);
      expect(calls[2]).to.equal(reportCommand);
      expect((await cancelRunningDeploymentSimulation(null, options())).status).to.equal('nothing-to-cancel');
      expect(calls).to.have.length(3);
    });
  }

  it('allows automatic selection only for a recognized CI owner', async () => {
    record();
    const owner = readRunningDeploymentSimulation(marker())?.owner;
    const result = await cancelRunningDeploymentSimulation(null, { ...options(), jobId: undefined, orgId: undefined });
    expect(result.status).to.equal(owner ? 'cancel-requested' : 'nothing-to-cancel');
    expect(calls.length).to.equal(owner ? 3 : 0);
  });

  it('does not infer ownership from a new cache entry or an unscoped legacy file', async () => {
    fs.writeFileSync(cacheFile, '{}');
    const watcher = startDeployJobIdWatcher(ORG, true, { cacheFile, outputFile });
    fs.writeFileSync(cacheFile, JSON.stringify(readCache()));
    await watcher.stop({ removeFile: false });
    expect(fs.existsSync(marker())).to.equal(false);
    fs.writeFileSync(outputFile, JSON.stringify({ jobId, orgId, targetUsername: ORG, dryRun: true }));
    expect((await cancelRunningDeploymentSimulation(null, options())).status).to.equal('nothing-to-cancel');
    expect(calls).to.be.empty;
  });

  it('keeps the accepted job on interruption and removes only that job on completion', async () => {
    fs.writeFileSync(cacheFile, JSON.stringify(readCache()));
    const watcher = startDeployJobIdWatcher(ORG, true, { cacheFile, outputFile, orgId, jobId });
    await watcher.stop({ removeFile: false });
    trackSimulation({ file: outputFile }, otherId, ORG, true, orgId);
    expect(fs.existsSync(marker())).to.equal(true);
    trackSimulation({ file: outputFile }, jobId, ORG, true, orgId);
    expect(fs.existsSync(marker())).to.equal(false);
  });

  it('rejects ambiguous, absent, stale, mismatched or real cache entries before writing or cancelling', async () => {
    for (const cache of [{}, { [jobId]: entry, [jobId.slice(0, 15)]: entry },
      { [jobId]: { ...entry, timestamp: new Date(Date.now() - 73 * 3600000).toISOString() } },
      { [jobId]: { ...entry, status: 'Succeeded' } },
      { [jobId]: { ...entry, 'target-org': 'other' } }, { [jobId]: { ...entry, 'dry-run': false } }]) {
      trackSimulation({ file: outputFile, readCache: () => cache }, jobId, ORG, false, orgId);
      expect(fs.existsSync(marker())).to.equal(false);
      record();
      expect((await cancelRunningDeploymentSimulation(null, { ...options(), readCache: () => cache })).status)
        .to.equal('nothing-to-cancel');
      fs.unlinkSync(marker());
    }
    expect(calls).to.be.empty;
  });

  it('rejects competing records and preserves mismatched, stale or non-simulation markers', async () => {
    record();
    trackSimulation({ file: outputFile, readCache }, otherId, 'other', false, otherOrg);
    await cancelRunningDeploymentSimulation(null, { ...options(), jobId: undefined, orgId: undefined });
    const saved = readRunningDeploymentSimulation(marker());
    for (const change of [{ orgId: otherOrg }, { jobId: otherId }, { targetUsername: 'other' },
      { targetUsername: 'unsafe;echo' }, { owner: 'another-run' }, { startedAt: 'invalid' },
      { startedAt: new Date(Date.now() - 73 * 3600000).toISOString() },
      { startedAt: new Date(Date.parse(entry.timestamp) - 1000).toISOString() }, { dryRun: false }]) {
      fs.writeFileSync(marker(), JSON.stringify({ ...saved, ...change }));
      const result = await cancelRunningDeploymentSimulation(null, options());
      expect(result.status).to.equal('dryRun' in change ? 'skipped-not-simulation' : 'nothing-to-cancel');
      expect(fs.existsSync(marker())).to.equal(true);
    }
    expect(calls).to.be.empty;
  });

  it('allows the same pending simulation after 36 hours within the CLI cache lifetime', async () => {
    const startedAt = new Date(Date.now() - 36 * 3600000).toISOString();
    const cache = () => ({ [jobId]: { ...entry, timestamp: startedAt } });
    trackSimulation({ file: outputFile, readCache: cache }, jobId, ORG, false, orgId);
    fs.writeFileSync(marker(), JSON.stringify({ ...readRunningDeploymentSimulation(marker()), startedAt }));
    const result = await cancelRunningDeploymentSimulation(null, { ...options(), readCache: cache });
    expect(result.status).to.equal('cancel-requested');
  });

  it('preserves the marker when the current username resolves to another org or the cache lacks a timestamp', async () => {
    record();
    for (const change of [
      { resolveTarget: async () => ({ orgId: otherOrg, username: ORG }) },
      { resolveTarget: async () => ({ orgId, username: 'other' }) },
      { readCache: () => ({ [jobId]: { ...entry, timestamp: undefined } }) },
    ]) {
      expect((await cancelRunningDeploymentSimulation(null, { ...options(), ...change })).status).to.equal('nothing-to-cancel');
    }
    expect(calls).to.be.empty;
    expect(fs.existsSync(marker())).to.equal(true);
  });

  it('never cancels on a recent wrong job, real deploy, inconsistent, unknown or failed report', async () => {
    record();
    for (const result of [{ ...pending, id: otherId }, { ...pending, checkOnly: false }, { ...pending, done: true },
      { ...pending, status: 'Canceling' }, { ...pending, status: 'Unknown' }, {}, null]) {
      const response = await cancelRunningDeploymentSimulation(null, {
        ...options(), execSfdxJsonFn: async (command: string) => {
          calls.push(command);
          if (!result) throw new Error('unavailable');
          return { status: 0, result };
        },
      });
      expect(response.status).to.equal('nothing-to-cancel');
      expect(fs.existsSync(marker())).to.equal(true);
    }
    expect(calls.every(command => command === reportCommand)).to.equal(true);
  });

  it('rechecks cache and marker after the live report', async () => {
    for (const replaceMarker of [false, true]) {
      record();
      let cache: Record<string, any> = readCache();
      const response = await cancelRunningDeploymentSimulation(null, {
        ...options(), readCache: () => cache, execSfdxJsonFn: async (command: string) => {
          calls.push(command);
          if (replaceMarker) fs.writeFileSync(marker(), '{}');
          else cache = {};
          return { status: 0, result: pending };
        },
      });
      expect(response.status).to.equal('nothing-to-cancel');
      expect(fs.existsSync(marker())).to.equal(true);
    }
    expect(calls).to.deep.equal([reportCommand, reportCommand]);
  });

  it('recognizes completed simulations before attempting cancellation', async () => {
    record();
    const response = await cancelRunningDeploymentSimulation(null, {
      ...options(), execSfdxJsonFn: async (command: string) => {
        calls.push(command);
        return { status: 0, result: { ...pending, done: true, status: 'Succeeded' } };
      },
    });
    expect(response.status).to.equal('already-completed');
    expect(calls).to.deep.equal([reportCommand]);
  });

  for (const status of ['Failed', 'InProgress']) {
    it(`reports ${status} after a rejected cancellation`, async () => {
      record();
      const result = await cancelRunningDeploymentSimulation(null, {
        ...options(),
        execSfdxJsonFn: async (command: string) => {
          calls.push(command);
          if (calls.length === 1) return { status: 0, result: { ...pending, status: 'Pending' } };
          return command.includes('deploy cancel') ? { status: 1, message: 'rejected' } :
            { status: 0, result: { ...pending, status, done: status === 'Failed' } };
        },
      });
      expect(result.status).to.equal(status === 'Failed' ? 'already-completed' : 'failed');
      expect(calls[2]).to.equal(reportCommand);
      expect(fs.existsSync(marker())).to.equal(false);
    });
  }
});
