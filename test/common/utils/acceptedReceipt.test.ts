import assert from 'node:assert/strict';
import { acceptedReceipt } from '../../../src/common/utils/uncertainReceipt.js';

describe('accepted submission receipts', () => {
  const queued = { id: '0Af000000000001AAA', status: 'Queued' };
  const child = (result: unknown, status = 0) => ({
    status: 0, stderr: '', stdout: JSON.stringify({ status, result }),
  });

  it('binds a complete successful submission', () => {
    assert.equal(acceptedReceipt(child(queued)), queued.id);
  });

  it('rejects a successful receipt from an unsuccessful child', () => {
    assert.equal(acceptedReceipt({ ...child(queued), status: 1 }), undefined);
  });

  it('rejects incomplete output even with a zero exit code', () => {
    assert.equal(acceptedReceipt({ ...child(queued), incomplete: true }), undefined);
  });

  it('rejects a failed JSON envelope even with a valid queued ID', () => {
    assert.equal(acceptedReceipt(child(queued, 1)), undefined);
  });

  it('ignores falsey results without throwing', () => {
    for (const result of [false, 0, '', null]) {
      assert.doesNotThrow(() => assert.equal(acceptedReceipt(child(result)), undefined));
    }
  });

  it('rejects a package request ID in a deployment receipt', () => {
    assert.equal(acceptedReceipt(child({ ...queued, id: '0Hf000000000001AAA' })), undefined);
  });

  it('rejects a valid deployment ID paired with nothing to deploy', () => {
    assert.equal(acceptedReceipt(child({ ...queued, status: 'Nothing to deploy' })), undefined);
  });
});
