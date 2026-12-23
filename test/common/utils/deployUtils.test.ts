import { expect } from 'chai';
import { TestContext } from '@salesforce/core/testSetup';
import * as os from 'os';
import * as path from 'path';
import { simpleGit } from 'simple-git';
import fs from '../../../src/common/utils/fsUtils.js';
import { buildDeploymentSuccessPrData, buildOrgListingEnv, DEFAULT_LIST_METADATA_BATCH_SIZE, DeploymentMetrics, getClientTimeoutDeployId, isDeployCheckCoverageOnlyFailure, recordDeployIdAndStatus, shouldReportNoMetadataDeploymentSuccess, smartDeploy } from '../../../src/common/utils/deployUtils.js';
import { getPullRequestData } from '../../../src/common/utils/gitUtils.js';

describe('Deploy Utils - No metadata deployed success', () => {
  // A remove-packagexml-items pre-deploy action can empty the only package.xml of the plan, so
  // every deployment is skipped inside the loop and no deployment result is ever recorded. Without
  // this fallback the Pull Request comment stayed "tovalidate": no result title, no banner and no
  // code coverage section.
  it('reports a success when every deployment was skipped and nothing was recorded', () => {
    expect(shouldReportNoMetadataDeploymentSuccess(0, false, {})).to.equal(true);
  });

  it('does not report anything when a deployment was actually sent to the org', () => {
    expect(shouldReportNoMetadataDeploymentSuccess(1, false, {})).to.equal(false);
    expect(shouldReportNoMetadataDeploymentSuccess(2, false, {})).to.equal(false);
  });

  // Destructive changes are deployed even with an empty package.xml, so the run has a real result
  it('does not report anything when the run carries destructive changes', () => {
    expect(shouldReportNoMetadataDeploymentSuccess(0, true, {})).to.equal(false);
  });

  it('never overwrites a result already recorded', () => {
    expect(shouldReportNoMetadataDeploymentSuccess(0, false, { deployStatus: 'valid' })).to.equal(false);
    expect(shouldReportNoMetadataDeploymentSuccess(0, false, { deployStatus: 'invalid' })).to.equal(false);
    expect(shouldReportNoMetadataDeploymentSuccess(0, false, { status: 'invalid' })).to.equal(false);
  });
});

describe('Deploy Utils - Deployment success status', () => {
  // A QuickDeploy runs no Apex test and returns no code coverage, so it skips the result parsing
  // that records the status of a regular deployment. Without an explicit status the deployment
  // comment stayed "tovalidate": no result title and no deployment banner.
  it('records a successful QuickDeploy', () => {
    const prData = buildDeploymentSuccessPrData({}, { quickDeploy: true });
    expect(prData.status).to.equal('valid');
    expect(prData.deployStatus).to.equal('valid');
    expect(prData.usedQuickDeploy).to.equal(true);
    expect(prData.title).to.equal('✅ Deployment success');
    expect(prData.messageKey).to.equal('deployment');
  });

  it('records a successful validation with its own title', () => {
    const prData = buildDeploymentSuccessPrData({}, { check: true });
    expect(prData.title).to.equal('✅ Deployment check success');
    expect(prData.usedQuickDeploy).to.equal(undefined);
  });

  it('keeps a title and a message key already set by a previous step', () => {
    const prData = buildDeploymentSuccessPrData({ messageKey: 'deployment', title: '✅ Deployment success - No metadata to deploy' });
    expect(prData.title).to.equal('✅ Deployment success - No metadata to deploy');
  });

  // A job re-run after a manual fix must display its success alone: the failure of the previous
  // attempt must not keep its title, its status or its failure banner on the comment
  it('clears a failure recorded before the deployment succeeded', () => {
    const prData = buildDeploymentSuccessPrData({ status: 'invalid', deployStatus: 'invalid', title: '❌ Deployment failure' });
    expect(prData.status).to.equal('valid');
    expect(prData.deployStatus).to.equal('valid');
    expect(prData.title).to.equal('✅ Deployment success');
  });
});

describe('Deploy Utils - Coverage not blocking', () => {
  const $$ = new TestContext();
  const silentCommandThis = { ux: { log: () => null } };

  afterEach(() => {
    $$.restore();
  });

  it('Returns false when deploy-check has test errors (example payload)', () => {
    const jsonResult = {
      status: 1,
      result: {
        checkOnly: true,
        details: {
          componentSuccesses: [{ fullName: 'ApexClass.Foo', type: 'ApexClass' }],
          componentFailures: [],
        },
        done: true,
        id: '0AfG500000PCMG6KAP',
        ignoreWarnings: true,
        numberComponentErrors: 0,
        numberComponentsDeployed: 8050,
        numberComponentsTotal: 8050,
        numberFiles: '4205',
        numberTestErrors: 1,
        numberTestsCompleted: 967,
        numberTestsTotal: 968,
        rollbackOnError: true,
        runTestsEnabled: true,
        status: 'Failed',
        success: false,
        warnings: ["GlobalValueSet, Produit__gvs, returned from org, but not found in the local project"],
        truncatedBySfdxHardis: 'Result truncated by sfdx-hardis. Define NO_TRUNCATE_LOGS=true to have full JSON logs',
      },
    };

    expect(isDeployCheckCoverageOnlyFailure(jsonResult, silentCommandThis)).to.equal(false);
  });

  it('Does not ignore failures when there are component failures', () => {
    const jsonResult = {
      status: 1,
      result: {
        checkOnly: true,
        numberComponentErrors: 1,
        numberTestErrors: 1,
        numberTestsCompleted: 0,
        numberTestsTotal: 1,
        details: {
          componentFailures: [{ fullName: 'SomeMetadata', type: 'CustomObject', problem: 'Boom' }],
        },
      },
    };

    expect(isDeployCheckCoverageOnlyFailure(jsonResult, silentCommandThis)).to.equal(false);
  });

  it('Returns true when there are no test errors and counters are consistent', () => {
    const jsonResult = {
      status: 1,
      result: {
        checkOnly: true,
        numberComponentErrors: 0,
        numberTestErrors: 0,
        numberTestsCompleted: 1,
        numberTestsTotal: 1,
        details: {
          componentFailures: [],
        },
      },
    };

    expect(isDeployCheckCoverageOnlyFailure(jsonResult, silentCommandThis)).to.equal(true);
  });

  it('Does not ignore when test counters are inconsistent', () => {
    const jsonResult = {
      status: 1,
      result: {
        checkOnly: true,
        numberComponentErrors: 0,
        numberTestErrors: 2,
        numberTestsCompleted: 967,
        numberTestsTotal: 968,
        details: {
          componentFailures: [],
        },
      },
    };

    expect(isDeployCheckCoverageOnlyFailure(jsonResult, silentCommandThis)).to.equal(false);
  });
});

describe('Deploy Utils - Pull Request without metadata changes', () => {
  const originalCwd = process.cwd();
  let workDir: string;

  beforeEach(async () => {
    // An empty project with one commit: no config, no deployment action, no Pull Request. A git
    // repository, as the git checks may already have been cached by another test
    workDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hardis-skip-metadata-')));
    const g = simpleGit(workDir);
    await g.init();
    await g.addConfig('user.email', 'hardis-test@example.com');
    await g.addConfig('user.name', 'Hardis Test');
    await g.addConfig('commit.gpgsign', 'false');
    await fs.writeFile(path.join(workDir, 'README.md'), 'Project\n');
    await g.add('README.md');
    await g.commit('project');
    process.chdir(workDir);
    globalThis.pullRequestData = {};
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    globalThis.pullRequestData = {};
    await fs.rm(workDir, { recursive: true, force: true });
  });

  it('sends nothing to the org and gives the reason to the Pull Request comment', async () => {
    const reason = 'No metadata to deploy: this Pull Request changed no metadata.';
    // The package.xml does not even exist: a skipped deployment never reads it
    const result = await smartDeploy(path.join(workDir, 'missing-package.xml'), true, 'RunLocalTests', false, null, {
      targetUsername: 'nobody@example.com',
      conn: null,
      testClasses: '',
      skipMetadataDeployment: { reason },
    });
    expect(result.deployXmlCount).to.equal(0);
    expect(result.quickDeploy).to.equal(false);
    expect(result.deploymentMetrics.componentsDeployed).to.equal(0);
    const prData = getPullRequestData();
    expect(prData.metadataOutcome).to.equal('nothing-to-deploy');
    expect(prData.status).to.equal('valid');
    expect(prData.deployErrorsMarkdownBody).to.equal(reason);
  });
});

describe('Deploy Utils - Job id of the deployment', () => {
  // The JSON output of the command gives the job id, so a caller can follow the deployment in the org
  it('keeps the job id and the status of a deploy result', () => {
    const metrics = { deployId: null, deployStatus: null } as unknown as DeploymentMetrics;
    recordDeployIdAndStatus(metrics, { id: '0Af000000000001AAA', status: 'Succeeded' });
    expect(metrics.deployId).to.equal('0Af000000000001AAA');
    expect(metrics.deployStatus).to.equal('Succeeded');
  });

  it('keeps the last job id when a deployment is made of several package.xml files', () => {
    const metrics = { deployId: null, deployStatus: null } as unknown as DeploymentMetrics;
    recordDeployIdAndStatus(metrics, { id: '0Af000000000001AAA', status: 'Succeeded' });
    recordDeployIdAndStatus(metrics, { id: '0Af000000000002AAA', status: 'Failed' });
    expect(metrics.deployId).to.equal('0Af000000000002AAA');
    expect(metrics.deployStatus).to.equal('Failed');
  });

  it('ignores the placeholder result of a deployment of destructive changes only', () => {
    const metrics = { deployId: null, deployStatus: null } as unknown as DeploymentMetrics;
    recordDeployIdAndStatus(metrics, { id: 'destructiveChangesOnly', success: true });
    recordDeployIdAndStatus(metrics, undefined);
    expect(metrics.deployId).to.equal(null);
    expect(metrics.deployStatus).to.equal(null);
  });

  // Output of the Salesforce CLI when --wait runs out while the deployment goes on in the org
  it('finds the job id of a deployment still running after the wait ran out', () => {
    const clientTimeout = {
      name: 'ClientTimeoutError',
      code: 'ClientTimeoutError',
      message: 'The command has timed out, although the deployment is still running.',
      data: { id: '0Af000000000003AAA' },
      status: 1,
    };
    expect(getClientTimeoutDeployId(clientTimeout)).to.equal('0Af000000000003AAA');
  });

  it('finds no job id in a failed deployment', () => {
    expect(getClientTimeoutDeployId({ name: 'DeployFailed', data: { id: '0Af000000000004AAA' }, status: 1 })).to.equal(null);
    expect(getClientTimeoutDeployId({ status: 1, result: { id: '0Af000000000004AAA', status: 'Failed' } })).to.equal(null);
    expect(getClientTimeoutDeployId(null)).to.equal(null);
  });

  it('gives no job id when no metadata is sent to the org', async () => {
    const result = await smartDeploy('missing-package.xml', true, 'RunLocalTests', false, null, {
      targetUsername: 'nobody@example.com',
      conn: null,
      testClasses: '',
      skipMetadataDeployment: { reason: 'No metadata to deploy.' },
    });
    expect(result.deploymentMetrics.deployId).to.equal(null);
    expect(result.deploymentMetrics.deployStatus).to.equal(null);
  });
});

describe('Deploy Utils - Org listing batch size', () => {
  let previousValue: string | undefined;

  beforeEach(() => {
    previousValue = process.env.SF_LIST_METADATA_BATCH_SIZE;
    delete process.env.SF_LIST_METADATA_BATCH_SIZE;
  });

  afterEach(() => {
    if (previousValue === undefined) {
      delete process.env.SF_LIST_METADATA_BATCH_SIZE;
    } else {
      process.env.SF_LIST_METADATA_BATCH_SIZE = previousValue;
    }
  });

  it('lists the org by small batches by default', () => {
    expect(buildOrgListingEnv()).to.deep.equal({ SF_LIST_METADATA_BATCH_SIZE: DEFAULT_LIST_METADATA_BATCH_SIZE });
  });

  it('keeps the size chosen by the user, 0 (no batch) included', () => {
    for (const size of ['50', '0']) {
      process.env.SF_LIST_METADATA_BATCH_SIZE = size;
      expect(buildOrgListingEnv()).to.deep.equal({ SF_LIST_METADATA_BATCH_SIZE: size });
    }
  });

  // Azure Pipelines passes the expression itself when the variable is not defined
  it('uses the default when Azure passes an undefined variable', () => {
    process.env.SF_LIST_METADATA_BATCH_SIZE = '$(SF_LIST_METADATA_BATCH_SIZE)';
    expect(buildOrgListingEnv()).to.deep.equal({ SF_LIST_METADATA_BATCH_SIZE: DEFAULT_LIST_METADATA_BATCH_SIZE });
  });
});
