import assert from 'node:assert/strict';
import { Parser } from '@oclif/core';
import Start from '../../../src/commands/hardis/project/deploy/start.js';
import Validate from '../../../src/commands/hardis/project/deploy/validate.js';
import { runAsyncDeploy, submissionArgs } from '../../../src/common/utils/asyncDeploy.js';
import { reinitI18n, SUPPORTED_LOCALES, t, tEn } from '../../../src/common/utils/i18n.js';

describe('deploy wrapper arguments', () => {
  it('localizes test selection errors and keeps JSON errors in English before submission', async () => {
    const saved = process.env.SFDX_HARDIS_LANG;
    const job = { start: () => assert.fail('unexpected job') } as any;
    try {
      for (const locale of SUPPORTED_LOCALES) {
        process.env.SFDX_HARDIS_LANG = locale;
        reinitI18n();
        for (const [key, flags] of [
          ['asyncDeployTestsRequireLevel', { tests: ['One'], 'test-level': 'RunLocalTests' }],
          ['asyncDeploySpecifiedRequiresTests', { tests: [], 'test-level': 'RunSpecifiedTests' }],
          ['asyncDeployValidateNoTestRun', { 'test-level': 'NoTestRun' }],
        ] as const) {
          if (locale !== 'en') assert.notEqual(t(key), tEn(key));
          for (const json of [false, true]) {
            await assert.rejects(runAsyncDeploy({ argv: json ? ['--json'] : [] } as any, 'validate',
              { ...flags, 'target-org': { getUsername: () => 'fixture' } }, job), { message: json ? tEn(key) : t(key) });
          }
        }
      }
    } finally {
      if (saved === undefined) delete process.env.SFDX_HARDIS_LANG;
      else process.env.SFDX_HARDIS_LANG = saved;
      reinitI18n();
    }
  });

  for (const Command of [Start, Validate]) {
    const command = Command === Start ? 'start' : 'validate';
    const target = { 'target-org': { getUsername: () => 'fixture@example.invalid' } };
    it(Command.name + ' retains multiple tests and report formatters', async () => {
      const flags = { ...Command.flags };
      delete flags['target-org'];
      const parsed = await Parser.parse(['--tests', 'One', '--tests', 'Two',
        '--coverage-formatters', 'json', '--coverage-formatters', 'html'], { flags });
      assert.deepEqual(parsed.flags['coverage-formatters'], ['json', 'html']);
      const args = submissionArgs(command, { ...parsed.flags, ...target });
      assert.deepEqual(args.slice(4), ['--test-level', 'RunSpecifiedTests', '--tests', 'One', '--tests', 'Two']);
    });

    it(command + ' preserves native defaults and explicit test levels', () => {
      assert.deepEqual(submissionArgs(command, target).slice(4), []);
      assert.deepEqual(submissionArgs(command, { ...target, tests: ['One'], 'test-level': 'RunSpecifiedTests' }).slice(4),
        ['--tests', 'One', '--test-level', 'RunSpecifiedTests']);
      for (const level of ['RunRelevantTests', 'RunLocalTests', 'RunAllTestsInOrg', ...(command === 'start' ? ['NoTestRun'] : [])]) {
        assert.deepEqual(submissionArgs(command, { ...target, 'test-level': level }).slice(4), ['--test-level', level]);
      }
    });

    it(command + ' rejects conflicting test flags before starting a job or running hooks', async () => {
      const job = { start: () => assert.fail('unexpected job') } as any;
      for (const level of ['RunRelevantTests', 'RunLocalTests', 'RunAllTestsInOrg', 'NoTestRun']) {
        await assert.rejects(runAsyncDeploy({ argv: [] } as any, command,
          { ...target, async: true, tests: ['One'], 'test-level': level }, job), /--tests.*RunSpecifiedTests/);
      }
      assert.throws(() => submissionArgs(command, { ...target, 'test-level': 'RunSpecifiedTests' }), /--tests/);
      if (command === 'validate') assert.throws(() => submissionArgs(command, { ...target, 'test-level': 'NoTestRun' }), /NoTestRun/);
    });
  }
});
