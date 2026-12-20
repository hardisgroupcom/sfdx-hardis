import { expect } from 'chai';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import DeployCancel from '../../../src/commands/hardis/project/deploy/cancel.js';
import { cancelRunningDeploymentSimulation, trackSimulation } from '../../../src/common/utils/deployCancelUtils.js';

describe('GitLab simulation receipt', () => {
  const jobId = '0Af000000000001AAA';
  const orgId = '00D000000000001';
  const username = 'ci@example.invalid';
  const userId = '005000000000001';
  const pending = { id: jobId, createdBy: userId, done: false, checkOnly: true, status: 'Pending' };
  const identity = { organization_id: orgId, user_id: userId, username };
  const env = process.env;
  let root: string, file: string, cacheFile: string, marker: string, vault: string;
  let entry: any, report: any, user: any, calls: string[], duringReport: () => void;
  const connection = {
    getUsername: () => username,
    getAuthInfoFields: () => ({ orgId }),
    identity: async () => user,
    metadata: {
      checkDeployStatus: async (id: string) => { calls.push('report ' + id); duringReport(); return report; },
      cancelDeploy: async (id: string) => { calls.push('cancel ' + id); return { id, done: false }; },
    },
  };
  const submit = () => {
    const tracking = { file, readCache: () => ({ [jobId]: entry }), connection: () => connection };
    return trackSimulation(tracking, jobId, username, false, orgId);
  };
  const hook = () => {
    const options = {
      file, cacheFile, connect: async () => connection,
      readCache: () => ({}),
      execSfdxJsonFn: async () => { calls.push('CLI'); throw Error(); },
    };
    return cancelRunningDeploymentSimulation(null, options);
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'simulation-'));
    vault = path.join(root, 'private');
    fs.mkdirSync(vault, { mode: 0o700 });
    const workspace = path.join(root, 'project');
    process.env = { ...env, CI_SERVER_HOST: 'gitlab.invalid', CI_PROJECT_ID: '7', CI_JOB_ID: '9',
      CI_PROJECT_DIR: workspace, HARDIS_GITLAB_SIMULATION_DIR: vault };
    file = path.join(workspace, 'running-deployment-simulation.json');
    marker = file.replace('.json', '-' + orgId + '-' + jobId + '.json');
    cacheFile = path.join(root, 'deploy-cache.json');
    entry = { timestamp: new Date().toISOString(), 'dry-run': true, 'target-org': username };
    report = pending;
    user = identity;
    calls = [];
    duringReport = () => {};
  });
  afterEach(() => { process.env = env; fs.rmSync(root, { recursive: true, force: true }); });

  const supported = process.platform !== 'win32' && typeof process.getuid === 'function';
  it('keeps the original cache path when receipt storage is unavailable', async () => {
    if (supported) process.env.HARDIS_GITLAB_SIMULATION_DIR = 'relative';
    await submit();
    expect(fs.readdirSync(vault)).to.be.empty;
    expect((await hook()).status).to.equal('nothing-to-cancel');
    expect(calls).to.be.empty;
    const result = await cancelRunningDeploymentSimulation(null, {
      file, readCache: () => ({ [jobId]: entry }), resolveTarget: async () => ({ username, orgId }),
      execSfdxJsonFn: async (command: string) => {
        calls.push(command.split(' ')[3]);
        return { status: 0, result: pending };
      },
    });
    expect(result.status).to.equal('cancel-requested');
    expect(calls).to.deep.equal(['report', 'cancel', 'report']);
  });

  if (!supported) return;

  it('passes both selection flags to the cancellation hook in CI', async () => {
    const cwd = process.cwd();
    const project = path.dirname(file);
    file = path.join(project, '.cache', 'sfdx-hardis', path.basename(file));
    marker = path.join(path.dirname(file), path.basename(marker));
    await submit();
    // A real deployment is distinguishable from no selection without accessing any org.
    const record = JSON.parse(fs.readFileSync(marker, 'utf8'));
    fs.writeFileSync(marker, JSON.stringify({ ...record, dryRun: false }));
    const run = (org: string, job: string) => DeployCancel.prototype.run.call({
      parse: async () => ({ flags: { 'org-id': org, 'job-id': job } }),
    } as unknown as DeployCancel);
    try {
      process.chdir(project);
      expect(await run(orgId, jobId)).to.include({ status: 'skipped-not-simulation' });
      expect(await run(orgId + 'AAA', jobId.slice(0, 15))).to.include({ status: 'nothing-to-cancel' });
      expect(await run(orgId.slice(0, -1) + '2', jobId)).to.include({ status: 'nothing-to-cancel' });
    } finally {
      process.chdir(cwd);
    }
  });

  for (const kind of ['public', 'hard-linked']) {
    it('rejects a ' + kind + ' receipt before making any request', async () => {
      await submit();
      const proof = path.join(vault, fs.readdirSync(vault)[0]);
      if (kind === 'public') fs.chmodSync(proof, 0o644);
      else fs.linkSync(proof, proof + '.extra');
      expect((await hook()).status).to.equal('nothing-to-cancel');
      expect(calls).to.be.empty;
      expect(fs.existsSync(marker)).to.equal(true);
    });
  }

  it('cannot recover from workspace evidence after a failed identity lookup', async () => {
    await trackSimulation({ file, readCache: () => ({ [jobId]: entry }),
      connection: () => ({ ...connection, identity: async () => { throw Error(); } }) },
    jobId, username, false, orgId);
    expect(fs.readdirSync(vault)).to.be.empty;
    const record = JSON.parse(fs.readFileSync(marker, 'utf8'));
    expect(record.cacheOnly).to.equal(true);
    delete record.cacheOnly;
    record.requiresReceipt = true;
    fs.writeFileSync(marker, JSON.stringify(record));
    fs.writeFileSync(file, JSON.stringify({ marker: record, timestamp: entry.timestamp, userId }));
    expect((await hook()).status).to.equal('nothing-to-cancel');
    expect(calls).to.be.empty;
  });

  it('uses one connection and claims once even when hooks race and the workspace is replayed', async () => {
    await submit();
    const saved = fs.readFileSync(marker);
    const results = await Promise.all([hook(), hook()]);
    expect(results.map(r => r.status).sort()).to.deep.equal(['cancel-requested', 'nothing-to-cancel']);
    fs.writeFileSync(marker, saved);
    await hook();
    expect(calls.filter(call => !call.startsWith('report '))).to.deep.equal(['cancel ' + jobId]);
    expect(calls).to.include('report ' + jobId);
  });

  for (const status of ['Failed', 'Succeeded', 'Canceled']) {
    it('uses the verified terminal report after acknowledgement: ' + status, async () => {
      await submit();
      const saved = fs.readFileSync(marker);
      duringReport = () => {
        if (calls.length === 3) report = { ...pending, done: true, status };
      };
      const result = await hook();
      expect(result).to.deep.equal(status === 'Canceled'
        ? { status: 'canceled', jobId, targetUsername: username }
        : { status: 'already-completed', jobId, targetUsername: username, message: status });
      fs.writeFileSync(marker, saved);
      expect((await hook()).status).to.equal('nothing-to-cancel');
      expect(calls).to.deep.equal(['report ' + jobId, 'cancel ' + jobId, 'report ' + jobId]);
    });
  }

  it('keeps the acknowledgement when the follow-up report is unavailable', async () => {
    await submit();
    duringReport = () => { if (calls.length === 3) throw Error(); };
    expect((await hook()).status).to.equal('cancel-requested');
    expect((await hook()).status).to.equal('nothing-to-cancel');
    expect(calls).to.have.length(3);
  });

  it('checks a restored cache and uses the same direct path', async () => {
    await submit();
    fs.writeFileSync(cacheFile, JSON.stringify({ [jobId]: entry }));
    report = { ...pending, status: 'InProgress' };
    expect((await hook()).status).to.equal('cancel-requested');
    expect(calls).to.deep.equal(['report ' + jobId, 'cancel ' + jobId, 'report ' + jobId]);
  });

  it('does not fall back to CLI dispatch when the mount setting disappears', async () => {
    await submit();
    delete process.env.HARDIS_GITLAB_SIMULATION_DIR;
    const result = await cancelRunningDeploymentSimulation(null, {
      file, readCache: () => ({ [jobId]: entry }),
      resolveTarget: async () => { calls.push('resolve'); return { orgId, username }; },
    });
    expect(result.status).to.equal('nothing-to-cancel');
    expect(calls).to.be.empty;
  });

  it('consumes terminal proof without sending a cancellation', async () => {
    await submit();
    report = { ...pending, done: true, status: 'Succeeded' };
    expect((await hook()).status).to.equal('already-completed');
    expect(calls).to.deep.equal(['report ' + jobId]);
    expect(fs.existsSync(marker)).to.equal(false);
  });

  it('does not retry after losing the response', async () => {
    await submit();
    const saved = fs.readFileSync(marker);
    const original = connection.metadata.cancelDeploy;
    try {
      connection.metadata.cancelDeploy = async () => { calls.push('lost'); throw Error(); };
      expect((await hook()).status).to.equal('failed');
      fs.writeFileSync(marker, saved);
      expect((await hook()).status).to.equal('nothing-to-cancel');
      expect(calls).to.deep.equal(['report ' + jobId, 'lost', 'report ' + jobId]);
    } finally {
      connection.metadata.cancelDeploy = original;
    }
  });

  it('reports completion after a lost cancel response without retrying', async () => {
    await submit();
    const original = connection.metadata.cancelDeploy;
    try {
      connection.metadata.cancelDeploy = async () => {
        calls.push('lost');
        report = { ...pending, done: true, status: 'Succeeded' };
        throw Error();
      };
      expect((await hook()).status).to.equal('already-completed');
      expect(calls).to.deep.equal(['report ' + jobId, 'lost', 'report ' + jobId]);
    } finally {
      connection.metadata.cancelDeploy = original;
    }
  });

  it('requires fresh submission evidence', async () => {
    const valid = entry;
    for (const timestamp of [undefined, 'invalid', new Date(Date.now() - 74 * 3600000).toISOString()]) {
      entry = { ...valid, timestamp };
      await submit();
      expect(fs.existsSync(marker)).to.equal(false);
    }
  });

  for (const kind of ['public', 'checkout', 'symlink', 'missing']) {
    it('refuses missing-cache recovery with ' + kind + ' storage', async () => {
      if (kind === 'public') fs.chmodSync(vault, 0o755);
      if (kind === 'checkout') {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        process.env.HARDIS_GITLAB_SIMULATION_DIR = path.dirname(file);
      }
      if (kind === 'symlink') {
        fs.symlinkSync(vault, vault + '-link');
        process.env.HARDIS_GITLAB_SIMULATION_DIR = vault + '-link';
      }
      if (kind === 'missing') fs.rmdirSync(vault);
      await submit();
      expect((await hook()).status).to.equal('nothing-to-cancel');
      expect(calls).to.be.empty;
    });
  }

  it('refuses changed CI ownership, tampering and missing proof', async () => {
    await submit();
    process.env.CI_JOB_ID = '10';
    await hook();
    process.env.CI_JOB_ID = '9';
    const saved = fs.readFileSync(marker, 'utf8');
    fs.writeFileSync(marker, saved.replace(username, 'other'));
    await hook();
    fs.writeFileSync(marker, saved);
    fs.rmSync(vault, { recursive: true });
    await hook();
    expect(calls).to.be.empty;
  });

  it('rejects a stale receipt or a different accepted id even with a matching workspace cache', async () => {
    await submit();
    fs.writeFileSync(cacheFile, JSON.stringify({ [jobId]: entry }));
    const proof = path.join(vault, fs.readdirSync(vault)[0]);
    const saved = JSON.parse(fs.readFileSync(proof, 'utf8'));
    for (const change of [{ timestamp: new Date(Date.now() - 74 * 3600000).toISOString() },
      { marker: { ...saved.marker, jobId: jobId.slice(0, 15) } }, { userId: undefined }]) {
      fs.writeFileSync(proof, JSON.stringify({ ...saved, ...change }));
      expect((await hook()).status).to.equal('nothing-to-cancel');
    }
    expect(calls).to.be.empty;
  });

  for (const change of [{ username: 'other' }, { organization_id: '00D000000000002' }, { user_id: undefined }]) {
    it('rejects invalid submitting identity field ' + Object.keys(change)[0], async () => {
      user = { ...identity, ...change };
      await submit();
      user = identity;
      expect(fs.readdirSync(vault)).to.be.empty;
      expect((await hook()).status).to.equal('nothing-to-cancel');
      expect(calls).to.be.empty;
    });
  }

  it('rejects malformed, conflicting, stale, ambiguous and inaccessible cache state', async () => {
    await submit();
    for (const content of ['{', '{}', 'null', JSON.stringify({ [jobId]: { ...entry, 'dry-run': false } }),
      JSON.stringify({ [jobId]: { ...entry, timestamp: 'invalid' } }),
      JSON.stringify({ [jobId]: entry, [jobId.slice(0, 15)]: entry })]) {
      fs.writeFileSync(cacheFile, content);
      await hook();
    }
    fs.unlinkSync(cacheFile);
    fs.symlinkSync(cacheFile + '.gone', cacheFile);
    await hook();
    fs.unlinkSync(cacheFile);
    fs.mkdirSync(cacheFile);
    await hook();
    expect(calls).to.be.empty;
  });

  it('requires live org, username, user and exact pending check-only report', async () => {
    await submit();
    for (const change of [{ username: 'other' }, { organization_id: '00D000000000002' }, { user_id: '005000000000002' }]) {
      user = { ...identity, ...change };
      await hook();
    }
    expect(calls).to.be.empty;
    user = identity;
    for (const change of [{ createdBy: undefined }, { createdBy: '005000000000002' }, { id: jobId.slice(0, 15) },
      { checkOnly: 'true' }, { checkOnly: false }, { done: true }, { done: undefined }, { status: 'Succeeded' },
      { status: 'Canceling' }, { status: 'Unknown' }]) {
      report = { ...pending, ...change };
      expect((await hook()).status).to.equal('nothing-to-cancel');
    }
    expect(calls.every(call => call === 'report ' + jobId)).to.equal(true);
  });

  for (const change of ['cache', 'marker', 'receipt', 'owner']) {
    it('rechecks ' + change + ' after the report', async () => {
      await submit();
      duringReport = () => {
        if (change === 'cache') fs.writeFileSync(cacheFile, '{}');
        if (change === 'marker') fs.writeFileSync(marker, '{}');
        if (change === 'receipt') fs.rmSync(vault, { recursive: true });
        if (change === 'owner') process.env.CI_JOB_ID = '10';
      };
      expect((await hook()).status).to.equal('nothing-to-cancel');
      expect(calls).to.deep.equal(['report ' + jobId]);
    });
  }
});
