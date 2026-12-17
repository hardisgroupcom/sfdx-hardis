/* eslint-disable @typescript-eslint/no-unused-expressions */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { expect } from 'chai';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { stubSfCommandUx } from '@salesforce/sf-plugins-core';
import PackageVersionInstall from '../../../../src/commands/hardis/package/install.js';
import { MetadataUtils } from '../../../../src/common/metadata-utils/index.js';

const PACKAGE_VERSION_ID = '04t000000000001AAA';

describe('hardis:package:install', () => {
  const $$ = new TestContext();
  const testOrg = new MockTestOrgData();

  let bin: string;
  const originalPath = process.env.PATH;
  const packages = [{ SubscriberPackageVersionId: PACKAGE_VERSION_ID }];
  const runInstall = () => PackageVersionInstall.run(['--agent', '--package', PACKAGE_VERSION_ID, '--target-org', testOrg.username]);
  const calls = () => readFileSync(join(bin, 'calls'), 'utf8').trim().split(/\r?\n/);
  const failList = () => writeFileSync(join(bin, 'fail'), '');

  beforeEach(async () => {
    await $$.stubAuths(testOrg);
    stubSfCommandUx($$.SANDBOX);
    delete globalThis.workaroundCliPackages;
    // Replace only the CLI process so both inventory handling and command construction run.
    bin = mkdtempSync(join(tmpdir(), 'package-install-'));
    if (process.platform === 'win32') {
      writeFileSync(join(bin, 'sf.cmd'), `@echo off
echo %*>>"%~dp0calls"
if "%2"=="installed" if exist "%~dp0fail" exit /b 1
echo {"status":0,"result":[]}
`);
    } else {
      writeFileSync(join(bin, 'sf'), `#!/bin/sh
echo "$*" >> "$(dirname "$0")/calls"
if [ "$2" = installed ] && [ -f "$(dirname "$0")/fail" ]; then exit 1; fi
echo '{"status":0,"result":[]}'
`, { mode: 0o700 });
    }
    process.env.PATH = bin + delimiter + originalPath;
  });

  afterEach(() => {
    process.env.PATH = originalPath;
    rmSync(bin, { recursive: true, force: true });
    $$.restore();
    delete globalThis.workaroundCliPackages;
  });

  it('lists, installs and refreshes on the selected org after an unrelated list failure', async () => {
    failList();
    await MetadataUtils.listInstalledPackages('previous', null);
    expect(globalThis.workaroundCliPackages).to.be.true;
    rmSync(join(bin, 'fail'));
    await runInstall();
    const [, initial, install, refresh] = calls();
    expect(initial).to.equal(`package installed list --target-org ${testOrg.username} --json`);
    expect(install).to.include(`package install --package ${PACKAGE_VERSION_ID} `).and.to.include(` -u ${testOrg.username}`);
    expect(refresh).to.equal(initial);
    expect(globalThis.workaroundCliPackages).to.be.true;
  });

  it('preserves the current list error and never starts installation', async () => {
    failList();
    let error: Error | undefined;
    try {
      await runInstall();
    } catch (e) {
      error = e as Error;
    }
    expect(calls()).to.deep.equal([`package installed list --target-org ${testOrg.username} --json`]);
    expect(error?.message).to.include('could not be read');
    expect(error?.cause).to.be.instanceOf(Error);
    expect(globalThis.workaroundCliPackages).to.be.undefined;
  });

  for (const context of ['install', 'deploy', 'scratch', 'none']) {
    it(`keeps the warning and skip for a non-strict ${context} caller`, async () => {
      failList();
      await MetadataUtils.installPackagesOnOrg(packages, null, null, context);
      expect(calls()).to.deep.equal(['package installed list --json']);
      expect(globalThis.workaroundCliPackages).to.be.true;
    });
  }
});
