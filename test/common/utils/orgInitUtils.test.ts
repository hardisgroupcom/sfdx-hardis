import { expect } from 'chai';
import { AuthInfo, Connection } from '@salesforce/core';
import * as path from 'path';
import fs from '../../../src/common/utils/fsUtils.js';
import { ActionsProvider, PrePostCommand } from '../../../src/common/actionsProvider/actionsProvider.js';
import { ACTION_TYPES, validateActionParameters } from '../../../src/common/utils/actionUtils.js';
import { isBuiltInActionType, validateCustomFunctionDefinition } from '../../../src/common/utils/customFunctionUtils.js';
import { runSingleDeploymentAction, SingleActionRunContext } from '../../../src/common/utils/prePostCommandUtils.js';
import { resolveDataWorkspacePath } from '../../../src/common/utils/dataUtils.js';
import {
  assertOrgInitStepsValid,
  buildLegacyOrgInitSteps,
  buildPoolOrgInit,
  checkOrgInitSteps,
  getOrgInitSteps,
  getScratchOrgDefHints,
  listOrgInitStepTypes,
  getScratchOrgShape,
  normalizeOrgInitStep,
  runOrgInitSteps,
  selectOrgInitSteps,
  listUnknownScratchOrgDefSettings,
  validateScratchOrgDef,
} from '../../../src/common/utils/orgInitUtils.js';
import { setupTmpDir } from './actionTestHelper.js';

describe('orgInitUtils', () => {
  setupTmpDir('sfdx-hardis-org-init');

  describe('getOrgInitSteps', () => {
    it('reads orgInitSteps when the key exists, and reports the older keys still present', () => {
      const info = getOrgInitSteps({
        orgInitSteps: [{ id: 'a', label: 'A', type: 'command', command: 'echo a' }],
        initPermissionSets: ['PS_Admin'],
      });
      expect(info.source).to.equal('orgInitSteps');
      expect(info.steps.map((step) => step.id)).to.deep.equal(['a']);
      expect(info.legacyKeys).to.deep.equal(['initPermissionSets']);
    });

    it('builds the list from the older keys when orgInitSteps is absent', () => {
      const info = getOrgInitSteps({ initPermissionSets: ['PS_Admin'] });
      expect(info.source).to.equal('legacy');
      expect(info.steps.map((step) => step.id)).to.deep.equal([
        'legacy-install-packages',
        'legacy-deploy-sources',
        'legacy-permission-sets',
      ]);
    });
  });

  describe('buildLegacyOrgInitSteps', () => {
    it('keeps the order scratch:create and sandbox creation used to run', async () => {
      await fs.ensureDir(path.join('scripts', 'data', 'ScratchInit'));
      await fs.ensureDir(path.join('scripts', 'data', 'SandboxInit'));
      const steps = buildLegacyOrgInitSteps({
        initPermissionSets: [{ name: 'PS_Admin' }, 'PS_Other'],
        scratchOrgInitApexScripts: ['scripts/apex/init-scratch.apex'],
        sandboxOrgInitApexScripts: ['scripts/apex/init-sandbox.apex'],
        dataPackages: [
          { dataPath: 'scripts/data/Accounts', importInSandboxOrgs: true },
          { dataPath: 'scripts/data/NotImported', importInSandboxOrgs: false },
          { dataPath: 'other/Folder', importInSandboxOrgs: true },
        ],
      });
      expect(steps.map((step) => [step.id, step.type, step.orgTypes])).to.deep.equal([
        ['legacy-install-packages', 'install-packages', ['scratch']],
        ['legacy-deploy-sources', 'deploy-sources', ['scratch']],
        ['legacy-permission-sets', 'assign-permission-sets', ['scratch', 'sandbox']],
        ['legacy-scratch-apex-1', 'apex', ['scratch']],
        ['legacy-sandbox-apex-1', 'apex', ['sandbox']],
        ['legacy-data-scratchinit', 'data', ['scratch']],
        ['legacy-data-sandboxinit', 'data', ['sandbox']],
        ['legacy-data-package-1', 'data', ['scratch', 'sandbox']],
        ['legacy-data-package-2', 'data', ['scratch', 'sandbox']],
      ]);
      expect(steps[2].parameters?.permissionSets).to.deep.equal(['PS_Admin', 'PS_Other']);
      // A failed assignment used to be logged without stopping the initialization
      expect(steps[2].allowFailure).to.equal(true);
      expect(steps[7].parameters?.sfdmuProject).to.equal('Accounts');
      expect(steps[8].parameters?.sfdmuProject).to.equal('other/Folder');
      // Every step runs when the pool is filled, so an org taken from the pool is ready
      expect(steps.every((step) => step.runAtPoolFill === true)).to.equal(true);
    });

    it('skips the data folders that do not exist', () => {
      const steps = buildLegacyOrgInitSteps({});
      expect(steps.map((step) => step.id)).to.deep.equal(['legacy-install-packages', 'legacy-deploy-sources']);
    });
  });

  describe('normalizeOrgInitStep', () => {
    it('fills the defaults', () => {
      const step = normalizeOrgInitStep({ id: 'x', type: 'apex' });
      expect(step.enabled).to.equal(true);
      expect(step.allowFailure).to.equal(false);
      expect(step.runAtPoolFill).to.equal(true);
      expect(step.orgTypes).to.deep.equal(['scratch', 'sandbox']);
      expect(step.label).to.equal('x');
    });

    it('runs deploy-sources on scratch orgs only by default', () => {
      expect(normalizeOrgInitStep({ id: 'x', type: 'deploy-sources' }).orgTypes).to.deep.equal(['scratch']);
    });

    it('keeps explicit values and drops unknown org types', () => {
      const step = normalizeOrgInitStep({ id: 'x', type: 'apex', enabled: false, runAtPoolFill: false, orgTypes: ['sandbox', 'production' as any] });
      expect(step.enabled).to.equal(false);
      expect(step.runAtPoolFill).to.equal(false);
      expect(step.orgTypes).to.deep.equal(['sandbox']);
    });
  });

  describe('selectOrgInitSteps', () => {
    const steps = [
      normalizeOrgInitStep({ id: 'both', type: 'command' }),
      normalizeOrgInitStep({ id: 'scratch-only', type: 'command', orgTypes: ['scratch'] }),
      normalizeOrgInitStep({ id: 'at-fetch', type: 'command', runAtPoolFill: false }),
      normalizeOrgInitStep({ id: 'disabled', type: 'command', enabled: false }),
    ];
    const ids = (selected: PrePostCommand[]) => selected.map((step) => step.id);

    it('filters by org type and skips disabled steps', () => {
      expect(ids(selectOrgInitSteps(steps, { orgType: 'scratch', phase: 'all' }))).to.deep.equal(['both', 'scratch-only', 'at-fetch']);
      expect(ids(selectOrgInitSteps(steps, { orgType: 'sandbox', phase: 'all' }))).to.deep.equal(['both', 'at-fetch']);
    });

    it('splits the steps between pool fill and pool fetch', () => {
      expect(ids(selectOrgInitSteps(steps, { orgType: 'scratch', phase: 'pool-fill' }))).to.deep.equal(['both', 'scratch-only']);
      expect(ids(selectOrgInitSteps(steps, { orgType: 'scratch', phase: 'after-pool-fetch' }))).to.deep.equal(['at-fetch']);
    });

    it('keeps only the requested step ids', () => {
      expect(ids(selectOrgInitSteps(steps, { orgType: 'scratch', phase: 'all', stepIds: ['at-fetch'] }))).to.deep.equal(['at-fetch']);
    });
  });

  describe('checkOrgInitSteps', () => {
    it('accepts valid steps', async () => {
      const errors = await checkOrgInitSteps([
        normalizeOrgInitStep({ id: 'a', type: 'install-packages' }),
        normalizeOrgInitStep({ id: 'b', type: 'deploy-sources', orgTypes: ['scratch'] }),
        normalizeOrgInitStep({ id: 'c', type: 'assign-permission-sets', parameters: { permissionSets: ['PS'] } }),
        normalizeOrgInitStep({ id: 'd', type: 'command', command: 'echo d' }),
      ]);
      expect(errors).to.deep.equal([]);
    });

    it('refuses deployment-only types, deployment-only fields, duplicate ids and sources on sandboxes', async () => {
      const errors = await checkOrgInitSteps([
        normalizeOrgInitStep({ id: 'manual', type: 'manual', parameters: { instructions: 'x' } }),
        normalizeOrgInitStep({ id: 'xml', type: 'remove-packagexml-items' }),
        normalizeOrgInitStep({ id: 'when', type: 'command', command: 'echo', when: 'post-deploy' }),
        normalizeOrgInitStep({ id: 'when', type: 'command', command: 'echo' }),
        normalizeOrgInitStep({ id: 'sources', type: 'deploy-sources', orgTypes: ['scratch', 'sandbox'] }),
        normalizeOrgInitStep({ id: 'permsets', type: 'assign-permission-sets' }),
        normalizeOrgInitStep({ id: 'unknown', type: 'notAFunction' }),
      ]);
      const stepIds = errors.map((error) => error.stepId);
      expect(stepIds).to.include.members(['manual', 'xml', 'when', 'sources', 'permsets', 'unknown']);
      expect(errors.filter((error) => error.stepId === 'when').length).to.equal(2);
    });

    it('accepts the Browserforce types: user-access-policy and browser', async () => {
      // An sf data folder without Browserforce: only the shape of the steps is checked, no sf process
      const previousDataDir = process.env.SF_DATA_DIR;
      process.env.SF_DATA_DIR = path.resolve('empty-sf-data');
      await fs.ensureDir(process.env.SF_DATA_DIR);
      try {
        const errors = await checkOrgInitSteps([
          normalizeOrgInitStep({ id: 'uap', type: 'user-access-policy', parameters: { policies: ['Sales_Rep_Access'], activate: true } }),
          normalizeOrgInitStep({ id: 'browser', type: 'browser', parameters: { setting: 'densitySettings', config: { density: 'Compact' } } }),
          normalizeOrgInitStep({ id: 'no-config', type: 'browser', parameters: { setting: 'densitySettings' } }),
        ]);
        expect(errors.map((error) => error.stepId)).to.deep.equal(['no-config']);
        expect(listOrgInitStepTypes().map((stepType) => stepType.type)).to.include.members(['user-access-policy', 'browser']);
      } finally {
        if (previousDataDir === undefined) {
          delete process.env.SF_DATA_DIR;
        } else {
          process.env.SF_DATA_DIR = previousDataDir;
        }
      }
    });

    it('checks waitFor on every step type', async () => {
      const condition = { soql: "SELECT Id FROM PermissionSetGroup WHERE Status != 'Updated'", until: 'no-rows' };
      const errors = await checkOrgInitSteps([
        normalizeOrgInitStep({ id: 'ok', type: 'deploy-sources', waitFor: [condition] } as any),
        normalizeOrgInitStep({ id: 'sources', type: 'deploy-sources', waitFor: [{ ...condition, until: 'empty' }] } as any),
        normalizeOrgInitStep({ id: 'packages', type: 'install-packages', waitFor: [{ until: 'no-rows' }] } as any),
        normalizeOrgInitStep({ id: 'command', type: 'command', command: 'echo', waitFor: [{ ...condition, pollIntervalSeconds: 1 }] } as any),
      ]);
      expect(errors.map((error) => error.stepId)).to.deep.equal(['sources', 'packages', 'command']);
    });

    it('ignores deployment-only fields left empty', async () => {
      const errors = await checkOrgInitSteps([
        normalizeOrgInitStep({ id: 'a', type: 'command', command: 'echo', when: null, customUsername: '', includeTargetBranches: [] } as any),
      ]);
      expect(errors).to.deep.equal([]);
    });

    it('accepts a data step pointing to a project-relative folder', async () => {
      await fs.ensureDir(path.join('other', 'Folder'));
      await fs.writeFile(path.join('other', 'Folder', 'export.json'), '{}');
      const errors = await checkOrgInitSteps([
        normalizeOrgInitStep({ id: 'data', type: 'data', parameters: { sfdmuProject: 'other/Folder' } }),
      ]);
      expect(errors).to.deep.equal([]);
    });
  });

  describe('assertOrgInitStepsValid', () => {
    it('throws before an org is created when an applicable step cannot run', async () => {
      let error: Error | null = null;
      try {
        await assertOrgInitStepsValid(
          { orgInitSteps: [{ id: 'apex', type: 'apex', parameters: { apexScript: 'scripts/apex/missing.apex' } }] },
          'scratch'
        );
      } catch (e) {
        error = e as Error;
      }
      expect(error?.message).to.contain('apex');
    });

    it('ignores the steps of the other org type', async () => {
      await assertOrgInitStepsValid(
        {
          orgInitSteps: [
            { id: 'apex', type: 'apex', parameters: { apexScript: 'scripts/apex/missing.apex' }, orgTypes: ['sandbox'] },
            { id: 'sources', type: 'deploy-sources' },
          ],
        },
        'scratch'
      );
    });
  });

  describe('resolveDataWorkspacePath', () => {
    it('finds a workspace by name, a project-relative folder, and refuses a file', async () => {
      await fs.ensureDir(path.join('scripts', 'data', 'Accounts'));
      await fs.writeFile(path.join('scripts', 'data', 'Accounts', 'export.json'), '{}');
      await fs.ensureDir(path.join('other', 'Folder'));
      await fs.writeFile(path.join('other', 'Folder', 'export.json'), '{}');
      await fs.ensureDir(path.join('other', 'NotAWorkspace'));
      await fs.writeFile('notAFolder.json', '{}');
      // Names resolve under the scripts/data folder of the process start directory, paths from the project
      expect(await resolveDataWorkspacePath(path.join('scripts', 'data', 'Accounts'))).to.contain('Accounts');
      expect(await resolveDataWorkspacePath('other/Folder')).to.equal('other/Folder');
      expect(await resolveDataWorkspacePath('notAFolder.json')).to.equal(null);
      // A folder without the export.json of SFDMU is a typo, not a workspace
      expect(await resolveDataWorkspacePath('other/NotAWorkspace')).to.equal(null);
      expect(await resolveDataWorkspacePath('')).to.equal(null);
    });
  });

  describe('runOrgInitSteps', () => {
    const originalBuild = ActionsProvider.buildActionInstance;
    const originalAuthInfoCreate = AuthInfo.create;
    const originalConnectionCreate = Connection.create;
    let ranIds: string[] = [];
    let connectionFails = false;
    let stepConnection: any = { fake: true };

    beforeEach(() => {
      ranIds = [];
      connectionFails = false;
      stepConnection = { fake: true };
      // No real org: the connection to the org being initialized is a placeholder
      (AuthInfo as any).create = async () => {
        if (connectionFails) {
          throw new Error('No authorization information found');
        }
        return {};
      };
      (Connection as any).create = async () => stepConnection;
      // Each step result comes from its command: "fail" fails, anything else succeeds
      ActionsProvider.buildActionInstance = (async () => ({
        customUsernameToUse: null,
        // The step validation reads these, as on the base class: any phase, no definition error
        getAllowedWhen: () => null,
        getDefinitionErrors: async () => null,
        runWithWaitFor: ActionsProvider.prototype.runWithWaitFor,
        run: async (cmd: PrePostCommand) => {
          ranIds.push(cmd.id);
          expect(cmd.orgInitContext?.orgType).to.equal('scratch');
          return cmd.command === 'fail' ? { statusCode: 'failed', output: 'boom' } : { statusCode: 'success' };
        },
      })) as any;
    });

    afterEach(() => {
      ActionsProvider.buildActionInstance = originalBuild;
      (AuthInfo as any).create = originalAuthInfoCreate;
      (Connection as any).create = originalConnectionCreate;
    });

    it('runs no step when the org cannot be reached, and keeps the previous connection', async () => {
      connectionFails = true;
      const previousConn = { previous: true };
      globalThis.jsForceConn = previousConn as any;
      let error: Error | null = null;
      try {
        await runOrgInitSteps({
          orgUsername: 'user@example.com',
          orgType: 'scratch',
          phase: 'all',
          config: { orgInitSteps: [{ id: 'one', type: 'command', command: 'echo 1' }] },
        });
      } catch (e) {
        error = e as Error;
      }
      expect(error?.message).to.contain('user@example.com');
      expect(ranIds).to.deep.equal([]);
      expect(globalThis.jsForceConn).to.equal(previousConn);
      globalThis.jsForceConn = undefined as any;
    });

    it('refuses a requested step that does not apply to the org', async () => {
      let error: Error | null = null;
      try {
        await runOrgInitSteps({
          orgUsername: 'user@example.com',
          orgType: 'sandbox',
          phase: 'all',
          stepIds: ['scratchOnly', 'disabled'],
          config: {
            orgInitSteps: [
              { id: 'scratchOnly', type: 'command', command: 'echo 1', orgTypes: ['scratch'] },
              { id: 'disabled', type: 'command', command: 'echo 2', enabled: false },
            ],
          },
        });
      } catch (e) {
        error = e as Error;
      }
      expect(error?.message).to.contain('scratchOnly, disabled');
      expect(ranIds).to.deep.equal([]);
    });

    it('stops at the first failure and reports the remaining steps as skipped', async () => {
      let error: Error | null = null;
      try {
        await runOrgInitSteps({
          orgUsername: 'user@example.com',
          orgType: 'scratch',
          phase: 'all',
          config: {
            orgInitSteps: [
              { id: 'one', type: 'command', command: 'echo 1' },
              { id: 'two', type: 'command', command: 'fail' },
              { id: 'three', type: 'command', command: 'echo 3' },
            ],
          },
        });
      } catch (e) {
        error = e as Error;
      }
      expect(error).to.not.equal(null);
      expect(ranIds).to.deep.equal(['one', 'two']);
    });

    it('goes on after a failure that is allowed', async () => {
      const results = await runOrgInitSteps({
        orgUsername: 'user@example.com',
        orgType: 'scratch',
        phase: 'all',
        config: {
          orgInitSteps: [
            { id: 'one', type: 'command', command: 'fail', allowFailure: true },
            { id: 'two', type: 'command', command: 'echo 2' },
          ],
        },
      });
      expect(ranIds).to.deep.equal(['one', 'two']);
      expect(results.map((result) => result.status)).to.deep.equal(['warning', 'success']);
    });

    it('waits for the waitFor conditions of a step that succeeded, and allowFailure applies when they cannot be met', async () => {
      const queries: string[] = [];
      stepConnection = {
        instanceUrl: 'https://example.my.salesforce.com',
        query: async (soql: string) => {
          queries.push(soql);
          if (soql.includes('NotAnObject')) {
            throw Object.assign(new Error("sObject type 'NotAnObject' is not supported."), { errorCode: 'INVALID_TYPE' });
          }
          return { done: true, totalSize: 0, records: [] };
        },
      };
      const results = await runOrgInitSteps({
        orgUsername: 'user@example.com',
        orgType: 'scratch',
        phase: 'all',
        config: {
          orgInitSteps: [
            { id: 'sources', type: 'command', command: 'echo 1', waitFor: [{ soql: 'SELECT Id FROM PermissionSetGroup', until: 'no-rows' }] },
            { id: 'failed', type: 'command', command: 'fail', allowFailure: true, waitFor: [{ soql: 'SELECT Id FROM AsyncApexJob', until: 'no-rows' }] },
            { id: 'bad-wait', type: 'command', command: 'echo 3', allowFailure: true, waitFor: [{ soql: 'SELECT Id FROM NotAnObject', until: 'no-rows' }] },
            { id: 'last', type: 'command', command: 'echo 4' },
          ],
        },
      });
      expect(ranIds).to.deep.equal(['sources', 'failed', 'bad-wait', 'last']);
      // The failed step does not wait
      expect(queries).to.deep.equal(['SELECT Id FROM PermissionSetGroup', 'SELECT Id FROM NotAnObject']);
      expect(results.map((result) => result.status)).to.deep.equal(['success', 'warning', 'warning', 'success']);
      expect(results[2].output).to.contain('NotAnObject');
    });

    it('stops the run when the waitFor of a step that does not allow failure is not met', async () => {
      stepConnection = {
        instanceUrl: 'https://example.my.salesforce.com',
        query: async () => {
          throw Object.assign(new Error('No such column'), { errorCode: 'INVALID_FIELD' });
        },
      };
      let error: Error | null = null;
      try {
        await runOrgInitSteps({
          orgUsername: 'user@example.com',
          orgType: 'scratch',
          phase: 'all',
          config: {
            orgInitSteps: [
              { id: 'one', type: 'command', command: 'echo 1', waitFor: [{ soql: 'SELECT Nope FROM Account', until: 'has-rows' }] },
              { id: 'two', type: 'command', command: 'echo 2' },
            ],
          },
        });
      } catch (e) {
        error = e as Error;
      }
      expect(error?.message).to.contain('No such column');
      expect(ranIds).to.deep.equal(['one']);
    });

    it('refuses an unknown step id', async () => {
      let error: Error | null = null;
      try {
        await runOrgInitSteps({
          orgUsername: 'user@example.com',
          orgType: 'scratch',
          phase: 'all',
          stepIds: ['nope'],
          config: { orgInitSteps: [{ id: 'one', type: 'command', command: 'echo 1' }] },
        });
      } catch (e) {
        error = e as Error;
      }
      expect(error?.message).to.contain('nope');
      expect(ranIds).to.deep.equal([]);
    });

    it('restores the environment after the run', async () => {
      const previous = process.env.SF_TARGET_ORG;
      await runOrgInitSteps({
        orgUsername: 'user@example.com',
        orgType: 'scratch',
        phase: 'all',
        config: { orgInitSteps: [{ id: 'one', type: 'command', command: 'echo 1' }] },
      });
      expect(process.env.SF_TARGET_ORG).to.equal(previous);
    });
  });

  describe('getScratchOrgShape', () => {
    afterEach(() => {
      delete process.env.SCRATCH_ORG_SHAPE;
    });

    it('reads scratchOrgShape from the config of the major branch, SCRATCH_ORG_SHAPE wins', async () => {
      await fs.ensureDir(path.join('config', 'branches'));
      await fs.writeFile(path.join('config', 'branches', '.sfdx-hardis.integration.yml'), 'scratchOrgShape: 00D000000000AAA');
      // Outside a git repository, the scratch org belongs to developmentBranch
      expect(await getScratchOrgShape({ developmentBranch: 'integration' })).to.equal('00D000000000AAA');
      expect(await getScratchOrgShape({ developmentBranch: 'main' })).to.equal(null);
      expect(await getScratchOrgShape({ developmentBranch: 'main', scratchOrgShape: '00D000000000PRJ' })).to.equal('00D000000000PRJ');
      // A branch can turn off the org shape of the project config
      await fs.writeFile(path.join('config', 'branches', '.sfdx-hardis.uat.yml'), 'scratchOrgShape: none');
      expect(await getScratchOrgShape({ developmentBranch: 'uat', scratchOrgShape: '00D000000000PRJ' })).to.equal(null);
      process.env.SCRATCH_ORG_SHAPE = '00D000000000ENV';
      expect(await getScratchOrgShape({ developmentBranch: 'integration' })).to.equal('00D000000000ENV');
    });
  });

  describe('validateScratchOrgDef', () => {
    it('needs no edition when the scratch orgs are created from an org shape', () => {
      expect(validateScratchOrgDef({ orgName: 'x' }).errors.join()).to.contain('edition');
      expect(validateScratchOrgDef({ orgName: 'x' }, { orgShape: '00D000000000001' }).errors).to.deep.equal([]);
      expect(validateScratchOrgDef({ orgName: 'x', sourceOrg: '00D000000000001' }).errors).to.deep.equal([]);
    });

    it('accepts a valid definition', () => {
      expect(
        validateScratchOrgDef({
          edition: 'Developer',
          features: ['EnableSetPasswordInApi', 'MaxApexCodeSize:20'],
          settings: { LightningExperienceSettings: { enableS1DesktopEnabled: true } },
        })
      ).to.deep.equal({ errors: [], warnings: [] });
    });

    it('blocks on a wrong type, and only warns on an unknown settings name or feature', () => {
      const validation = validateScratchOrgDef({
        hasSampleData: 'yes',
        features: ['NotARealFeature'],
        settings: { notARealSettings: {} },
      });
      expect(validation.errors.some((issue) => issue.startsWith('hasSampleData'))).to.equal(true);
      expect(validation.errors.some((issue) => issue.startsWith('settings.'))).to.equal(false);
      expect(validation.warnings.some((issue) => issue.startsWith('settings.notARealSettings'))).to.equal(true);
      expect(validation.warnings.some((issue) => issue.startsWith('features.NotARealFeature'))).to.equal(true);
      expect(validation.errors.some((issue) => issue.startsWith('features.'))).to.equal(false);
    });

    it('only warns on features Salesforce accepts but the Salesforce CLI schema does not list', () => {
      const validation = validateScratchOrgDef({
        edition: 'Enterprise',
        features: ['CampaignInfluence2', 'Pardot', 'PardotScFeaturesCampaignInfluence', 'Communities', 'CustomerCommunityPlus'],
      });
      expect(validation.errors).to.deep.equal([]);
      expect(validation.warnings).to.have.length(2);
      expect(validation.warnings[0]).to.match(/^features\.Pardot: /);
      expect(validation.warnings[1]).to.match(/^features\.CustomerCommunityPlus: /);
    });

    it('still blocks on a known feature with an invalid value, or a feature that is not a string', () => {
      const validation = validateScratchOrgDef({ edition: 'Developer', features: ['MaxApexCodeSize:abc', 12, 'Communities:5'] });
      expect(validation.errors.some((issue) => issue.startsWith('features.0'))).to.equal(true);
      expect(validation.errors.some((issue) => issue.startsWith('features.1'))).to.equal(true);
      expect(validation.errors.some((issue) => issue.startsWith('features.2'))).to.equal(true);
      expect(validation.warnings).to.deep.equal([]);
    });

    it('lists the settings names the Salesforce CLI schema does not know', () => {
      expect(listUnknownScratchOrgDefSettings({ settings: { LightningExperienceSettings: {}, notARealSettings: {} } })).to.deep.equal([
        'notARealSettings',
      ]);
      expect(listUnknownScratchOrgDefSettings({ features: ['Pardot'] })).to.deep.equal([]);
    });

    it('refuses a value that is not an object', () => {
      expect(validateScratchOrgDef([]).errors).to.have.length(1);
    });

    it('reads editions, features and settings names from the Salesforce CLI schema', () => {
      const hints = getScratchOrgDefHints();
      expect(hints.editions).to.include('Developer');
      expect(hints.settingsNames).to.include('lightningExperienceSettings');
      expect(hints.features.length).to.be.greaterThan(10);
    });
  });

  describe('org init types stay out of deployment actions', () => {
    it('does not offer them as deployment action types', () => {
      for (const type of ['install-packages', 'deploy-sources', 'assign-permission-sets']) {
        expect(ACTION_TYPES).to.not.include(type);
      }
    });

    it('refuses them when an action is created or updated', async () => {
      const errors = await validateActionParameters({ type: 'deploy-sources' }, 'post-deploy');
      expect(errors.length).to.be.greaterThan(0);
    });

    it('refuses them as custom function ids', () => {
      expect(isBuiltInActionType('install-packages')).to.equal(true);
      const errors = validateCustomFunctionDefinition({ id: 'install-packages', label: 'x', runtime: 'node', script: 'x.js' } as any);
      expect(errors.length).to.be.greaterThan(0);
    });

    it('fails a deployment action that uses one of them', async () => {
      const cmd: PrePostCommand = { id: 'x', label: 'Deploy sources', type: 'deploy-sources', command: '', context: 'all' };
      const ctx = {
        checkOnly: false,
        deployWhen: 'post-deploy',
        orgBranchName: 'integration',
        currentPrNumber: 1,
        executionOrder: 1,
        targetBranchCandidates: ['integration'],
        hasGitProvider: false,
        pipelineContext: {} as any,
      } as SingleActionRunContext;
      const outcome = await runSingleDeploymentAction(cmd, ctx);
      expect(outcome).to.equal('definition-error');
      expect(cmd.result?.statusCode).to.equal('failed');
    });
  });

  describe('buildPoolOrgInit', () => {
    const head = { commit: 'c'.repeat(40), branch: 'integration' };
    const deployed: any = { id: 'sources', type: 'deploy-sources', status: 'success' };

    it('records HEAD for a pool org filled from a snapshot, which runs no deploy-sources step', () => {
      const info = buildPoolOrgInit([], 'SH0000000000001', head);
      expect(info.sourcesCommit).to.equal(head.commit);
      expect(info.sourcesBranch).to.equal('integration');
      expect(info.snapshotName).to.equal('SH0000000000001');
    });

    it('records HEAD when the deploy-sources step succeeded', () => {
      const info = buildPoolOrgInit([deployed], null, head);
      expect(info.sourcesCommit).to.equal(head.commit);
      expect(info.snapshotName).to.equal(null);
    });

    it('records no commit when no sources were deployed', () => {
      const info = buildPoolOrgInit([{ ...deployed, status: 'failed' }], null, head);
      expect(info.sourcesCommit).to.equal(null);
      expect(info.sourcesBranch).to.equal(null);
    });
  });
});
