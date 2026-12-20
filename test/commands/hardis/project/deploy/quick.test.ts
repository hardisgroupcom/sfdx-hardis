import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Parser } from '@oclif/core';
import { Global } from '@salesforce/core';
import Quick from '../../../../../src/commands/hardis/project/deploy/quick.js';
import { reserveOrg } from '../../../../../src/common/utils/deployJob.js';
import { wrapSfdxCoreCommand } from '../../../../../src/common/utils/wrapUtils.js';

const requested = '0Af000000000001AAA';
const cached = '0Af000000000002AAA';
const username = 'user@example.invalid';
const flags = { 'job-id': Quick.flags['job-id'], 'use-most-recent': Quick.flags['use-most-recent'], 'api-version': Quick.flags['api-version'] };

describe('hardis:project:deploy:quick validation selection', () => {
  const cwd = process.cwd();
  const sfDir = Object.getOwnPropertyDescriptor(Global, 'SF_DIR')!;
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'deploy-quick-'));
    process.chdir(root);
    Object.defineProperty(Global, 'SF_DIR', { get: () => root, configurable: true });
    writeFileSync('deploy-cache.json', JSON.stringify({ [cached]: { 'target-org': username, 'dry-run': true, timestamp: '1' } }));
  });
  afterEach(() => {
    Object.defineProperty(Global, 'SF_DIR', sfDir);
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  });

  it('requires exactly one selector while parsing, before any action', async () => {
    await assert.rejects(Parser.parse([], { flags }), /exactly one/i);
    await assert.rejects(Parser.parse(['-i', requested, '-r'], { flags }), /cannot also be provided/);
  });

  it('submits each selected validation through the requested API version', async () => {
    for (const [argv, validation, version] of [[['-i', requested, '-a', '61'], requested, '61.0'], [['-r'], cached, undefined]] as const) {
      const parsed = await Parser.parse([...argv], { flags });
      const calls: unknown[] = [];
      const org = {
        getOrgId: () => validation, getUsername: () => username,
        getConnection: (apiVersion?: string) => ({ metadata: { deployRecentValidation: async ({ id }) => {
          calls.push([id, apiVersion]);
          return '0Af000000000003AAA';
        } } }),
      };
      const reservation = await reserveOrg(org as any, 'owners');
      await wrapSfdxCoreCommand('sf project deploy quick', [], null as any, false, { flags: { ...parsed.flags, async: true, 'target-org': org }, reservation });
      assert.deepEqual(calls, [[validation, version]]);
    }
  });
});
