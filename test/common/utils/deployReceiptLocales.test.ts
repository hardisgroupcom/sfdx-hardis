import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import { trackSimulation } from '../../../src/common/utils/deployCancelUtils.js';
import { reinitI18n, SUPPORTED_LOCALES, t, tEn } from '../../../src/common/utils/i18n.js';

describe('GitLab simulation receipt warnings', () => {
  const env = process.env;
  const log = console.log;
  afterEach(() => {
    console.log = log;
    process.env = env;
    reinitI18n();
  });

  for (const locale of SUPPORTED_LOCALES) {
    it('renders all receipt reasons and preserves placeholders in ' + locale, async () => {
      process.env = { ...env, SFDX_HARDIS_LANG: locale, HARDIS_GITLAB_SIMULATION_DIR: 'private-path' };
      reinitI18n();
      const bundle = JSON.parse(readFileSync(new URL('../../../src/i18n/' + locale + '.json', import.meta.url), 'utf8'));
      const wrapper = 'gitlabReceiptUnavailable';
      assert.deepEqual(bundle[wrapper]?.match(/{{.*?}}/g), ['{{reason}}']);
      if (locale !== 'en') assert.notEqual(bundle[wrapper], tEn(wrapper));
      assert.ok(bundle.gitlabReceiptConfiguration.includes('HARDIS_GITLAB_SIMULATION_DIR'));
      assert.ok(bundle.gitlabReceiptDirectory.includes('0700'));
      const reasons = Object.keys(bundle).filter(key => key.startsWith('gitlabReceipt') && key !== wrapper);
      assert.equal(reasons.length, 15);
      for (const key of reasons) {
        assert.ok(bundle[key].trim());
        assert.doesNotMatch(bundle[key], /{{|}}/);
        assert.notEqual(tEn(key), key);
        if (locale !== 'en') assert.notEqual(bundle[key], tEn(key));
        assert.equal(t(wrapper, { reason: t(key) }), bundle[wrapper].replace('{{reason}}', bundle[key]));
      }

      const lines: string[] = [];
      console.log = line => lines.push(stripVTControlCharacters(line));
      await trackSimulation({ file: 'unused', readCache: () => ({}) }, '0Af000000000001AAA', 'fixture', false, '00D000000000001');
      const expected = bundle[wrapper].replace('{{reason}}', bundle.gitlabReceiptCacheMiss);
      assert.deepEqual(lines, ['[sfdx-hardis] ' + expected]);
      if (locale === 'en') assert.equal(expected, 'GitLab simulation receipt unavailable. No matching simulation in the submission cache.');
    });
  }
});
