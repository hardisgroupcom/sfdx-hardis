import assert from 'node:assert/strict';
import { submitPackageInstall } from '../../../src/common/utils/asyncPackageInstall.js';
import { t } from '../../../src/common/utils/i18n.js';

describe('package receipt key contract', () => {
  it('accepts a native Id and preserves the exact request', async () => {
    const version = '04t000000000001AAA';
    const record = { Id: '0Hf000000000001AAA', SubscriberPackageVersionKey: version, Status: 'IN_PROGRESS' };
    let calls = 0;
    const run = async () => {
      calls++;
      return { status: 0, stdout: JSON.stringify({ status: 0, result: record }), stderr: '' };
    };
    const outcome = await submitPackageInstall('target', version, run).then(
      value => ({ accepted: true, value }),
      (error: unknown) => {
        if (!(error instanceof Error) || error.constructor !== Error || error.message !== t('asyncJobUnknown') ||
            !/\/src\/common\/utils\/asyncPackageInstall\.ts:29:71\)?$/.test(error.stack?.split('\n')[1] ?? '')) throw error;
        return { accepted: false };
      },
    );
    assert.equal(calls, 1);
    assert.deepStrictEqual(outcome, { accepted: true, value: record });
  });
});
