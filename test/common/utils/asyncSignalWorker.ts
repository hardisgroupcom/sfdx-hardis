import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { SfCommand } from '@salesforce/sf-plugins-core';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';

const [root, name, mode] = process.argv.slice(2);
const Command = name === 'control' ? SfCommand : (await import('../../../src/commands/hardis/' + name + '.js')).default;
const record = (event: string) => appendFileSync(join(root, 'events'), event + '\n');
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
const before = () => record('before');
const after = () => record('after');
for (const signal of signals) process.on(signal, before);
const original = signals.map(signal => process.rawListeners(signal));

class Probe extends Command {
  public static requiresProject = false;

  public async run() {
    if (mode.startsWith('exit')) this.exit(Number(mode.slice(4)));
    const job = new AsyncJob('fixture', 'start', id => id === 'saved', root);
    await job.start({}, async () => {}, async () => {
      record('submit');
      return 'saved';
    });
    return job.resume('saved', async id => {
      process.on(mode as NodeJS.Signals, after);
      if (mode === 'SIGBREAK' || process.platform === 'win32') process.emit(mode as NodeJS.Signals, mode as NodeJS.Signals);
      else process.kill(process.pid, mode as NodeJS.Signals);
      await delay(20);
      record('late');
      return { id, status: 'Succeeded', success: true, done: true };
    }, async () => { record('complete'); });
  }

  protected async finally(error: Error | undefined) {
    await super.finally(error);
    await delay(80);
    record('finally');
  }
}

try {
  await Probe.run([], { root: process.cwd() });
  assert.fail('Expected an exit');
} catch (error: any) {
  if (name !== 'control') {
    for (const [index, signal] of signals.entries()) {
      process.off(signal, after);
      assert.deepEqual(process.rawListeners(signal), original[index]);
    }
  }
  record(error.constructor.name + ':' + error.message);
  process.exitCode = error.oclif.exit;
}
