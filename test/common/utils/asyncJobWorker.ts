import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { t } from '../../../src/common/utils/i18n.js';

const [root, resource, mode, directory] = process.argv.slice(2);
if (directory) process.chdir(directory);
const job = new AsyncJob(resource, 'test', (id) => id === 'job', root);
function evidence(outcome: 'submitted' | 'reserved') {
  if (mode !== 'contend') return;
  const implementation = createHash('sha256').update(AsyncJob.toString()).digest('hex');
  process.stdout.write(`reservation:${resource}:${implementation}:${outcome}\n`);
}
function record(action: string) {
  appendFileSync(join(root, 'events'), resource + ' ' + action + '\n');
}

try {
  if (mode === 'resume' || mode === 'exit-complete') {
    await job.resume('job', async (id) => ({ id, status: 'Succeeded', done: true, success: true }), async () => {
      record('complete');
      if (mode === 'exit-complete') process.exit(3);
    });
  } else {
    await job.start({}, async claimActions => {
      record('prepare');
      if (mode === 'exit-prepare') process.exit(4);
      if (mode === 'exit-pre' || mode === 'exit-empty') {
        claimActions!();
        record('pre');
        if (mode === 'exit-empty') record('post');
        process.exit(5);
      }
    }, async () => {
      record('submit');
      if (mode === 'interrupt') process.exit(2);
      return 'job';
    });
    evidence('submitted');
  }
} catch (error) {
  if (mode === 'contend') {
    const pending = t('asyncJobPending');
    if (!(error instanceof Error) || (error.message !== pending && error.message !== pending + '  job')) throw error;
    evidence('reserved');
  }
  if (error instanceof Error && error.message.includes('reconcile')) record('reconcile');
  process.exitCode = 1;
}
