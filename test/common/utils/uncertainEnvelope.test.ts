import assert from 'node:assert/strict';
import { UncertainReceipt } from '../../../src/common/utils/uncertainReceipt.js';

describe('uncertain submission envelopes', () => {
  const queued = { id: '0Af000000000001AAA', status: 'Queued' };
  const child = (envelope: object) => ({
    status: 1, stderr: '', stdout: JSON.stringify(envelope),
  });

  const exactReceipt = (error: unknown) => {
    if (!(error instanceof UncertainReceipt) || error.constructor !== UncertainReceipt) throw error;
    return true;
  };

  it('signals exactly UncertainReceipt for a failed child with a successful queued receipt', () => {
    assert.throws(() => UncertainReceipt.check(child({ status: 0, result: queued })),
      exactReceipt);
  });

  it('ignores a failed envelope even when the queued result is valid', () => {
    assert.doesNotThrow(() => UncertainReceipt.check(child({ status: 1, result: queued })), exactReceipt);
  });

  it('ignores a successful envelope with an unexpected top-level field', () => {
    assert.doesNotThrow(() => UncertainReceipt.check(child({ status: 0, result: queued, extra: true })), exactReceipt);
  });
});
