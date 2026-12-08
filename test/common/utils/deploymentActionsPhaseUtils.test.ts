// Splitting a deployment into several CI jobs is not recommended: the flags that do it only work once
// the project config sets enableSplitDeploymentJobs: true
import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { assertSplitDeploymentJobsAllowed } from '../../../src/common/utils/deploymentActionsPhaseUtils.js';

describe('assertSplitDeploymentJobsAllowed()', () => {
  let previousCwd: string;
  let projectDir: string;

  const writeProjectConfig = (content: string) => {
    fs.mkdirSync(path.join(projectDir, 'config'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'config', '.sfdx-hardis.yml'), content);
  };

  // chdir in beforeEach, not before(): the full mocha run resets the current folder between tests
  beforeEach(() => {
    previousCwd = process.cwd();
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfdx-hardis-split-'));
    process.chdir(projectDir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('does nothing when no split flag is used, even without the setting', async () => {
    writeProjectConfig('projectName: test\n');
    await assertSplitDeploymentJobsAllowed([]);
  });

  it('fails when a split flag is used without the setting, naming the flags and the setting', async () => {
    writeProjectConfig('projectName: test\n');
    let error: any = null;
    try {
      await assertSplitDeploymentJobsAllowed(['skip-pre-deploy-actions', 'skip-post-deploy-actions']);
    } catch (e) {
      error = e;
    }
    expect(error, 'an error is thrown').to.not.equal(null);
    expect(error.message).to.contain('--skip-pre-deploy-actions, --skip-post-deploy-actions');
    expect(error.message).to.contain('enableSplitDeploymentJobs');
    expect(error.message).to.contain('salesforce-devops-config-danger-zone/#split-deployment-jobs');
  });

  it('fails when the setting is false', async () => {
    writeProjectConfig('projectName: test\nenableSplitDeploymentJobs: false\n');
    let error: any = null;
    try {
      await assertSplitDeploymentJobsAllowed(['pre-deploy-actions-only']);
    } catch (e) {
      error = e;
    }
    expect(error, 'an error is thrown').to.not.equal(null);
    expect(error.message).to.contain('--pre-deploy-actions-only');
  });

  it('lets the flags run when the project sets enableSplitDeploymentJobs: true', async () => {
    writeProjectConfig('projectName: test\nenableSplitDeploymentJobs: true\n');
    await assertSplitDeploymentJobsAllowed(['post-deploy-actions-only']);
  });
});
