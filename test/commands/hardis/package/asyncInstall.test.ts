import assert from 'node:assert/strict';
import { Parser } from '@oclif/core';
import PackageVersionInstall from '../../../../src/commands/hardis/package/install.js';

describe('hardis:package:install async flags', () => {
  it('separates approved single-version submission from request recovery', async () => {
    const flags = { ...PackageVersionInstall.flags };
    delete flags['target-org'];
    const parse = (args: string[]) => Parser.parse(args, { flags, strict: true });
    const version = ['--package', '04t000000000001AAA'];
    const request = ['--job-id', '0Hf000000000001AAA'];
    assert.equal((await parse(['--async', '--approve', ...version])).flags.async, true);
    assert.equal((await parse(['--agent', '--resume', ...request])).flags.resume, true);
    assert.equal((await parse(['--resume'])).flags.resume, true);
    await assert.rejects(parse(['--async', ...version]));
    await assert.rejects(parse(['--async', '--approve']));
    await assert.rejects(parse(['--resume', ...version]));
    await assert.rejects(parse(['--resume', '--installationkey', 'fixture']), (error: Error) =>
      error.message.includes('--resume') && !error.message.includes('fixture'));
    await assert.rejects(parse(['--resume', '--async', '--approve', ...version]));
    await assert.rejects(parse(request));
  });
});
