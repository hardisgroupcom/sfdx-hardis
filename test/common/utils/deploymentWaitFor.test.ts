import { expect } from 'chai';
import * as os from 'os';
import * as path from 'path';
import { simpleGit } from 'simple-git';
import fs from '../../../src/common/utils/fsUtils.js';
import { smartDeploy } from '../../../src/common/utils/deployUtils.js';

const DECISION_TABLE_SOQL = "SELECT Id FROM DecisionTable WHERE Status = 'ActivationInProgress'";
const PACKAGE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <types>
        <members>MyDecisionTable</members>
        <name>DecisionTable</name>
    </types>
    <version>65.0</version>
</Package>
`;
// Stands for the sf CLI: records each call, and answers the metadata deployment with a success or
// a failure depending on FAKE_SF_DEPLOY
const FAKE_SF = `const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2).join(' ');
fs.appendFileSync(path.join(process.cwd(), 'sf-calls.log'), args + '\\n');
if (args.startsWith('project deploy start') && process.env.FAKE_SF_DEPLOY === 'fail') {
  console.log(JSON.stringify({ status: 1, name: 'DeployFailed', message: 'Deploy failed', result: { success: false, checkOnly: false, details: { componentFailures: [] } } }));
  process.exit(1);
}
console.log(JSON.stringify({ status: 0, result: { success: true, id: '0Af000000000001AAA', status: 'Succeeded', numberComponentsDeployed: 1, numberComponentsTotal: 1, details: { componentSuccesses: [] } } }));
`;

// The org answers each query with the next row count, then repeats the last one
function fakeConnection(rowCounts: number[]): any {
  const conn = {
    instanceUrl: 'https://example.my.salesforce.com',
    queries: [] as string[],
    query: async (soql: string) => {
      const count = rowCounts[Math.min(conn.queries.length, rowCounts.length - 1)];
      conn.queries.push(soql);
      return { done: true, totalSize: count, records: new Array(count).fill({}) };
    },
    getApiVersion: () => '65.0',
  };
  return conn;
}

describe('Deploy Utils - deploymentWaitFor', () => {
  const originalCwd = process.cwd();
  const originalPath = process.env.PATH;
  let workDir: string;
  let packageXml: string;
  // A post-deployment action that leaves a file when it runs
  const postDeployMarker = 'post-deploy-ran.txt';
  const extraCommands = [
    { id: 'post-marker', label: 'Post marker', type: 'command', command: `echo ran > ${postDeployMarker}`, context: 'all', runOnlyOnceByOrg: false, preOrPost: 'commandsPostDeploy' },
  ];

  beforeEach(async () => {
    workDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hardis-deployment-wait-for-')));
    const g = simpleGit(workDir);
    await g.init();
    await g.addConfig('user.email', 'hardis-test@example.com');
    await g.addConfig('user.name', 'Hardis Test');
    await g.addConfig('commit.gpgsign', 'false');
    await fs.writeFile(path.join(workDir, 'README.md'), 'Project\n');
    await g.add('README.md');
    await g.commit('project');
    packageXml = path.join(workDir, 'manifest', 'package.xml');
    await fs.ensureDir(path.dirname(packageXml));
    await fs.writeFile(packageXml, PACKAGE_XML);
    const binDir = path.join(workDir, 'bin');
    await fs.ensureDir(binDir);
    await fs.writeFile(path.join(binDir, 'sf.cjs'), FAKE_SF);
    await fs.writeFile(path.join(binDir, 'sf'), `#!/bin/sh\nexec node "$(dirname "$0")/sf.cjs" "$@"\n`);
    await fs.chmod(path.join(binDir, 'sf'), 0o755);
    await fs.writeFile(path.join(binDir, 'sf.cmd'), '@node "%~dp0sf.cjs" %*\r\n');
    process.env.PATH = binDir + path.delimiter + originalPath;
    process.chdir(workDir);
    globalThis.pullRequestData = {};
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    process.env.PATH = originalPath;
    delete process.env.FAKE_SF_DEPLOY;
    globalThis.pullRequestData = {};
    await fs.rm(workDir, { recursive: true, force: true });
  });

  async function writeConfig(deploymentWaitFor: any): Promise<void> {
    await fs.ensureDir(path.join(workDir, 'config'));
    const yaml = deploymentWaitFor === undefined ? 'projectName: test\n' : `projectName: test\ndeploymentWaitFor: ${JSON.stringify(deploymentWaitFor)}\n`;
    await fs.writeFile(path.join(workDir, 'config', '.sfdx-hardis.yml'), yaml);
  }

  async function deploy(check: boolean, conn: any): Promise<any> {
    return await smartDeploy(packageXml, check, 'NoTestRun', false, null, {
      targetUsername: 'nobody@example.com',
      conn,
      testClasses: '',
      extraCommands,
      replacementRules: false,
    });
  }

  function postDeployActionRan(): boolean {
    return fs.existsSync(path.join(workDir, postDeployMarker));
  }

  it('waits after a successful deployment, before the post-deployment actions', async () => {
    await writeConfig([{ soql: DECISION_TABLE_SOQL, until: 'no-rows', pollIntervalSeconds: 5 }]);
    const conn = fakeConnection([0]);
    const result = await deploy(false, conn);
    expect(result.deployXmlCount).to.equal(1);
    expect(conn.queries).to.deep.equal([DECISION_TABLE_SOQL]);
    expect(postDeployActionRan()).to.equal(true);
  });

  it('fails before any post-deployment action when a condition is not met', async () => {
    await writeConfig([{ soql: DECISION_TABLE_SOQL, until: 'has-rows', pollIntervalSeconds: 5, waitTimeoutMinutes: 1 }]);
    const conn = fakeConnection([0]);
    // A 1 minute timeout with a 5 second interval: no real sleep, the deadline is moved instead
    const realNow = Date.now;
    let shift = 0;
    Date.now = () => realNow() + shift;
    const realSetTimeout = globalThis.setTimeout;
    (globalThis as any).setTimeout = (fn: () => void, ms: number) => {
      shift += ms;
      return realSetTimeout(fn, 0);
    };
    let error: Error | null = null;
    try {
      await deploy(false, conn);
    } catch (e) {
      error = e as Error;
    } finally {
      Date.now = realNow;
      (globalThis as any).setTimeout = realSetTimeout;
    }
    expect(error?.message).to.contain('deploymentWaitFor');
    expect(error?.message).to.contain('has-rows');
    expect(conn.queries.length).to.be.greaterThan(1);
    expect(postDeployActionRan()).to.equal(false);
  });

  it('does not wait in a deployment check', async () => {
    // Met at once if it ever ran: the test checks that no query was sent
    await writeConfig([{ soql: DECISION_TABLE_SOQL, until: 'no-rows' }]);
    const conn = fakeConnection([0]);
    await deploy(true, conn);
    expect(conn.queries).to.deep.equal([]);
    expect(postDeployActionRan()).to.equal(true);
  });

  it('does not wait after a failed deployment', async () => {
    await writeConfig([{ soql: DECISION_TABLE_SOQL, until: 'no-rows' }]);
    process.env.FAKE_SF_DEPLOY = 'fail';
    const conn = fakeConnection([0]);
    let error: Error | null = null;
    try {
      await deploy(false, conn);
    } catch (e) {
      error = e as Error;
    }
    expect(error?.message).to.contain('Deployment failure');
    expect(conn.queries).to.deep.equal([]);
  });

  it('does not wait when there is no metadata to deploy', async () => {
    await writeConfig([{ soql: DECISION_TABLE_SOQL, until: 'no-rows' }]);
    const conn = fakeConnection([0]);
    await smartDeploy(packageXml, false, 'NoTestRun', false, null, {
      targetUsername: 'nobody@example.com',
      conn,
      testClasses: '',
      extraCommands,
      skipMetadataDeployment: { reason: 'No metadata to deploy' },
    });
    expect(conn.queries).to.deep.equal([]);
    expect(postDeployActionRan()).to.equal(true);
  });

  it('runs as before without deploymentWaitFor', async () => {
    await writeConfig(undefined);
    const result = await deploy(false, null);
    expect(result.deployXmlCount).to.equal(1);
    expect(postDeployActionRan()).to.equal(true);
  });

  it('fails before the deployment when a condition is not valid, in a deployment check too', async () => {
    await writeConfig([{ soql: DECISION_TABLE_SOQL, until: 'sometimes' }]);
    let error: Error | null = null;
    try {
      await deploy(true, fakeConnection([0]));
    } catch (e) {
      error = e as Error;
    }
    expect(error?.message).to.contain('deploymentWaitFor');
    expect(fs.existsSync(path.join(workDir, 'sf-calls.log'))).to.equal(false);
  });
});
