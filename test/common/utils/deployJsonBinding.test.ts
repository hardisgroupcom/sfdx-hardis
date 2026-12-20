import assert from 'node:assert/strict';
import { runDeployJson } from '../../../src/common/utils/asyncDeploy.js';

// A successful child binds a submission only through its own native receipt. Output
// without a job ID may pass only when it is native JSON.
describe('successful deployment submission binding', () => {
  const id = '0Af000000000001AAA';
  const run = (command: string, stdout: string) =>
    runDeployJson([command, '--async'], [], async () => ({ status: 0, stderr: '', stdout }));

  for (const command of ['start', 'validate']) {
    it(command + ' rejects a job ID it cannot bind', async () => {
      await assert.rejects(run(command, JSON.stringify({ status: 0, result: { id: 'unexpected', status: 'Queued' } })));
    });

    it(command + ' rejects non-native output without a job ID', async () => {
      await assert.rejects(run(command, '{"status":0,"result":{},"result":{}}'));
      assert.deepEqual(await run(command, '{"status":0,"result":{}}'), {});
    });
  }

  it('report rejects only an empty result that carries a top-level ID', async () => {
    const result = { id, status: 'Succeeded' };
    assert.deepEqual(await run('report', JSON.stringify({ status: 0, id, result })), result);
    await assert.rejects(run('report', JSON.stringify({ status: 0, id, result: { status: 'Nothing to deploy' } })));
  });
});
