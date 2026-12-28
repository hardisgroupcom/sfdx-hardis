import { expect } from 'chai';
import { stringifyWithoutCredentials } from '../../../src/common/utils/secretMaskingUtils.js';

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

  it('leaves the other values as they are, an emptied login included', () => {
    const values = { developmentBranch: 'integration', ticketTokenVariable: 'MY_TOKEN', scratchOrgPassword: null, scratchOrgSfdxAuthUrl: '', list: [1, true] };
    expect(stringifyWithoutCredentials(values)).to.equal(JSON.stringify(values, null, 2));
  });
});
