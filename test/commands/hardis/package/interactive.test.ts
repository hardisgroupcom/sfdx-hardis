import { createHash, randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { existsSync, readFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { importOutsideCi } from '../../../helpers/importOutsideCi.js';

type FsUtils = typeof import('../../../../src/common/utils/fsUtils.js');
type InstallationKey = typeof import('../../../../src/common/utils/installationKey.js');
type InstallCommand = typeof import('../../../../src/commands/hardis/package/install.js');
type MetadataUtilsModule = typeof import('../../../../src/common/metadata-utils/index.js');
type WebSocketModule = typeof import('../../../../src/common/websocketClient.js');
type OrgUtils = typeof import('../../../../src/common/utils/orgUtils.js');
type ConfigModule = typeof import('../../../../src/config/index.js');

// CI mode is captured at import time. Exercise the interactive command with a private copy of the
// source modules loaded outside CI mode, in this process: relaunching mocha without CI recursed
// without end whenever a wrapper put CI back on child processes.
{
  describe('interactive package configuration', () => {
    let fs: FsUtils['default'];
    let withInstallationKey: InstallationKey['withInstallationKey'];
    let PackageVersionInstall: InstallCommand['default'];
    let MetadataUtils: MetadataUtilsModule['MetadataUtils'];
    let WebSocketClient: WebSocketModule['WebSocketClient'];
    let managePackageConfig: OrgUtils['managePackageConfig'];
    let getConfig: ConfigModule['getConfig'];

    before(async () => {
      ({ default: fs } = await importOutsideCi<FsUtils>('common/utils/fsUtils.js'));
      ({ withInstallationKey } = await importOutsideCi<InstallationKey>('common/utils/installationKey.js'));
      ({ default: PackageVersionInstall } = await importOutsideCi<InstallCommand>('commands/hardis/package/install.js'));
      ({ MetadataUtils } = await importOutsideCi<MetadataUtilsModule>('common/metadata-utils/index.js'));
      ({ WebSocketClient } = await importOutsideCi<WebSocketModule>('common/websocketClient.js'));
      ({ managePackageConfig } = await importOutsideCi<OrgUtils>('common/utils/orgUtils.js'));
      ({ getConfig } = await importOutsideCi<ConfigModule>('config/index.js'));
    });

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

    const stubSend = () => $$.SANDBOX.stub(WebSocketClient, 'sendMessage');
    let send: ReturnType<typeof stubSend>;

    beforeEach(async () => {
      await $$.stubAuths(org);
      dir = mkdtempSync(join(tmpdir(), 'interactive-install-'));
      process.chdir(dir);
      writeFileSync('.sfdx-hardis.yml', 'installedPackages: []\n');
      answers = [];
      choices = [];
      $$.SANDBOX.stub(WebSocketClient, 'isAlive').returns(true);
      send = stubSend();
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

    it('rejects lossy installation keys before launch', async () => {
      let launched = false;
      for (const key of ['', ' x', 'x ', '#x', '//x', 'x\n--wait', 'x\r', '\0', '\ud800']) {
        const error = await withInstallationKey(key, async () => { launched = true; }).catch(e => e);
        expect(error?.message).to.equal('Unsupported installation key format');
      }
      expect(launched).to.equal(false);
    });
    for (const [label, status, exit, collision] of [
      ['success', 0, 0], ['failure', 1, 1], ['exit alone', 0, 2],
      ['unknown option', 0, 0, '--unknown'], ['short prefix', 0, 0, '-zTest'], ['terminator', 0, 0, '--'],
      ['field collision', 1, 0, 'status'], ['digit collision', 1, 0, '1'],
      ['quote collision', 1, 0, '"'], ['malformed', null, 0], ['missing status', undefined, 0],
    ] as const) {
      it(`keeps the installation key private and checks sf responses for ${label}`, async () => {
        const nonce = randomUUID();
        const key = collision ?? (status === 0 ? nonce : nonce + String.fromCharCode(32, 36, 38, 39, 34, 92, 59, 96, 124));
        const digest = createHash('sha256').update(key).digest('hex');
        answers = ['other', installed.SubscriberPackageVersionId, key, 'all', 'scratch-deploy'];
        const list = $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages');
        list.onFirstCall().resolves([]);
        list.resolves([installed]);
        // Echo the actual argument on both streams, recording only whether it arrived intact.
        writeFileSync('fixture.cjs', `
          const args = process.argv.slice(2);
          const fs = require('node:fs');
          const flags = args[args.indexOf('--flags-dir') + 1];
          const file = require('node:path').join(flags, 'installation-key');
          const value = fs.readFileSync(file, 'utf8');
          fs.writeFileSync('flags-path', flags);
          const privateModes = process.platform === 'win32' ||
            ((fs.statSync(flags).mode & 0o777) === 0o700 && (fs.statSync(file).mode & 0o777) === 0o600);
          const exact = privateModes && (value.length < 8 || ![...args, ...Object.values(process.env)].some(item => item.includes(value))) &&
            !process.env.DEBUG && !process.env.NODE_DEBUG && process.env.SF_DISABLE_LOG_FILE === 'true' &&
            require('node:crypto').createHash('sha256').update(value).digest('hex') === '${digest}';
          require('node:fs').appendFileSync('calls', exact ? 'Y' : 'N');
          console.error(value);
          console.log(${status} === null ? value : JSON.stringify({ status: ${status}, message: 'fixture ' + value }));
          process.exitCode = ${exit};
        `);
        if (process.platform === 'win32') {
          writeFileSync('sf.cmd', `@echo off\r\n"${process.execPath}" fixture.cjs %*\r\n`);
        } else {
          writeFileSync('sf', `#!/bin/sh\nexec "${process.execPath}" fixture.cjs "$@"\n`, { mode: 0o700 });
        }

        const leaks = new Set<string>();
        const check = (channel: string, value: unknown) => {
          if (String(value).includes(nonce)) leaks.add(channel);
          return true;
        };
        const events: string[] = [];
        const outcomes: boolean[] = [];
        send.callsFake(({ event, data }) => {
          events.push(event);
          if (event === 'commandSubCommandEnd') outcomes.push(data.success);
          check(event, JSON.stringify(data));
        });
        const originalPath = process.env.PATH;
        const originalLog = globalThis.hardisLogFileStream;
        const stdout = $$.SANDBOX.stub(process.stdout, 'write').callsFake(chunk => check('stdout/JSON', chunk));
        const stderr = $$.SANDBOX.stub(process.stderr, 'write').callsFake(chunk => check('stderr/spinner', chunk));
        let failed = false;
        try {
          process.env.PATH = dir;
          globalThis.hardisLogFileStream = { write: (chunk: unknown) => check('log', chunk) } as typeof originalLog;
          const result = await PackageVersionInstall.run(['--target-org', org.username, '--json']);
          check('result', JSON.stringify(result));
        } catch (error) {
          failed = true;
          check('error', inspect(error, { depth: null, maxStringLength: null }));
          check('serialized error', JSON.stringify(error));
        } finally {
          stdout.restore();
          stderr.restore();
          globalThis.hardisLogFileStream = originalLog;
          process.env.PATH = originalPath;
        }
        expect(readFileSync('calls', 'utf8')).to.equal('Y');
        expect(existsSync(readFileSync('flags-path', 'utf8'))).to.equal(false);
        expect(failed).to.equal(status !== 0 || exit !== 0);
        expect(outcomes).to.deep.equal([!failed]);
        expect(events).to.include.members(['commandSubCommandStart', 'commandSubCommandEnd']);
        expect([...leaks]).to.deep.equal([]);
      });
    }

    it('shows why a keyed install failed with the key masked', async () => {
      $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages').resolves([]);
      writeFileSync('dependency.cjs', `
        console.log(JSON.stringify({ status: 1, message: 'Dependency Base required, key secret-key refused' }));
        process.exitCode = 1;
      `);
      if (process.platform === 'win32') {
        writeFileSync('sf.cmd', `@echo off\r\n"${process.execPath}" dependency.cjs\r\n`);
      } else {
        writeFileSync('sf', `#!/bin/sh\nexec "${process.execPath}" dependency.cjs\n`, { mode: 0o700 });
      }
      const originalPath = process.env.PATH;
      try {
        process.env.PATH = dir;
        const error = await MetadataUtils.installPackagesOnOrg([{ ...installed, installationkey: 'secret-key' }], 'offline', null, 'none',
          { failOnListError: true }).catch(e => e);
        expect(error?.message).to.include('Package installation failed: Dependency Base required, key *** refused');
        expect(error?.message).not.to.include('secret-key');
      } finally {
        process.env.PATH = originalPath;
      }
    });

    it('removes the key folders that a killed process left behind', async () => {
      const stale = join(tmpdir(), 'sf-key-old999');
      const recent = join(tmpdir(), 'sf-key-new999');
      for (const folder of [stale, recent]) {
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, 'installation-key'), 'left');
      }
      const old = new Date(Date.now() - 3 * 60 * 60_000);
      utimesSync(stale, old, old);
      try {
        await withInstallationKey('key', async () => undefined);
        expect(existsSync(stale)).to.equal(false);
        expect(existsSync(recent)).to.equal(true);
      } finally {
        rmSync(stale, { recursive: true, force: true });
        rmSync(recent, { recursive: true, force: true });
      }
    });

    it('recognizes a newer version even when the key overlaps the message', async () => {
      $$.SANDBOX.stub(MetadataUtils, 'listInstalledPackages').resolves([]);
      const onInstalled = $$.SANDBOX.spy();
      writeFileSync('newer.cjs', `
        console.log(JSON.stringify({ status: 1, message: 'A newer version of this package is currently installed.' }));
        process.exitCode = 1;
      `);
      if (process.platform === 'win32') {
        writeFileSync('sf.cmd', `@echo off\r\n"${process.execPath}" newer.cjs\r\n`);
      } else {
        writeFileSync('sf', `#!/bin/sh\nexec "${process.execPath}" newer.cjs\n`, { mode: 0o700 });
      }
      const originalPath = process.env.PATH;
      try {
        process.env.PATH = dir;
        await MetadataUtils.installPackagesOnOrg([{ ...installed, installationkey: 'newer' }], 'offline', null, 'none',
          { failOnListError: true, onInstalled });
        expect(onInstalled.called).to.equal(false);
      } finally {
        process.env.PATH = originalPath;
      }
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
