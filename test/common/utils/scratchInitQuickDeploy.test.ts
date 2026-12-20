import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { GitProvider } from '../../../src/common/gitProvider/index.js';
import type { SmartPlan } from '../../../src/common/utils/asyncSmartDeploy.js';
import { smartDeploy } from '../../../src/common/utils/deployUtils.js';
import { t } from '../../../src/common/utils/i18n.js';
import { initOrgMetadatas } from '../../../src/common/utils/orgUtils.js';

describe('Scratch initialization with an inherited validation', () => {
  const username = 'fresh@example.invalid';
  const validation = '0Af000000000002AAA';
  let validationReads: number;
  let restore: () => void;

  beforeEach(() => {
    const cwd = process.cwd();
    const root = mkdtempSync(join(tmpdir(), 'scratch-init-'));
    const comment = GitProvider.managePostPullRequestComment;
    const provider = GitProvider.getInstance;
    const lookup = GitProvider.getDeploymentCheckId;
    const data = globalThis.pullRequestData;
    const env = {
      PATH: root + delimiter + process.env.PATH,
      DEBUG_DEPLOY: 'true',
      PACKAGE_XML_TO_DEPLOY: join(root, 'package.xml'),
      SFDX_HARDIS_QUICK_DEPLOY: 'true',
      SFDX_HARDIS_DEPLOY_CHECK_ID: validation,
    };
    const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
    restore = () => {
      process.chdir(cwd);
      GitProvider.managePostPullRequestComment = comment;
      GitProvider.getInstance = provider;
      GitProvider.getDeploymentCheckId = lookup;
      globalThis.pullRequestData = data;
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      rmSync(root, { recursive: true, force: true });
    };
    Object.assign(process.env, env);
    GitProvider.managePostPullRequestComment = async () => {};
    GitProvider.getInstance = async () => null;
    validationReads = 0;
    GitProvider.getDeploymentCheckId = async () => {
      validationReads++;
      return lookup.call(GitProvider);
    };
    globalThis.pullRequestData = {};
    // Branch config can reuse a positive isGitRepo() result from an earlier suite.
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    process.chdir(root);
    writeFileSync('package.xml', '<Package xmlns="http://soap.sforce.com/2006/04/metadata"><types>' +
      '<members>Demo</members><name>ApexClass</name></types><version>65.0</version></Package>');
    writeFileSync('calls', '');
    writeFileSync('sf.cjs', `
      require('fs').appendFileSync('calls', JSON.stringify(process.argv.slice(2)) + '\\n');
      console.log(JSON.stringify({ status: 0, result: { records: [{ IsSandbox: true }],
        success: true, id: '0Af000000000001AAA', status: 'Succeeded', details: { componentSuccesses: [] } } }));
    `);
    writeFileSync('sf', '#!/bin/sh\nexec node sf.cjs "$@"\n', { mode: 0o755 });
    writeFileSync('sf.cmd', '@node sf.cjs %*\r\n');
  });
  afterEach(() => restore());

  function deployments(): string[][] {
    return readFileSync('calls', 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
      .filter(args => args[0] === 'project' && args[1] === 'deploy');
  }

  it('deploys the scratch manifest once with NoTestRun', async () => {
    await assert.doesNotReject(() => initOrgMetadatas({}, username, 'fresh', {}, false));
    assert.equal(validationReads, 0);
    const calls = deployments();
    assert.equal(calls.length, 1);
    const [args] = calls;
    assert.equal(args[2], 'start');
    assert.equal(args[args.indexOf('-o') + 1], username);
    assert.equal(args[args.indexOf('--test-level') + 1], 'NoTestRun');
    assert.ok(args.includes('--manifest'));
    assert.ok(!args.includes(validation));
  });

  for (const [reason, conn, level, testClasses, scratchInit] of [
    ['an unflagged null connection', null, 'NoTestRun', ''],
    ['an undefined connection', undefined, 'NoTestRun', '', true],
    ['RunLocalTests', null, 'RunLocalTests', '', true],
    ['configured classes', null, 'NoTestRun', 'DemoTest', true],
  ] as const) {
    it('does not apply the scratch exception to ' + reason, async () => {
      await assert.rejects(smartDeploy('package.xml', false, level, false, null, {
        targetUsername: username, conn, testClasses, scratchInit,
      }), { message: t('asyncJobMissing') });
      assert.equal(validationReads, 1);
      assert.deepEqual(deployments(), []);
    });
  }

  it('retains the inherited validation for a bound plan without submitting', async () => {
    const asyncPlan: SmartPlan = {};
    await smartDeploy('package.xml', false, 'NoTestRun', false, null, {
      targetUsername: username, conn: { getUsername: () => username }, testClasses: '', asyncPlan,
    });
    assert.equal(asyncPlan.quickValidation, validation);
    assert.equal(asyncPlan.context?.quick, true);
    assert.equal(asyncPlan.args, undefined);
    assert.deepEqual(deployments(), []);
  });

  const mismatch = { getUsername: () => 'other' };
  for (const [reason, extra] of [
    ['a mismatched connection', { conn: mismatch, asyncPlan: undefined }],
    ['a mismatched async connection', { conn: mismatch, asyncPlan: {} }],
    ['an unbound async plan', { conn: null, asyncPlan: {} }],
  ] as const) {
    it('rejects ' + reason + ' without a CLI fallback', async () => {
      await assert.rejects(smartDeploy('package.xml', false, 'NoTestRun', false, null, {
        targetUsername: username, testClasses: '', ...extra,
      }), { message: t('asyncJobMissing') });
      assert.deepEqual(deployments(), []);
      if (extra.asyncPlan) assert.deepEqual(extra.asyncPlan, {});
    });
  }
});
