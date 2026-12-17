import fs from '../../../../src/common/utils/fsUtils.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'chai';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { stubSfCommandUx } from '@salesforce/sf-plugins-core';
import PackageVersionInstall from '../../../../src/commands/hardis/package/install.js';
import { MetadataUtils } from '../../../../src/common/metadata-utils/index.js';
import { WebSocketClient } from '../../../../src/common/websocketClient.js';
import { managePackageConfig } from '../../../../src/common/utils/orgUtils.js';
import { getConfig } from '../../../../src/config/index.js';

// CI mode is captured at import time. Exercise the interactive command in a fresh process.
if (process.env.CI != null) {
  it('runs interactive package configuration outside CI mode', () => {
    const env = { ...process.env };
    delete env.CI;
    execFileSync(process.execPath, ['node_modules/mocha/bin/mocha.js', fileURLToPath(import.meta.url)], { env, stdio: 'inherit' });
  });
} else {
  describe('interactive package configuration', () => {
    const $$ = new TestContext();
    const org = new MockTestOrgData();
    const installed = {
      SubscriberPackageName: 'Example',
      SubscriberPackageId: '033000000000001AAA',
      SubscriberPackageVersionId: '04t000000000001AAA',
      SubscriberPackageVersionNumber: '2.0',
    };
    const cwd = process.cwd();
    let dir: string;
    let answers: unknown[];
    let choices: any[];
    it('reports verified installation and a failed save in JSON without exposing file contents', async () => {
      const previous = process.exitCode;
      const version = installed.SubscriberPackageVersionId;
      answers = ['all', 'scratch-deploy'];
      $$.SANDBOX.stub(MetadataUtils, 'installPackagesOnOrg').callsFake(async (_packages, _org, _command, _context, options) => {
        options?.onInstalled?.(version);
      });
      $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages').resolves([{ ...installed }]);
      $$.SANDBOX.stub(fs, 'writeFile').rejects(Object.assign(new Error('private YAML contents'), { code: 'EACCES' }));
      try {
        process.exitCode = 0;
        await PackageVersionInstall.run(['--json', '--package', version, '--target-org', org.username]).catch((error) => {
          expect(error.message).to.include('installed on the target org');
          expect(error.message).to.include('could not be saved');
          expect(error.toJson().status).to.equal(1);
          expect(JSON.stringify(error.toJson())).not.to.include('private YAML contents');
        });
        expect(process.exitCode).to.equal(1);
        expect(answers).to.deep.equal([]);
      } finally {
        process.exitCode = previous;
      }
    });


    beforeEach(async () => {
      await $$.stubAuths(org);
      stubSfCommandUx($$.SANDBOX);
      dir = mkdtempSync(join(tmpdir(), 'interactive-install-'));
      process.chdir(dir);
      writeFileSync('.sfdx-hardis.yml', 'installedPackages: []\n');
      answers = [];
      choices = [];
      $$.SANDBOX.stub(WebSocketClient, 'isAlive').returns(true);
      $$.SANDBOX.stub(WebSocketClient, 'sendMessage');
      $$.SANDBOX.stub(WebSocketClient, 'sendPrompts').callsFake(async ([question]) => {
        if (question.type === 'multiselect') {
          choices = question.choices.map((choice) => ({ ...choice.value }));
          expect(choices.length).to.be.greaterThan(0);
        }
        expect(answers.length).to.be.greaterThan(0);
        const answer = answers.shift();
        return [{ [question.name]: answer === "all" ? question.choices.map((choice) => choice.value) : answer }];
      });
    });

    afterEach(() => {
      process.chdir(cwd);
      rmSync(dir, { recursive: true, force: true });
      $$.restore();
    });

    for (const mode of ['scratch-deploy', 'none']) {
      it(`offers only the installed Other version and respects ${mode}`, async () => {
        const version = installed.SubscriberPackageVersionId.slice(0, 15);
        answers = ['other', version, 'test-token', 'all', mode];
        $$.SANDBOX.stub(MetadataUtils, 'installPackagesOnOrg').resolves();
        $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages').resolves([
          { SubscriberPackageVersionId: '04t000000000002AAA' }, { ...installed },
        ]);
        await PackageVersionInstall.run(['--target-org', org.username]);
        expect(answers).to.deep.equal([]);
        expect(choices).to.deep.equal([installed]);
        expect((await getConfig('project')).installedPackages).to.deep.equal(mode === 'none' ? [] : [
          { ...installed, installOnScratchOrgs: true, installDuringDeployments: true },
        ]);
      });
    }

    it('skips the prompt for missing identities or conflicting package IDs', async () => {
      await managePackageConfig([{}, installed], [{}, { ...installed, SubscriberPackageId: '033000000000002AAA' }]);
      expect((await getConfig('project')).installedPackages).to.deep.equal([]);
    });

    it('saves an upgrade without prompting and preserves project settings', async () => {
      const previous = { ...installed, Id: 'local', SubscriberPackageVersionId: '04t000000000002AAA', installOnScratchOrgs: true };
      writeFileSync('.sfdx-hardis.yml', JSON.stringify({ installedPackages: [previous] }));
      await managePackageConfig([{ ...installed, Id: 'remote' }], [{ SubscriberPackageVersionId: installed.SubscriberPackageVersionId }]);
      expect((await getConfig('project')).installedPackages).to.deep.equal([{ ...previous, ...installed }]);
    });

    it('keeps package identity across versions and allows an empty selection', async () => {
      answers = [[]];
      await managePackageConfig([installed], [{ ...installed, SubscriberPackageVersionId: '04t000000000002AAA' }]);
      expect(choices).to.deep.equal([installed]);
      expect((await getConfig('project')).installedPackages).to.deep.equal([]);
    });
  });
}
