import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SUPPORTED_LOCALES } from '../../../src/common/utils/i18n.js';

describe('async receipt recovery guidance', () => {
  const saved: Record<string, RegExp> = {
    de: /gespeichert/i, en: /saved/i, es: /guardad/i, fr: /enregistré/i, it: /salvat/i,
    ja: /保存/, nl: /opgeslagen/i, pl: /zapisan/i, 'pt-BR': /salv[oa]/i,
  };

  const lock: Record<string, RegExp> = {
    de: /Sperre/, en: /lock/, es: /bloqueo/, fr: /verrou/, it: /blocco/,
    ja: /ロック/, nl: /vergrendeling/, pl: /blokady/, 'pt-BR': /bloqueio/,
  };

  for (const locale of SUPPORTED_LOCALES) {
    it('reserves resume for saved IDs in ' + locale, () => {
      const file = new URL('../../../src/i18n/' + locale + '.json', import.meta.url);
      const messages = JSON.parse(readFileSync(file, 'utf8'));
      assert.match(messages.asyncSmartStepReleased, /commandsPostDeploy/);
      assert.match(messages.asyncSmartStepReleased, /Salesforce/);
      if (locale === 'en') {
        assert.match(messages.asyncSmartStepReleased, /only the saved step.*remaining steps.*coverage checks.*post-deployment actions.*notifications.*manually/);
      }
      assert.deepEqual(messages.asyncSmartPlanMissing.match(/{{[^}]+}}/g), ['{{token}}']);
      assert.match(messages.asyncSmartPlanMissing, /Salesforce/);
      assert.doesNotMatch(messages.asyncSmartPlanMissing, /--resume|--job-id|hardis-smart-plan-/);
      const guidance = messages.asyncSmartStepUnknown;
      assert.deepEqual(guidance.match(/{{[^}]+}}/g), ['{{step}}', '{{candidate}}']);
      assert.match(guidance, /Salesforce/);
      assert.doesNotMatch(guidance, /--resume|--job-id/);
      const unknown = messages.asyncJobUnknown;
      assert.doesNotMatch(unknown, /--resume|--job-id/);
      assert.match(unknown, /Salesforce/);
      assert.match(unknown, /manual|manuell|手動|handmatig|ręcznie/i);
      assert.match(unknown, lock[locale]);
      assert.match(unknown, /ID/);
      assert.match(messages.asyncJobPending, /--resume/);
      for (const key of ['asyncJobPending', 'asyncDeployJobId', 'asyncPackageJobId', 'asyncScratchJobId', 'asyncSmartJobId']) {
        assert.match(messages[key], saved[locale], key);
      }
    });
  }
});
