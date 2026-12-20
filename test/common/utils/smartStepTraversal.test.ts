import assert from 'node:assert/strict';
import fs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentSmartStep, smartSteps } from '../../../src/common/utils/asyncSmartSteps.js';

describe('Smart step traversal', () => {
  const [first, second, third] = ['1', '2', '3'].map((n) => '0Af' + n.repeat(12));
  let root: string;
  let receipt: string;
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(receipt, { recursive: true, force: true });
  });

  async function readsDuringRecovery(stepsDone: number) {
    root = mkdtempSync(join(tmpdir(), 'smart-traversal-'));
    const files = ['a.xml', 'b.xml', 'c.xml'].map((name) => {
      writeFileSync(join(root, name), name);
      return join(root, name);
    });
    const steps = smartSteps(files);
    receipt = join(tmpdir(), 'hardis-smart-plan-' + steps.token);
    const noop = async () => () => {};
    const ids = [second, third];
    for (let i = 0; i < stepsDone; i++)
      await currentSmartStep(steps, first).advance({ numberComponentsDeployed: i + 1 }, noop, async () => ids[i]);
    const read = fs.readFileSync;
    const reads: string[] = [];
    let outcome: any;
    try {
      fs.readFileSync = new Proxy(read, {
        apply(target, receiver, args) {
          const path = String(args[0]);
          if (path.startsWith(receipt) && /\/\d+$/.test(path)) {
            reads.push(path.slice(receipt.length + 1));
            if (reads.length > 10) throw new Error('traversal sentinel');
          }
          return Reflect.apply(target, receiver, args);
        },
      });
      syncBuiltinESMExports();
      outcome = currentSmartStep(steps, first);
    } catch (error) {
      outcome = error;
    } finally {
      fs.readFileSync = read;
      syncBuiltinESMExports();
    }
    return { reads, outcome };
  }

  it('reads one saved receipt once and resumes at step 2', async () => {
    const { reads, outcome } = await readsDuringRecovery(1);
    assert.deepEqual(reads, ['1']);
    assert.deepEqual([outcome.id, outcome.previous.map((x: any) => x.componentsDeployed)], [second, [1]]);
  });

  it('reads two saved receipts once each in order and resumes at step 3', async () => {
    const { reads, outcome } = await readsDuringRecovery(2);
    assert.deepEqual(reads, ['1', '2']);
    assert.deepEqual([outcome.id, outcome.previous.map((x: any) => x.componentsDeployed)], [third, [1, 2]]);
  });
});
