import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SfError } from '@salesforce/core';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { checkDeploymentOrgCoverage } from '../../../src/common/utils/deployUtils.js';

describe('deployment coverage gates', () => {
  for (const [minimum, message] of [
    ['invalid', /Invalid minimum coverage configuration/],
    ['74', /can't be less than 75%/],
    ['80', /76% should be greater than 80%/],
  ] as const) {
    it(`releases the reservation after rejecting coverage with minimum ${minimum}`, async () => {
      const root = mkdtempSync(join(tmpdir(), 'async-coverage-'));
      const previous = process.env.APEX_TESTS_MIN_COVERAGE_ORG_WIDE;
      const prData = globalThis.pullRequestData;
      try {
        process.env.APEX_TESTS_MIN_COVERAGE_ORG_WIDE = minimum;
        globalThis.pullRequestData = {};
        const job = new AsyncJob('org', 'validate', () => true, root);
        const start = () => job.start({}, async () => {}, async () => 'job');
        await start();
        await assert.rejects(job.resume('job', async id => ({ id, status: 'Succeeded', done: true, success: true }),
          async () => checkDeploymentOrgCoverage(76, { check: true })),
        (error: Error) => error instanceof SfError && message.test(error.message));
        await start();
      } finally {
        globalThis.pullRequestData = prData;
        if (previous === undefined) delete process.env.APEX_TESTS_MIN_COVERAGE_ORG_WIDE;
        else process.env.APEX_TESTS_MIN_COVERAGE_ORG_WIDE = previous;
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
