import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Parser } from '@oclif/core';
import { deployApiVersionFlag } from '../../../src/common/utils/asyncDeploy.js';
import { reinitI18n, SUPPORTED_LOCALES, t } from '../../../src/common/utils/i18n.js';

function messages(locale: string): Record<string, string> {
  return JSON.parse(readFileSync(new URL('../../../src/i18n/' + locale + '.json', import.meta.url), 'utf8'));
}

function literals(value: string) {
  return (value.match(/{{\w+}}|--[a-z-]+|<04t\.\.\.>|0Hf\.\.\.|RunSpecifiedTests|NoTestRun|SFDX_HARDIS_QUICK_DEPLOY=false|state\.json|installedPackages|commandsPostDeploy|waitFor|AdminsOnly|AllUsers|Dev Hub|Smart|Quick Deploy/g) ?? []).sort();
}

describe('async command translations', () => {
  const english = messages('en');
  const keys = Object.keys(english).filter(key => key.startsWith('async') ||
    key === 'packageInstallPendingCheckOrg' || key === 'packageInstallStillRunningAfterWait');

  for (const locale of SUPPORTED_LOCALES) {
    it('preserves command examples, placeholders and API version parsing in ' + locale, async () => {
      const original = process.env.SFDX_HARDIS_LANG;
      try {
        process.env.SFDX_HARDIS_LANG = locale;
        reinitI18n();
        const local = messages(locale);
        for (const key of keys) {
          assert.ok(local[key]?.trim(), key);
          assert.deepEqual(literals(local[key]), literals(english[key]), key);
        }
        const flag = deployApiVersionFlag();
        assert.equal(flag.description, local.asyncDeployApiVersion);
        assert.match(flag.description, /API/);
        const result = await Parser.parse(['--api-version', '62'], { flags: { 'api-version': flag } });
        assert.equal(result.flags['api-version'], '62.0');
        const report = 'sf project deploy report --job-id example';
        assert.ok(t('asyncQuickPollUnknown', { report }).includes(report));
        assert.ok(t('asyncPackageUsage').includes('--package <04t...>'));
      } finally {
        if (original === undefined) delete process.env.SFDX_HARDIS_LANG;
        else process.env.SFDX_HARDIS_LANG = original;
        reinitI18n();
      }
    });
  }
});
