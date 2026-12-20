import { expect } from 'chai';
import { mock } from 'node:test';
import { MetadataUtils } from '../../../src/common/metadata-utils/index.js';
import { reinitI18n, SUPPORTED_LOCALES, t } from '../../../src/common/utils/i18n.js';

describe('package installation key format errors', () => {
  const originalLanguage = process.env.SFDX_HARDIS_LANG;

  afterEach(() => {
    mock.restoreAll();
    if (originalLanguage === undefined) delete process.env.SFDX_HARDIS_LANG;
    else process.env.SFDX_HARDIS_LANG = originalLanguage;
    reinitI18n();
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`reports the localised refusal without exposing the key in ${locale}`, async () => {
      process.env.SFDX_HARDIS_LANG = locale;
      reinitI18n();
      mock.method(MetadataUtils, 'listInstalledPackages', async () => []);
      const packages = [{ SubscriberPackageVersionId: '04t000000000001AAA', installationkey: 'fixture\nkey' }];
      const error = await MetadataUtils.installPackagesOnOrg(packages, 'fixture-org', null, 'deploy', {
        failOnListError: true,
      }).catch(err => err);
      expect(error).to.be.instanceOf(Error);
      expect(error.message.trim()).to.equal(t('asyncInitKey'));
      expect(error).to.include({ reason: 'failed', stdout: '', stderr: '' });
    });
  }
});
