import { expect } from 'chai';
import NewTask from '../../../../src/commands/hardis/work/new.js';

/**
 * newTaskNameRegex is checked against the User Story name as the user typed it.
 * The normalization into a git-compatible branch name, where every space becomes
 * "-", happens only once the name is valid. Doing it the other way round made
 * every documented example unusable: "^MYPROJECT-[0-9]+ .*" can never match a
 * value whose spaces have already been replaced (issue #2223).
 *
 * The methods below are plain string work and read nothing from the command
 * instance, so the prototype is enough: building an SfCommand would need an
 * oclif Config, a git repository and an org.
 *
 * The third path, promptTaskName, is not covered here: it goes through prompts(),
 * which refuses to ask anything when CI is set, and these tests only run in CI.
 * What it does once the answer is in hand is validateAndNormalizeTaskName below.
 */
const command = Object.create(NewTask.prototype) as any;

const normalize = (taskName: string): string => command.normalizeTaskName(taskName);
const validate = (taskName: string, regex: string | null, example: string | null = null): void =>
  command.validateTaskNameOrThrow(taskName, regex, example);

// The example shipped in config/sfdx-hardis.jsonschema.json
const DOCUMENTED_REGEX = '^MYPROJECT-[0-9]+ .*';
// A project that writes its regex against the branch name shape instead
const HYPHEN_REGEX = '^US-\\d{3}-[a-z0-9-]+$';

describe('hardis:work:new User Story name', () => {
  describe('validation against newTaskNameRegex', () => {
    it('accepts the name of the issue, spaces and all', () => {
      expect(() => validate('MYPROJECT-123 test regex', DOCUMENTED_REGEX)).to.not.throw();
    });

    it('rejects a name the pattern does not describe', () => {
      // "^MYPROJECT-[0-9]+ .*" asks for a space and something after it
      expect(() => validate('MYPROJECT-123', DOCUMENTED_REGEX)).to.throw(/does not match required pattern/);
    });

    it('names the value as typed in the error, not a normalized one', () => {
      expect(() => validate('WRONG-123 my user story', DOCUMENTED_REGEX)).to.throw(
        'task-name "WRONG-123 my user story" does not match required pattern (^MYPROJECT-[0-9]+ .*). ' +
        'Example: MYPROJECT-123 Update account status validation rule'
      );
    });

    it('uses newTaskNameRegexExample in the error when the project sets one', () => {
      expect(() => validate('nope', DOCUMENTED_REGEX, 'MYPROJECT-456 Add a field')).to.throw(
        /Example: MYPROJECT-456 Add a field$/
      );
    });

    it('still accepts a regex written for the branch name shape', () => {
      expect(() => validate('US-014-panels-required', HYPHEN_REGEX)).to.not.throw();
      expect(() => validate('US-14-panels', HYPHEN_REGEX)).to.throw(/does not match required pattern/);
    });

    it('accepts anything when the project configures no regex', () => {
      expect(() => validate('whatever the user types', null)).to.not.throw();
    });
  });

  describe('normalization into a branch name', () => {
    it('turns the validated name into the branch name of the issue', () => {
      expect(normalize('MYPROJECT-123 test regex')).to.equal('MYPROJECT-123-test-regex');
    });

    it('replaces what git should not carry, and collapses the result', () => {
      expect(normalize('US-014: panels (required!)')).to.equal('US-014-panels-required');
    });

    it('leaves no dash at either end', () => {
      expect(normalize('  spaced out  ')).to.equal('spaced-out');
    });

    it('leaves a name that is already branch shaped alone', () => {
      expect(normalize('US-014-panels-required')).to.equal('US-014-panels-required');
    });
  });

  describe('--task-name, where the two meet', () => {
    const resolve = (taskName: string, regex: string | null): string =>
      command.validateAndNormalizeTaskName(taskName, regex, null);

    it('accepts the name of the issue and branches on its normalized form', () => {
      expect(resolve('MYPROJECT-123 test regex', DOCUMENTED_REGEX)).to.equal('MYPROJECT-123-test-regex');
    });

    it('checks the order, not only the two steps', () => {
      // The guard against the regression: the branch name this returns does not
      // itself match the configured pattern. Validating after normalizing, which
      // is what the command used to do, therefore rejects every valid name.
      const branchName = resolve('MYPROJECT-123 test regex', DOCUMENTED_REGEX);
      expect(new RegExp(DOCUMENTED_REGEX).test(branchName)).to.equal(false);
    });

    it('stops on a name the pattern does not describe', () => {
      expect(() => resolve('MYPROJECT-123', DOCUMENTED_REGEX)).to.throw(/does not match required pattern/);
    });

    it('normalizes anyway when the project configures no regex', () => {
      expect(resolve('US-014: panels required', null)).to.equal('US-014-panels-required');
    });
  });

  describe('--agent mode', () => {
    const agentConfig = {
      availableTargetBranches: ['integration'],
      allowedOrgTypes: ['noOrg'],
      newTaskNameRegex: DOCUMENTED_REGEX,
    };

    it('accepts a --task-name with spaces and reports the branch name', async () => {
      const inputs = await command.validateAgentInputs(
        { 'task-name': 'MYPROJECT-123 test regex', 'target-branch': 'integration' },
        agentConfig
      );
      expect(inputs.taskNameRaw).to.equal('MYPROJECT-123 test regex');
      expect(inputs.normalizedTaskName).to.equal('MYPROJECT-123-test-regex');
      expect(inputs.targetBranch).to.equal('integration');
    });

    it('refuses a --task-name the pattern does not describe, quoting it as passed', async () => {
      let error: Error | null = null;
      try {
        await command.validateAgentInputs(
          { 'task-name': 'MYPROJECT-123', 'target-branch': 'integration' },
          agentConfig
        );
      } catch (e: any) {
        error = e;
      }
      expect(error, 'an invalid task-name must stop the command').to.not.equal(null);
      expect(error?.message).to.contain('task-name "MYPROJECT-123" does not match newTaskNameRegex');
    });
  });
});

/**
 * --agent mode must never open a prompt. A sandbox can only be listed, chosen or created
 * through prompts, so an --agent run that would select "sandbox" works in the --target-org
 * org instead. It used to do so only when allowedOrgTypes contained nothing but sandbox:
 * with [sandbox, scratch] the run opened the sandbox prompt and exited 1.
 */
describe('hardis:work:new org type', () => {
  const orgType = (config: any, requested: string | null = null): string => command.computeAgentOrgType(config, requested);
  const targetOrg = { getUsername: () => 'dev@example.com' };
  const baseFlags = { 'task-name': 'MYPROJECT-123 test', 'target-branch': 'integration' };
  const baseConfig = { availableTargetBranches: ['integration'] };
  const agentError = async (flags: any, config: any): Promise<string> => {
    try {
      await command.validateAgentInputs(flags, config);
    } catch (e: any) {
      return e.message;
    }
    return '';
  };

  describe('in --agent mode, without --org-type', () => {
    it('works in the target org when allowedOrgTypes is not set', () => {
      expect(orgType({})).to.equal('currentOrg');
    });

    it('works in the target org when sandbox is the only allowed type', () => {
      expect(orgType({ allowedOrgTypes: ['sandbox'] })).to.equal('currentOrg');
    });

    it('works in the target org when sandbox comes first among several types', () => {
      expect(orgType({ allowedOrgTypes: ['sandbox', 'scratch'] })).to.equal('currentOrg');
    });

    it('creates a scratch org when scratch comes first', () => {
      expect(orgType({ allowedOrgTypes: ['scratch', 'sandbox'] })).to.equal('scratch');
    });

    it('works without an org when noOrg comes first', () => {
      expect(orgType({ allowedOrgTypes: ['noOrg', 'sandbox'] })).to.equal('noOrg');
    });

    it('asks for --target-org when sandbox comes first and none is given', async () => {
      const message = await agentError({ ...baseFlags }, { ...baseConfig, allowedOrgTypes: ['sandbox', 'scratch'] });
      expect(message).to.contain('a target org is required');
    });

    it('refuses an unknown type in allowedOrgTypes instead of working without an org', async () => {
      const message = await agentError(
        { ...baseFlags, 'target-org': targetOrg },
        { ...baseConfig, allowedOrgTypes: ['sandboxes', 'scratch'] }
      );
      expect(message).to.contain(
        'allowedOrgTypes contains unknown org type "sandboxes". Known: sandbox, scratch, currentOrg, noOrg. Pass --org-type or fix .sfdx-hardis.yml'
      );
    });
  });

  describe('in --agent mode, with --org-type', () => {
    it('takes the requested type over the first allowed one', () => {
      expect(orgType({ allowedOrgTypes: ['sandbox', 'scratch'] }, 'scratch')).to.equal('scratch');
    });

    it('turns a requested sandbox into the target org', () => {
      expect(orgType({ allowedOrgTypes: ['sandbox', 'scratch'] }, 'sandbox')).to.equal('currentOrg');
    });

    it('accepts sandbox with --target-org, when allowedOrgTypes starts with sandbox', async () => {
      const inputs = await command.validateAgentInputs(
        { ...baseFlags, 'org-type': 'sandbox', 'target-org': targetOrg },
        { ...baseConfig, allowedOrgTypes: ['sandbox', 'scratch'] }
      );
      expect(inputs.selectedOrgType).to.equal('currentOrg');
    });

    it('asks for --target-org when sandbox is requested without it', async () => {
      const message = await agentError(
        { ...baseFlags, 'org-type': 'sandbox' },
        { ...baseConfig, allowedOrgTypes: ['sandbox', 'scratch'] }
      );
      expect(message).to.contain('a target org is required');
    });

    it('refuses a type allowedOrgTypes does not allow, listing the allowed ones', async () => {
      const message = await agentError(
        { ...baseFlags, 'org-type': 'scratch', 'target-org': targetOrg },
        { ...baseConfig, allowedOrgTypes: ['sandbox'] }
      );
      expect(message).to.contain('org-type="scratch" is not allowed by allowedOrgTypes. Available: sandbox, currentOrg, noOrg');
    });

    it('always accepts noOrg, without a target org', async () => {
      const inputs = await command.validateAgentInputs(
        { ...baseFlags, 'org-type': 'noOrg' },
        { ...baseConfig, allowedOrgTypes: ['sandbox'] }
      );
      expect(inputs.selectedOrgType).to.equal('noOrg');
    });

    it('reports a missing --target-org for currentOrg only once', async () => {
      const message = await agentError({ ...baseFlags, 'org-type': 'currentOrg' }, baseConfig);
      expect(message.match(/a target org is required/g)?.length).to.equal(1);
      expect(message).to.not.contain('needs a target org');
    });
  });

  describe('in --agent mode, with --dev-org', () => {
    const withChoice = (choice: any) => {
      const devOrgCommand = Object.create(NewTask.prototype) as any;
      devOrgCommand.resolveDevOrg = async () => {
        if (choice instanceof Error) {
          throw choice;
        }
        return choice;
      };
      return devOrgCommand;
    };
    const flags = { ...baseFlags, 'dev-org': 'auto' };

    it('works in the org found, without a target org and whatever allowedOrgTypes', async () => {
      const registered = { kind: 'registered', name: 'dev', username: 'dev@example.com', instanceUrl: 'https://dev.example.com' };
      const inputs = await withChoice(registered).validateAgentInputs(flags, { ...baseConfig, allowedOrgTypes: ['scratch'] });
      expect(inputs.selectedOrgType).to.equal('currentOrg');
      expect(inputs.devOrg).to.equal(registered);
    });

    it('creates a scratch org when there is one to create', async () => {
      expect((await withChoice({ kind: 'newScratch' }).validateAgentInputs(flags, baseConfig)).selectedOrgType).to.equal('scratch');
    });

    it('stops before anything is created when the org cannot be used', async () => {
      let message = '';
      try {
        await withChoice(new Error('integration has no default development org')).validateAgentInputs(flags, baseConfig);
      } catch (e: any) {
        message = e.message;
      }
      expect(message).to.contain('Invalid --agent invocation').and.to.contain('- integration has no default development org');
    });

    it('looks for the org of an empty value too, instead of working in the default org', async () => {
      const asked: string[] = [];
      const devOrgCommand = Object.create(NewTask.prototype) as any;
      devOrgCommand.resolveDevOrg = async (selector: string) => {
        asked.push(selector);
        return { kind: 'newScratch' };
      };
      await devOrgCommand.validateAgentInputs({ ...baseFlags, 'dev-org': '' }, baseConfig);
      expect(asked).to.deep.equal(['']);
    });

    it('refuses a scratch org when allowedOrgTypes does not allow it', async () => {
      const message = await agentError({ ...baseFlags, 'dev-org': 'new-or-reuse-scratch' }, { ...baseConfig, allowedOrgTypes: ['sandbox'] });
      expect(message).to.contain('org-type="scratch" is not allowed by allowedOrgTypes');
    });
  });

  describe('--org-type without --agent', () => {
    const check = (requested: string, config: any, hasTargetOrg: boolean): string | null =>
      command.checkRequestedOrgType(requested, config, hasTargetOrg);

    it('accepts what the org type prompt would offer', () => {
      expect(check('sandbox', {}, false)).to.equal(null);
      expect(check('scratch', { allowedOrgTypes: ['scratch'] }, false)).to.equal(null);
      expect(check('currentOrg', { allowedOrgTypes: ['scratch'] }, true)).to.equal(null);
      expect(check('noOrg', { allowedOrgTypes: ['scratch'] }, false)).to.equal(null);
    });

    it('refuses a type allowedOrgTypes does not allow', () => {
      expect(check('sandbox', { allowedOrgTypes: ['scratch'] }, false)).to.equal(
        'org-type="sandbox" is not allowed by allowedOrgTypes. Available: scratch, noOrg'
      );
    });

    it('asks for a target org for currentOrg', () => {
      expect(check('currentOrg', {}, false)).to.contain('pass --target-org or set a default org');
    });
  });

  describe('safety net', () => {
    it('stops an --agent run at a step that would prompt', () => {
      const agentCommand = Object.create(NewTask.prototype) as any;
      agentCommand.agentMode = true;
      expect(() => agentCommand.ensureNotAgentMode('Sandbox selection')).to.throw(
        /Sandbox selection needs an interactive prompt, which --agent mode never opens/
      );
    });

    it('lets an interactive run through', () => {
      const interactiveCommand = Object.create(NewTask.prototype) as any;
      interactiveCommand.agentMode = false;
      expect(() => interactiveCommand.ensureNotAgentMode('Sandbox selection')).to.not.throw();
    });
  });
});
