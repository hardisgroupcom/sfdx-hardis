import { expect } from 'chai';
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

  it('leaves the other values as they are, an emptied login included', () => {
    const values = { developmentBranch: 'integration', ticketTokenVariable: 'MY_TOKEN', scratchOrgPassword: null, scratchOrgSfdxAuthUrl: '', list: [1, true] };
    expect(stringifyWithoutCredentials(values)).to.equal(JSON.stringify(values, null, 2));
  });
});
