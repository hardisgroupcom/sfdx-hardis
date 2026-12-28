import { expect } from 'chai';
import { maskSecretArgs } from '../../../src/hooks/init/log.js';
import { maskCredentialsInText, stringifyWithoutCredentials } from '../../../src/common/utils/secretMaskingUtils.js';

// setConfig logs the values it saves, and the user config holds the login of the scratch org
describe('stringifyWithoutCredentials', () => {
  it('hides the logins of a scratch org, at any depth', () => {
    const text = stringifyWithoutCredentials({
      scratchOrgUsername: 'user@example.com',
      scratchOrgPassword: 'pa55',
      scratchOrgSfdxAuthUrl: 'force://PlatformCLI::secret@example.my.salesforce.com',
      authFileJson: { result: { alias: 'dev', accessToken: 'session', sfdxAuthUrl: 'force://PlatformCLI::secret@example.my.salesforce.com' } },
    });
    expect(text).to.not.match(/pa55|force:|session/);
    expect(JSON.parse(text)).to.deep.equal({
      scratchOrgUsername: 'user@example.com',
      scratchOrgPassword: '***',
      scratchOrgSfdxAuthUrl: '***',
      authFileJson: { result: { alias: 'dev', accessToken: '***', sfdxAuthUrl: '***' } },
    });
  });

  it('hides the installation keys of packages', () => {
    const values = { defaultPackageInstallationKey: 'k1', installedPackages: [{ SubscriberPackageName: 'Pkg', installationkey: 'k2' }] };
    expect(stringifyWithoutCredentials(values, 0)).to.equal(
      '{"defaultPackageInstallationKey":"***","installedPackages":[{"SubscriberPackageName":"Pkg","installationkey":"***"}]}'
    );
  });

  it('hides the logins in an output that is not only JSON', () => {
    const text = 'Warning: update available\n{"scratchOrgPassword": "a\\"b", "scratchOrgAlias": "dev"}\nforce://PlatformCLI::x@y.my.salesforce.com end';
    expect(maskCredentialsInText(text)).to.equal('Warning: update available\n{"scratchOrgPassword": "***", "scratchOrgAlias": "dev"}\n*** end');
  });

  it('hides a key made of digits, colored values, and an output kept as text', () => {
    expect(stringifyWithoutCredentials({ defaultPackageInstallationKey: 12345678, maxScratchOrgsNumber: 5 }, 0)).to.equal('{"defaultPackageInstallationKey":"***","maxScratchOrgsNumber":5}');
    expect(maskCredentialsInText('\u001b[94m"password"\u001b[39m\u001b[37m:\u001b[39m \u001b[92m"pa55"\u001b[39m')).to.equal('"password": "***"');
    const nested = maskCredentialsInText('{"message": "{\\"accessToken\\":\\"00Dsecret\\",\\"id\\":\\"1\\"}"}');
    expect(nested).to.not.contain('00Dsecret');
    expect(nested).to.contain('id');
    expect(stringifyWithoutCredentials({ msTeamsWebhookUrl: 'https://example.com/hook' }, 0)).to.equal('{"msTeamsWebhookUrl":"***"}');
    const text = stringifyWithoutCredentials({ status: 1, rawLog: 'Warning\n{"scratchOrgPassword": "pa55", "accessToken": "00Dsession"}' });
    expect(text).to.not.match(/pa55|00Dsession/);
  });

  it('hides the installation key given in a command line', () => {
    expect(maskSecretArgs(['--package', '04t', '--installationkey', 'k1', '--installation-key=k2', '--installkey', 'k3', '--agent'])).to.deep.equal([
      '--package', '04t', '--installationkey', '***', '--installation-key=***', '--installkey', '***', '--agent',
    ]);
  });

  it('leaves the other values as they are, an emptied login included', () => {
    const values = { developmentBranch: 'integration', ticketTokenVariable: 'MY_TOKEN', scratchOrgPassword: null, scratchOrgSfdxAuthUrl: '', list: [1, true] };
    expect(stringifyWithoutCredentials(values)).to.equal(JSON.stringify(values, null, 2));
  });
});
