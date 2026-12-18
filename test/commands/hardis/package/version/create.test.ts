import childProcess from 'node:child_process';
import { expect } from 'chai';
import sinon from 'sinon';
import { SfProject } from '@salesforce/core';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { stubSfCommandUx } from '@salesforce/sf-plugins-core';
import PackageVersionCreate from '../../../../../src/commands/hardis/package/version/create.js';

describe('hardis:package:version:create --install', () => {
  const $$ = new TestContext();

  afterEach(() => {
    $$.restore();
    Reflect.deleteProperty(globalThis, 'workaroundCliPackages');
  });

  it('returns the created version ID without installing when the initial inventory fails', async () => {
    const hub = new MockTestOrgData();
    hub.isDevHub = true;
    await $$.stubAuths(hub);
    $$.inProject();
    stubSfCommandUx($$.SANDBOX);
    Reflect.deleteProperty(globalThis, 'workaroundCliPackages');
    $$.SANDBOX.stub(SfProject.prototype, 'getUniquePackageDirectories').returns([
      { name: 'Demo', package: 'Demo', path: 'force-app', fullPath: 'force-app', versionNumber: '1.0.0.NEXT' },
    ]);

    const versionId = '04t000000000001AAA';
    // Node's exec delegates to execFile even when the command runner has already promisified exec.
    const execFile = $$.SANDBOX.stub(childProcess, 'execFile').throws('Unexpected subprocess');
    const created = JSON.stringify({ status: 0, result: { SubscriberPackageVersionId: versionId } });
    execFile.withArgs(sinon.match(/^sf package version create /)).callsArgWith(2, null, created, '');
    execFile.withArgs(sinon.match(/^sf package installed list\b/)).callsArgWith(2, new Error('Inventory unavailable'), '{}', '');

    const result = await PackageVersionCreate.run(['--agent', '--package', 'Demo', '--install', '--target-dev-hub', hub.username]);

    expect(execFile.getCalls().map(({ args }) => args[0].split(' ').slice(0, 4).join(' '))).to.deep.equal([
      'sf package version create',
      'sf package installed list',
    ]);
    expect(result).to.have.property('packageVersionId', versionId);
  });
});
