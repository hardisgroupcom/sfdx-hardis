import { expect } from 'chai';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { GITLAB_CI_FILE, updateMonitoringGitlabCi } from '../../../src/common/monitoring/monitoringGitlabCi.js';
import MonitorBackup from '../../../src/commands/hardis/org/monitor/backup.js';
import { PACKAGE_ROOT_DIR } from '../../../src/settings.js';

const template = fs.readFileSync(path.join(PACKAGE_ROOT_DIR, 'defaults', 'monitoring', GITLAB_CI_FILE), 'utf8');

describe('monitoringGitlabCi', () => {
  let repoDir: string;
  const originalEnv = process.env.AUTO_UPDATE_GITLAB_CI_YML;
  const originalCwd = process.cwd();

  beforeEach(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardis-gitlab-ci-'));
    process.env.AUTO_UPDATE_GITLAB_CI_YML = 'true';
  });

  afterEach(() => {
    process.chdir(originalCwd);
    if (originalEnv === undefined) {
      delete process.env.AUTO_UPDATE_GITLAB_CI_YML;
    } else {
      process.env.AUTO_UPDATE_GITLAB_CI_YML = originalEnv;
    }
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it('replaces an outdated .gitlab-ci.yml with the one of sfdx-hardis', async () => {
    fs.writeFileSync(path.join(repoDir, GITLAB_CI_FILE), 'image: oxsecurity/megalinter-salesforce:latest\n');
    expect(await updateMonitoringGitlabCi(repoDir)).to.equal('updated');
    expect(fs.readFileSync(path.join(repoDir, GITLAB_CI_FILE), 'utf8')).to.equal(template);
    expect(await updateMonitoringGitlabCi(repoDir)).to.equal('unchanged');
  });

  it('does nothing without AUTO_UPDATE_GITLAB_CI_YML or without a .gitlab-ci.yml', async () => {
    fs.writeFileSync(path.join(repoDir, GITLAB_CI_FILE), 'custom: true\n');
    delete process.env.AUTO_UPDATE_GITLAB_CI_YML;
    expect(await updateMonitoringGitlabCi(repoDir)).to.equal('skipped');
    expect(fs.readFileSync(path.join(repoDir, GITLAB_CI_FILE), 'utf8')).to.equal('custom: true\n');
    process.env.AUTO_UPDATE_GITLAB_CI_YML = 'true';
    fs.rmSync(path.join(repoDir, GITLAB_CI_FILE));
    expect(await updateMonitoringGitlabCi(repoDir)).to.equal('skipped');
  });

  // The backup job of a monitoring pipeline is the one the pipeline commits from (#2587)
  it('is applied by hardis:org:monitor:backup', async () => {
    fs.writeFileSync(path.join(repoDir, GITLAB_CI_FILE), 'image: oxsecurity/megalinter-salesforce:latest\n');
    process.chdir(repoDir);
    await (MonitorBackup.prototype as any).updateGitlabCi.call(Object.create(MonitorBackup.prototype));
    expect(fs.readFileSync(path.join(repoDir, GITLAB_CI_FILE), 'utf8')).to.equal(template);
  });
});
