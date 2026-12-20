/* eslint-disable @typescript-eslint/no-unused-expressions */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { expect } from 'chai';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { stubSfCommandUx } from '@salesforce/sf-plugins-core';
import PackageVersionInstall from '../../../../src/commands/hardis/package/install.js';
import { MetadataUtils } from '../../../../src/common/metadata-utils/index.js';
import { AsyncJob } from '../../../../src/common/utils/asyncJob.js';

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
if "%2"=="install" if exist "%~dp0newer" (echo A newer version of this package is currently installed. & exit /b 1)
if "%2"=="install" if exist "%~dp0fail-refresh" echo fail>"%~dp0fail"
if "%2"=="install" echo installed>"%~dp0installed"
if exist "%~dp0installed" (echo {"status":0,"result":[{"SubscriberPackageVersionId":"04t000000000001"}]} & exit /b 0)
echo {"status":0,"result":[]}
`);
    } else {
      writeFileSync(join(bin, 'sf'), `#!/bin/sh
echo "$*" >> "$(dirname "$0")/calls"
if [ "$2" = installed ] && [ -f "$(dirname "$0")/fail" ]; then exit 1; fi
if [ "$2" = install ] && [ -f "$(dirname "$0")/newer" ]; then echo 'A newer version of this package is currently installed.'; exit 1; fi
if [ "$2" = install ] && [ -f "$(dirname "$0")/fail-refresh" ]; then touch "$(dirname "$0")/fail"; fi
if [ "$2" = install ]; then touch "$(dirname "$0")/installed"; fi
if [ -f "$(dirname "$0")/installed" ]; then echo '{"status":0,"result":[{"SubscriberPackageVersionId":"04t000000000001"}]}'; exit 0; fi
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

  it('checks the selected org and leaves asynchronous submission success undecided', async () => {
    const list = $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages').resolves([]);
    const id = '0Hf000000000001AAA';
    $$.SANDBOX.stub(AsyncJob.prototype, 'start').callsFake(async (_options, prepare) => {
      await prepare();
      return { id, status: 'Queued', done: false };
    });
    const result = await PackageVersionInstall.run([
      '--agent', '--async', '--approve', '--package', PACKAGE_VERSION_ID, '--target-org', testOrg.username,
    ]);
    expect(list.callCount).to.equal(1);
    expect(list.firstCall.args[0]).to.equal(testOrg.username);
    expect(result).to.include({ id, done: false, success: null });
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

  for (const [scenario, message] of [['failed', 'could not be refreshed'], ['empty', 'was empty'], ['wrong', 'requested version']]) {
    it(`rejects a ${scenario} final inventory without retrying installation`, async () => {
      const list = $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages');
      list.onFirstCall().resolves([]);
      if (scenario === 'failed') {
        list.onSecondCall().rejects(Object.assign(new Error('private CLI output'), { code: 7 }));
      } else {
        list.onSecondCall().resolves(scenario === 'empty' ? [] : [{ SubscriberPackageVersionId: '04t000000000002AAA' }]);
      }
      let error: Error | undefined;
      try {
        await runInstall();
      } catch (e) {
        error = e as Error;
      }
      expect(error?.message).to.include(message);
      if (scenario === 'failed') {
        expect((error?.cause as Error).message).to.equal('sf package installed list (exit 7)');
      }
      expect(list.callCount).to.equal(2);
      expect(calls()).to.have.length(1);
    });
  }

  it('returns a nonzero JSON status when only the refresh fails', async () => {
    const previous = process.exitCode;
    try {
      process.exitCode = 0;
      writeFileSync(join(bin, 'fail-refresh'), '');
      await PackageVersionInstall.run(['--agent', '--json', '--package', PACKAGE_VERSION_ID, '--target-org', testOrg.username])
        .catch((error) => {
          expect(error.toJson().status).to.equal(1);
          expect(error.message).to.include('could not be refreshed');
        });
      expect(process.exitCode).to.equal(1);
      expect(calls()).to.have.length(3);
      expect(globalThis.workaroundCliPackages).to.be.undefined;
    } finally {
      process.exitCode = previous;
    }
  });

  it('does not require a downgraded version after Salesforce reports a newer version', async () => {
    writeFileSync(join(bin, 'newer'), '');
    await runInstall();
    expect(calls()).to.have.length(3);
  });

  const short = PACKAGE_VERSION_ID.slice(0, 15);
  for (const [requested, installed, expected] of [
    [short, PACKAGE_VERSION_ID, 0],
    [PACKAGE_VERSION_ID, short, 0],
    [short, '04t000000000002AAA', 1],
    [short, PACKAGE_VERSION_ID.toUpperCase(), 1],
    [short, short + 'A', 1],
    [short, short + '!!!', 1],
    [PACKAGE_VERSION_ID, short + 'BBB', 1],
    [short, null, 1],
    [short, { length: 18 }, 1],
  ] as const) {
    it(`makes ${expected} install requests for ${requested} with ${installed} installed`, async () => {
      $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages').resolves([{ SubscriberPackageVersionId: installed }]);
      await MetadataUtils.installPackagesOnOrg([{ SubscriberPackageVersionId: requested }]);
      expect(existsSync(join(bin, 'calls')) ? calls().length : 0).to.equal(expected);
    });
  }

  for (const context of ['install', 'deploy', 'scratch', 'none']) {
    it(`keeps the warning and skip for a non-strict ${context} caller`, async () => {
      failList();
      await MetadataUtils.installPackagesOnOrg(packages, null, null, context);
      expect(calls()).to.deep.equal(['package installed list --json']);
      expect(globalThis.workaroundCliPackages).to.be.true;
    });
  }
});
