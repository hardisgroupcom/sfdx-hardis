import { expect } from 'chai';
import ScratchCreate from '../../../../src/commands/hardis/scratch/create.js';
import { t } from '../../../../src/common/utils/i18n.js';
import { isCI } from '../../../../src/common/utils/envUtils.js';

// The command adds a CI- prefix when CI is set. isCI is read once at import, so expect the prefix this run reads.
const ciPrefix = isCI ? 'CI-' : '';

// Normal creation honours --alias: it takes precedence over SCRATCH_ORG_ALIAS and the saved alias.
function normalProbe(requestedAlias: string | undefined) {
  return Object.assign(Object.create(ScratchCreate.prototype), {
    argv: [],
    requestedAlias,
    pool: false,
    forceNew: false,
    agentMode: true,
  });
}

async function withEnvAlias(value: string | undefined, run: () => Promise<void>) {
  const previous = { alias: process.env.SCRATCH_ORG_ALIAS, email: process.env.USER_EMAIL };
  if (value === undefined) delete process.env.SCRATCH_ORG_ALIAS;
  else process.env.SCRATCH_ORG_ALIAS = value;
  // initConfig needs a user email; the value is only read, never written
  process.env.USER_EMAIL = "tester@example.invalid";
  try {
    await run();
  } finally {
    if (previous.alias === undefined) delete process.env.SCRATCH_ORG_ALIAS;
    else process.env.SCRATCH_ORG_ALIAS = previous.alias;
    if (previous.email === undefined) delete process.env.USER_EMAIL;
    else process.env.USER_EMAIL = previous.email;
  }
}

async function failure(command: any) {
  try {
    await command.run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Expected failure');
}

describe('hardis:scratch:create --alias in normal creation', () => {
  it('uses --alias over SCRATCH_ORG_ALIAS', async () => {
    await withEnvAlias('env-alias', async () => {
      const command = normalProbe('my-feature');
      await command.initConfig();
      expect(command.scratchOrgAlias).to.equal(`${ciPrefix}my-feature`);
    });
  });

  it('uses --alias over the saved alias of the user config', async () => {
    await withEnvAlias(undefined, async () => {
      const command = normalProbe('my-feature');
      await command.initConfig();
      expect(command.scratchOrgAlias).to.equal(`${ciPrefix}my-feature`);
    });
  });

  it('keeps SCRATCH_ORG_ALIAS when --alias is not given', async () => {
    await withEnvAlias('env-alias', async () => {
      const command = normalProbe(undefined);
      await command.initConfig();
      expect(command.scratchOrgAlias).to.equal(`${ciPrefix}env-alias`);
    });
  });

  it('does not ask to reuse an org when the alias comes from --alias', async () => {
    await withEnvAlias(undefined, async () => {
      // Interactive run: a reuse prompt would answer No and exit, so reaching the end means no prompt
      const command = normalProbe('brand-new-alias');
      command.agentMode = false;
      const originalExit = process.exit;
      process.exit = ((code?: number) => {
        throw new Error('process.exit(' + code + ')');
      }) as never;
      try {
        await command.initConfig();
      } finally {
        process.exit = originalExit;
      }
      expect(command.scratchOrgAlias).to.equal(`${ciPrefix}brand-new-alias`);
    });
  });

  it('refuses --alias with --pool before any signup', async () => {
    const command = Object.assign(Object.create(ScratchCreate.prototype), {
      argv: ['--alias', 'my-feature', '--pool'],
      parse: async () => ({ flags: { alias: 'my-feature', pool: true } }),
    });
    expect(await failure(command)).to.equal(t('scratchAliasWithPool'));
  });

  it('refuses an invalid --alias before any signup', async () => {
    const command = Object.assign(Object.create(ScratchCreate.prototype), {
      argv: ['--alias', 'bad name'],
      parse: async () => ({ flags: { alias: 'bad name' } }),
    });
    expect(await failure(command)).to.equal(t('scratchAliasInvalid'));
  });
});
