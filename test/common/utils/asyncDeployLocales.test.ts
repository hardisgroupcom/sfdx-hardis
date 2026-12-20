import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { reinitI18n, SUPPORTED_LOCALES, t, tEn } from '../../../src/common/utils/i18n.js';

describe('deployment status across locales', () => {
  for (const command of ['start', 'validate'] as const) {
    it('keeps ' + command + ' status raw and localizes recovery after checkout drift', async () => {
      const cwd = process.cwd();
      const language = process.env.SFDX_HARDIS_LANG;
      const root = mkdtempSync(join(tmpdir(), 'deploy-locales-'));
      const id = '0Af000000000001AAA';
      const checkOnly = command === 'validate';
      const status = checkOnly ? 'Failed' : 'Succeeded';
      const job = new AsyncJob<{ checkOnly: boolean }>('fixture', JSON.stringify(['deploy', command, 'fixture']), value => value === id, root);
      const logs: string[] = [];
      const cli = { ux: { log: (line: string) => logs.push(line) } };
      let report = { id, checkOnly, status: 'InProgress', done: false, success: false };
      const org = {
        getUsername: () => 'fixture',
        getConnection: () => ({ metadata: { checkDeployStatus: async () => report } }),
      };
      const unexpected = async () => assert.fail('unexpected submission or completion');
      const resume = () => runAsyncDeploy(cli as any, command, { 'target-org': org, resume: true, json: true }, job, unexpected, {
        setPullRequestData: unexpected, comment: unexpected,
      } as any);
      try {
        await job.start({ checkOnly }, async () => {}, async () => id);
        process.chdir(root);
        assert.deepEqual(await resume(), { deployId: id, deployStatus: 'InProgress', done: false, success: null });
        assert.ok(logs.some(line => line.endsWith(id + ' InProgress')));
        report = { id, checkOnly, status, done: true, success: !checkOnly };
        for (const locale of SUPPORTED_LOCALES) {
          process.env.SFDX_HARDIS_LANG = locale;
          reinitI18n();
          logs.length = 0;
          const result = await resume();
          assert.deepEqual(result, { deployId: id, deployStatus: status, done: false, success: null });
          const hint = t('asyncJobPending');
          if (locale !== 'en') assert.notEqual(hint, tEn('asyncJobPending'));
          assert.ok(logs.some(line => line.includes(id + ' ' + status + ' - ' + hint + ' sf hardis:project:deploy:' + command + ' --resume --job-id ' + id)));
        }
        await assert.rejects(job.start({ checkOnly }, unexpected, unexpected), /--resume --job-id/);
      } finally {
        process.chdir(cwd);
        if (language === undefined) delete process.env.SFDX_HARDIS_LANG;
        else process.env.SFDX_HARDIS_LANG = language;
        reinitI18n();
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
