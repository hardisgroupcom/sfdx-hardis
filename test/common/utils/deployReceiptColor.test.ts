import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { SfCommand } from '@salesforce/sf-plugins-core';
import { runSilentCommand } from '../../../src/common/utils/silentCommandUtils.js';

const worker = fileURLToPath(import.meta.url);
const receipt = { id: '0Af000000000001AAA', done: false, status: 'Queued', files: [] };
if (process.argv[1] === worker) {
  // Use the native Salesforce JSON renderer in a fresh process, without an org.
  class Probe extends SfCommand<typeof receipt> {
    public async run() {
      return receipt;
    }
  }
  await Probe.run(['--json'], { root: process.cwd() });
} else {
  const { runDeployJson } = await import('../../../src/common/utils/asyncDeploy.js');
  describe('native deployment receipts under forced colour', () => {
    for (const command of ['start', 'validate']) {
      it(command + ' reads the ID once and preserves the parent environment', async () => {
        const original = process.env.FORCE_COLOR;
        process.env.FORCE_COLOR = '2';
        try {
          let calls = 0;
          const result = await runDeployJson([command, '--async'], [], async (_, args, options) => {
            calls++;
            assert.ok(args.includes('--json'));
            assert.equal((options?.env ?? process.env).PATH, process.env.PATH);
            return runSilentCommand(process.execPath, ['--import', 'tsx/esm', worker], options);
          });
          assert.deepEqual(result, receipt);
          assert.equal(calls, 1);
          assert.equal(process.env.FORCE_COLOR, '2');
        } finally {
          if (original === undefined) delete process.env.FORCE_COLOR;
          else process.env.FORCE_COLOR = original;
        }
      });
    }

    it('does not salvage or replay a contaminated receipt', async () => {
      let calls = 0;
      await assert.rejects(runDeployJson(['start', '--async'], [], async () => {
        calls++;
        return { status: 0, stdout: '\u001b[32m' + JSON.stringify({ status: 0, result: receipt }), stderr: '' };
      }), /job ID is uncertain/);
      assert.equal(calls, 1);
    });
  });
}
