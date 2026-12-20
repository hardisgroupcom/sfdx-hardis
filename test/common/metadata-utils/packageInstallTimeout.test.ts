import { expect } from 'chai';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { MetadataUtils } from '../../../src/common/metadata-utils/index.js';
import { waitForPackageInstall } from '../../../src/common/metadata-utils/packageInstallWait.js';

const requestId = '0Hf000000000001AAA';
const version = '04t000000000001AAA';
const dependent = '04t000000000002AAA';

describe('package install reports', () => {
  const report = (Status: string, Id = requestId) => ({
    status: 0, stderr: '', stdout: JSON.stringify({
      status: 0, result: { Id, Status, SubscriberPackageVersionKey: version.slice(0, 15) },
    }),
  });

  it('classifies a newer version without returning the CLI message', async () => {
    const message = 'A newer version of this package is currently installed.';
    const result = JSON.parse(report('ERROR').stdout).result;
    const requests = [
      { status: 1, name: 'PackageInstallError', message },
      { status: 0, result: { ...result, Errors: { errors: [{ message }] } } },
    ];
    for (const body of requests) {
      const status = await waitForPackageInstall('sf', requestId, version, null, Date.now() + 5000,
        async () => ({ status: body.status, stdout: JSON.stringify(body), stderr: '' }));
      expect(status).to.equal('newerVersion');
    }
  });

  it('rejects a success payload when the process or JSON status signals failure', async () => {
    const success = report('SUCCESS');
    for (const result of [
      { ...success, status: 1 },
      { ...success, stdout: JSON.stringify({ ...JSON.parse(success.stdout), status: 1 }) },
    ]) {
      const status = await waitForPackageInstall('sf', requestId, version, null, 5000,
        async () => result, async () => { throw new Error('unexpected poll'); }, () => 0);
      expect(status).to.equal('UNKNOWN');
    }
  });

  it('stops polling on an unrecognised report status', async () => {
    let time = 0;
    const status = await waitForPackageInstall('sf', requestId, version, null, 5000,
      async () => report('UNEXPECTED'), async ms => { time += ms; }, () => time);
    expect(status).to.equal('UNKNOWN');
    expect(time).to.equal(0);
  });

  it('bounds each report and the final delay by the remaining hour', async () => {
    let time = 0;
    const limits: number[] = [];
    const status = await waitForPackageInstall('sf', requestId, version, null, 60 * 60_000,
      async (_sf, args, options) => {
        expect(args).to.deep.equal(['package', 'install', 'report', '--request-id', requestId, '--json']);
        limits.push(options!.timeoutMs!);
        return report('UNKNOWN');
      }, async ms => { time += ms; }, () => time);
    expect(status).to.equal('UNKNOWN');
    expect(time).to.equal(60 * 60_000);
    expect(limits).to.have.length(720);
    expect(limits[0]).to.equal(30_000);
    expect(limits.at(-1)).to.equal(5000);
  });

  it('deducts report runtime before sleeping for the remainder of a partial interval', async () => {
    let time = 0;
    const delays: number[] = [];
    const status = await waitForPackageInstall('sf', requestId, version, null, 4200,
      async () => {
        time += 700;
        return report('IN_PROGRESS');
      }, async ms => { delays.push(ms); time += ms; }, () => time);
    expect(status).to.equal('UNKNOWN');
    expect(delays).to.deep.equal([3500]);
  });

  it('observes pending, then success on the same request', async () => {
    const states = ['IN_PROGRESS', 'SUCCESS'];
    const status = await waitForPackageInstall('sf', requestId, version, null, Date.now() + 10000,
      async () => report(states.shift()!), async () => {});
    expect(status).to.equal('SUCCESS');
    expect(states).to.deep.equal([]);
  });

  it('rejects success for another request and recognizes terminal failure', async () => {
    const wait = (result: ReturnType<typeof report>) => waitForPackageInstall('sf', requestId, version, null,
      Date.now() + 10000, async () => result);
    expect(await wait(report('SUCCESS', '0Hf000000000002AAA'))).to.equal('UNKNOWN');
    expect(await wait(report('ERROR'))).to.equal('ERROR');
    expect(await wait({ status: 1, stdout: 'untrusted output', stderr: '' })).to.equal('UNKNOWN');
  });
});

describe('synchronous package install wait', () => {
  const originalPath = process.env.PATH;
  let bin: string;

  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), 'package-wait-'));
    process.env.PATH = bin + delimiter + originalPath;
  });

  afterEach(() => {
    process.env.PATH = originalPath;
    rmSync(bin, { recursive: true, force: true });
  });

  for (const installationkey of ['', 'fixture-only-password']) {
    for (const [status, id, returnedVersion = version] of [
      ['IN_PROGRESS', requestId], ['UNKNOWN', requestId], ['SUCCESS', requestId],
      ['IN_PROGRESS', 'invalid-id'], ['SUCCESS', requestId, dependent],
    ]) {
      it(`handles exit zero with ${status} and ${id} for ${returnedVersion} on a ${installationkey ? 'keyed' : 'plain'} install`, async () => {
        const response = JSON.stringify({
          status: 0, result: { Id: id, Status: status, SubscriberPackageVersionKey: returnedVersion, Password: installationkey }, warnings: [],
        });
        writeFileSync(join(bin, 'response'), response);
        writeFileSync(join(bin, 'report'), JSON.stringify({
          status: 0, result: { Id: requestId, Status: 'SUCCESS', SubscriberPackageVersionKey: status === 'UNKNOWN' ? dependent : version },
        }));
        if (process.platform === 'win32') {
          writeFileSync(join(bin, 'sf.cmd'), `@echo off
if "%2"=="installed" (echo {"status":0,"result":[]} & exit /b 0)
echo %*>>"%~dp0calls"
if "%3"=="report" if exist "%~dp0flags" for /f "usebackq delims=" %%i in ("%~dp0flags") do if exist "%%i\\installation-key" exit /b 1
if "%3"=="report" (type "%~dp0report" & exit /b 0)
if "%4"=="${dependent}" (echo {"status":0,"result":{"Status":"SUCCESS"}} & exit /b 0)
:scan
if "%~1"=="" goto response
if "%~1"=="--flags-dir" echo %~2>"%~dp0flags"
shift
goto scan
:response
type "%~dp0response"
`);
        } else {
          writeFileSync(join(bin, 'sf'), `#!/bin/sh
if [ "$2" = installed ]; then echo '{"status":0,"result":[]}'; exit 0; fi
echo "$*" >> "$(dirname "$0")/calls"
flags="$(dirname "$0")/flags"
if [ "$3" = report ] && [ -f "$flags" ] && [ -f "$(cat "$flags")/installation-key" ]; then exit 1; fi
if [ "$3" = report ]; then cat "$(dirname "$0")/report"; exit 0; fi
if [ "$4" = "${dependent}" ]; then echo '{"status":0,"result":{"Status":"SUCCESS"}}'; exit 0; fi
while [ "$#" -gt 0 ]; do
  if [ "$1" = --flags-dir ]; then echo "$2" > "$flags"; fi
  shift
done
cat "$(dirname "$0")/response"
`, { mode: 0o700 });
        }
        const installed: string[] = [];
        const packages = [{ SubscriberPackageVersionId: version, installationkey }];
        if (status !== 'SUCCESS') packages.push({ SubscriberPackageVersionId: dependent, installationkey: '' });
        const error = await MetadataUtils.installPackagesOnOrg(packages, 'fixture-org', null, 'deploy', {
          failOnListError: true, onInstalled: id => installed.push(id),
        }).catch((err) => err);
        const calls = readFileSync(join(bin, 'calls'), 'utf8').trim().split(/\r?\n/);
        if (installationkey) {
          expect(calls.some(call => call.includes(installationkey))).to.equal(false);
          expect(calls[0]).to.include('--flags-dir ');
        }
        expect(calls[0]).to.include(`package install --package ${version} `).and.include('--wait 0 ').and.include('-u fixture-org');
        if (status !== 'SUCCESS' && id === requestId) {
          expect(calls[1]).to.equal(`package install report --request-id ${requestId} --target-org fixture-org --json`);
        }
        if (status === 'IN_PROGRESS' && id === requestId) {
          expect(error).to.equal(undefined);
          expect(calls).to.have.length(3);
          expect(calls[2]).to.include(`package install --package ${dependent} `);
          expect(installed).to.deep.equal([version, dependent]);
          return;
        }
        expect(calls).to.have.length(status === 'UNKNOWN' ? 2 : 1);
        if (status === 'SUCCESS' && returnedVersion === version) {
          expect(error).to.equal(undefined);
          expect(installed).to.deep.equal([version]);
        } else {
          expect(installed).to.deep.equal([]);
          expect(error.name).to.equal('PackageInstallStillRunning');
          if (id === requestId) {
            expect(error.data.requestId).to.equal(requestId);
            expect(error.message).to.include(`sf package install report --request-id ${requestId} --target-org fixture-org`);
          } else {
            expect(error.data.requestId).to.equal(undefined);
            expect(error.message).not.to.include('--request-id');
          }
          if (installationkey) expect(JSON.stringify(error) + error.message).not.to.include(installationkey);
        }
      });
    }
  }
});
