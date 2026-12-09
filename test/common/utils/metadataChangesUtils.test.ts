/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import * as os from 'os';
import * as path from 'path';
import { simpleGit } from 'simple-git';
// Enter the gitProvider import cycle through its barrel first (see promotionBranchUtils.test.ts)
import '../../../src/common/gitProvider/index.js';
import type { CommonPullRequestInfo } from '../../../src/common/gitProvider/index.js';
import fs from '../../../src/common/utils/fsUtils.js';
import {
  listMetadataFiles,
  MetadataDeploymentSkipOptions,
  resolveMetadataDeploymentSkip,
} from '../../../src/common/utils/metadataChangesUtils.js';

const originalCwd = process.cwd();
const ENV_VARS = ['SKIP_DEPLOYMENT_WITHOUT_METADATA_CHANGES', 'FORCE_TARGET_BRANCH', 'PACKAGE_XML_TO_DEPLOY', 'CONFIG_BRANCH', 'FORCE_DEPLOY', 'FORCE_DEPLOY_integration'];

function options(overrides: Partial<MetadataDeploymentSkipOptions> = {}): MetadataDeploymentSkipOptions {
  return {
    checkOnly: false,
    ci: true,
    majorBranchCheck: false,
    configInfo: {},
    prInfo: null,
    latestCommit: null,
    currentGitBranch: 'integration',
    ...overrides,
  };
}

function prInfo(overrides: Partial<CommonPullRequestInfo> = {}): CommonPullRequestInfo {
  return {
    idNumber: 12,
    idStr: '12',
    sourceBranch: 'feature/story',
    targetBranch: 'integration',
    title: 'US-12 My story',
    description: '',
    authorName: 'someone',
    webUrl: 'https://git.example.com/pr/12',
    customBehaviors: {},
    providerInfo: {},
    ...overrides,
  } as CommonPullRequestInfo;
}

async function makeRepo(): Promise<string> {
  const repo = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hardis-metadata-changes-')));
  const g = simpleGit(repo);
  await g.init();
  await g.addConfig('user.email', 'hardis-test@example.com');
  await g.addConfig('user.name', 'Hardis Test');
  await g.addConfig('commit.gpgsign', 'false');
  await g.addConfig('core.autocrlf', 'false');
  return repo;
}

async function commit(repo: string, files: Record<string, string>, message: string): Promise<void> {
  const g = simpleGit(repo);
  for (const [file, content] of Object.entries(files)) {
    await fs.ensureDir(path.dirname(path.join(repo, file)));
    await fs.writeFile(path.join(repo, file), content);
    await g.add(file);
  }
  await g.commit(message);
}

describe('metadataChangesUtils', () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const name of ENV_VARS) {
      savedEnv[name] = process.env[name];
      delete process.env[name];
    }
  });

  afterEach(() => {
    process.chdir(originalCwd);
    for (const name of ENV_VARS) {
      if (savedEnv[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = savedEnv[name];
      }
    }
  });

  describe('listMetadataFiles()', () => {
    const rules = {
      directories: ['force-app', './packages/core/', 'manifest'],
      files: ['sfdx-project.json', '.forceignore', 'config/.sfdx-hardis.yml', 'config/branches/.sfdx-hardis.integration.yml', './custom/deploy-package.xml'],
    };

    it('keeps the sources, the manifests and the deployment config files', () => {
      const changed = [
        'force-app/main/default/classes/Invoice.cls',
        'packages/core/main/default/objects/Account/fields/Score__c.field-meta.xml',
        'manifest/destructiveChanges.xml',
        'config/package.xml',
        'config/.sfdx-hardis.yml',
        'config/branches/.sfdx-hardis.integration.yml',
        'sfdx-project.json',
        '.forceignore',
        'custom/deploy-package.xml',
      ];
      expect(listMetadataFiles(changed, rules)).to.deep.equal(changed);
    });

    it('leaves out docs, CI files, deployment actions and the config of another branch', () => {
      const changed = [
        'README.md',
        '.github/workflows/check.yml',
        'scripts/actions/.sfdx-hardis.12.yml',
        'scripts/apex/assign-group.apex',
        'config/branches/.sfdx-hardis.uat.yml',
        'config/project-scratch-def.json',
        'force-app-extra/readme.md',
        'docs/manifest/package.xml',
      ];
      expect(listMetadataFiles(changed, rules)).to.deep.equal([]);
    });

    it('counts every file when a package directory is the repository root', () => {
      expect(listMetadataFiles(['README.md'], { directories: ['.'], files: [] })).to.deep.equal(['README.md']);
    });
  });

  describe('resolveMetadataDeploymentSkip() rules that need no git', () => {
    it('always deploys outside CI and for a major branch check', async () => {
      expect(await resolveMetadataDeploymentSkip(options({ ci: false }))).to.deep.equal({ skip: false, cause: 'not-ci' });
      expect(await resolveMetadataDeploymentSkip(options({ majorBranchCheck: true }))).to.deep.equal({ skip: false, cause: 'major-branch-check' });
    });

    it('is turned off by the config or by the env variable, the env variable winning', async () => {
      expect(await resolveMetadataDeploymentSkip(options({ configInfo: { skipDeploymentWithoutMetadataChanges: false } }))).to.deep.equal({ skip: false, cause: 'disabled' });
      process.env.SKIP_DEPLOYMENT_WITHOUT_METADATA_CHANGES = 'false';
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.equal({ skip: false, cause: 'disabled' });
      // true in the env variable turns it back on over the config: the next rule (no target branch) decides
      process.env.SKIP_DEPLOYMENT_WITHOUT_METADATA_CHANGES = 'true';
      const decision = await resolveMetadataDeploymentSkip(options({ configInfo: { skipDeploymentWithoutMetadataChanges: false }, checkOnly: true }));
      expect(decision).to.deep.equal({ skip: false, cause: 'no-target' });
    });

    it('deploys when FORCE_DEPLOY is on the Pull Request or in the latest commit', async () => {
      expect(await resolveMetadataDeploymentSkip(options({ prInfo: prInfo({ customBehaviors: { forceDeployment: true } }) }))).to.deep.equal({ skip: false, cause: 'force-deploy' });
      expect(await resolveMetadataDeploymentSkip(options({ latestCommit: { message: 'Update README (force-deploy)' } }))).to.deep.equal({ skip: false, cause: 'force-deploy' });
    });

    it('deploys when a FORCE_DEPLOY env variable is set, even without a Pull Request', async () => {
      process.env.FORCE_DEPLOY = 'true';
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.equal({ skip: false, cause: 'force-deploy' });
      delete process.env.FORCE_DEPLOY;
      process.env.FORCE_DEPLOY_integration = 'true';
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.equal({ skip: false, cause: 'force-deploy' });
    });

    it('deploys a check job that has no target branch', async () => {
      expect(await resolveMetadataDeploymentSkip(options({ checkOnly: true, currentGitBranch: 'feature/story' }))).to.deep.equal({ skip: false, cause: 'no-target' });
    });
  });

  describe('resolveMetadataDeploymentSkip() on a real git repository', () => {
    let repo: string;

    beforeEach(async () => {
      repo = await makeRepo();
      await commit(
        repo,
        {
          'sfdx-project.json': JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }] }),
          'force-app/main/default/classes/Invoice.cls': 'public class Invoice {}\n',
          'manifest/package.xml': '<Package/>\n',
          'README.md': 'Project\n',
        },
        'project'
      );
      await simpleGit(repo).branch(['-M', 'integration']);
      process.chdir(repo);
    });

    it('skips a merge that changed no metadata', async () => {
      await commit(repo, { 'README.md': 'Project, documented\n', 'scripts/actions/.sfdx-hardis.12.yml': 'commandsPostDeploy: []\n' }, 'US-12 Docs and actions');
      const decision = await resolveMetadataDeploymentSkip(options());
      expect(decision).to.deep.equal({ skip: true, from: 'HEAD^', to: 'HEAD', changedFiles: ['README.md', 'scripts/actions/.sfdx-hardis.12.yml'] });
    });

    it('deploys a merge that changed a source, a manifest or the config of its branch', async () => {
      await commit(repo, { 'force-app/main/default/classes/Invoice.cls': 'public class Invoice { }\n' }, 'US-13 Apex');
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.include({ skip: false, cause: 'metadata-changed' });
      await commit(repo, { 'config/branches/.sfdx-hardis.integration.yml': 'targetUsername: me\n' }, 'Integration config');
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.equal({
        skip: false,
        cause: 'metadata-changed',
        metadataFiles: ['config/branches/.sfdx-hardis.integration.yml'],
      });
      // The config of another branch does not change what this org receives
      await commit(repo, { 'config/branches/.sfdx-hardis.uat.yml': 'targetUsername: me\n' }, 'UAT config');
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.include({ skip: true });
    });

    it('deploys when the parent commit can not be read', async () => {
      const decision = await resolveMetadataDeploymentSkip(options());
      expect(decision).to.deep.equal({ skip: false, cause: 'unknown' });
    });

    it('compares a Pull Request with its target branch in a check job', async () => {
      const g = simpleGit(repo);
      await g.checkout(['-b', 'feature/story']);
      await commit(repo, { 'README.md': 'Project, documented\n' }, 'US-12 Docs');
      // A change on the target branch since the branch point is not part of the Pull Request
      await g.checkout('integration');
      await commit(repo, { 'force-app/main/default/classes/Other.cls': 'public class Other {}\n' }, 'US-11 Apex');
      await g.checkout('feature/story');
      const check = options({ checkOnly: true, currentGitBranch: 'feature/story', prInfo: prInfo() });
      expect(await resolveMetadataDeploymentSkip(check)).to.deep.include({ skip: true, changedFiles: ['README.md'] });
      await commit(repo, { 'manifest/package.xml': '<Package><types/></Package>\n' }, 'US-12 Manifest');
      expect(await resolveMetadataDeploymentSkip(check)).to.deep.equal({ skip: false, cause: 'metadata-changed', metadataFiles: ['manifest/package.xml'] });
    });

    it('counts a source moved out of a package directory by its old path', async () => {
      await fs.ensureDir(path.join(repo, 'archive'));
      await simpleGit(repo).mv('force-app/main/default/classes/Invoice.cls', 'archive/Invoice.cls');
      await simpleGit(repo).commit('Archive Invoice');
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.equal({
        skip: false,
        cause: 'metadata-changed',
        metadataFiles: ['force-app/main/default/classes/Invoice.cls'],
      });
    });

    it('deploys a check job whose source branch has the name of its target branch', async () => {
      const check = options({ checkOnly: true, prInfo: prInfo({ sourceBranch: 'integration' }) });
      expect(await resolveMetadataDeploymentSkip(check)).to.deep.equal({ skip: false, cause: 'unknown' });
    });

    it('counts a manifest configured outside manifest/', async () => {
      await commit(repo, { 'deploy/main-package.xml': '<Package/>\n' }, 'Custom manifest');
      expect(await resolveMetadataDeploymentSkip(options({ configInfo: { packageXmlToDeploy: './deploy/main-package.xml' } }))).to.deep.include({ skip: false, cause: 'metadata-changed' });
      process.env.PACKAGE_XML_TO_DEPLOY = 'deploy/main-package.xml';
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.include({ skip: false, cause: 'metadata-changed' });
      delete process.env.PACKAGE_XML_TO_DEPLOY;
      expect(await resolveMetadataDeploymentSkip(options())).to.deep.include({ skip: true });
    });
  });
});
