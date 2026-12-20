/* jscpd:ignore-start */
import { AsyncCommand } from '../../../common/utils/asyncCommand.js';
import { Flags, requiredHubFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { AuthInfo, Config, ConfigAggregator, Messages, Org, scratchOrgCreate, scratchOrgResume, SfError, StateAggregator } from '@salesforce/core';
import { Duration } from '@salesforce/kit';
import { asyncScratchCreate, ScratchMode, ScratchSignupRejected } from '../../../common/utils/asyncScratchCreate.js';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import { hasSkipHardisHooksFlag } from '../../../hooks/skipHardisHooks.js';
import fs from '../../../common/utils/fsUtils.js';
import { dateHelper } from '../../../common/utils/dateHelper.js';
import * as os from 'os';
import * as path from 'path';
import { clearCache } from '../../../common/cache/index.js';
import {
  elapseEnd,
  elapseStart,
  execCommand,
  execSfdxJson,
  getCurrentGitBranch,
  isCI,
  uxLog,
} from '../../../common/utils/index.js';
import {
  buildSnapshotScratchDef,
  getScratchSignupEnv,
  initOrgMetadatas,
  openOrgInBrowser,
  promptUserEmail,
} from '../../../common/utils/orgUtils.js';
import {
  assertOrgInitStepsValid,
  buildPoolOrgInit,
  PROJECT_SCRATCH_DEF_FILE,
  getHeadCommit,
  getScratchOrgMajorBranch,
  getScratchOrgShape,
  PoolOrgInitInfo,
  resetSourceTracking,
  runOrgInitSteps,
  syncPoolOrgSources,
  validateScratchOrgDef,
} from '../../../common/utils/orgInitUtils.js';
import { addScratchOrgToPool, fetchScratchOrg } from '../../../common/utils/poolUtils.js';
import {
  deploySnapshotDelta,
  getSnapshotSignupError,
  isSnapshotSignupRetryable,
  resolveScratchSnapshot,
  SCRATCH_SNAPSHOT_DISABLED_ENV,
  ScratchSnapshot,
  selectSnapshotOrgInitStepIds,
  getConfigOfSnapshotBranch,
} from '../../../common/utils/scratchSnapshotUtils.js';
import { getOrgSfdxAuthUrl } from '../../../common/utils/credentialUtils.js';
import { prompts } from '../../../common/utils/prompts.js';
import { WebSocketClient } from '../../../common/websocketClient.js';
import { getConfig, getEnvVar, setConfig } from '../../../config/index.js';
import { t } from '../../../common/utils/i18n.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

// Read from argv because lifecycle hooks run before flags are parsed.
function hasCreateOnlyFlag(argv: readonly string[]): boolean {
  return argv.some((arg) => arg === '--create-only' || arg.startsWith('--create-only='));
}

// Names of the flags create-only reads from argv: --alias, and --target-dev-hub with its short and deprecated forms
const ALIAS_FLAG_NAMES = ['--alias', '-a'];
const DEV_HUB_FLAG_NAMES = ['--target-dev-hub', '-v', '--targetdevhubusername'];

// Values of a flag read from argv only, like the other create-only flags. Returns every occurrence of every name.
function argvFlagValues(argv: readonly string[], names: readonly string[]): (string | undefined)[] {
  const values: (string | undefined)[] = [];
  argv.forEach((arg, index) => {
    for (const name of names) {
      if (arg === name) values.push(argv[index + 1]);
      else if (arg.startsWith(name + '=')) values.push(arg.slice(name.length + 1));
    }
  });
  return values;
}

// The username an alias stands for, or the value itself when it is no alias
function resolveAliasUsername(aliases: Record<string, string | undefined>, name: string): string | undefined {
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}

// Minutes the create-only signup is waited for: the same as the --wait of normal creation
function scratchOrgWaitMinutes(): number {
  return Number(process.env.SCRATCH_ORG_WAIT || 15);
}

// The message of a create-only failure, followed by what caused it. The create-only checks throw errors without a
// message: only the diagnostic is shown then. A signup error shows only its Salesforce error code or its name, never
// its message, which could carry what the signup returned.
function createOnlyError(key: string, error: unknown, signup = false): SfError {
  let cause = error instanceof Error ? error.message : '';
  if (signup && error instanceof Error) {
    const code = /error code: ([A-Z]+-\d+)/.exec(error.message)?.[1];
    cause = code ?? (['Error', 'SfError'].includes(error.name) ? '' : error.name);
  }
  return new SfError(cause ? `${t(key)}\n${cause}` : t(key));
}

// Overlapping Core calls use the same connected app. Restore it after the last call,
// without holding a lock or keeping the override during status polling.
let signupCalls = 0;
let previous: Record<string, string | undefined>;
async function withSignupEnv<T>(call: () => Promise<T>): Promise<T> {
  if (signupCalls++ === 0) {
    const vars = getScratchSignupEnv();
    previous = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
    Object.assign(process.env, vars);
  }
  try {
    return await call();
  } finally {
    if (--signupCalls === 0) {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
}

// Shared by --create-only and normal creation: letters or digits first, then letters, digits, hyphens and underscores.
function isValidScratchOrgAlias(alias: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(alias);
}

// Result keys shared by normal creation and --create-only, with the same meaning in both
export type ScratchCreateResult = {
  status: number;
  scratchOrgAlias: string;
  scratchOrgInfo: AnyJson;
  scratchOrgUsername: string;
  scratchOrgPassword: string | null;
  scratchOrgSfdxAuthUrl: string | null;
  authFileJson: AnyJson;
  orgInit: AnyJson;
  outputString: string;
  scratchOrgId: string | null;
  scratchOrgDevHubUsername: string | null;
  scratchOrgExpirationDate: string | null;
};

// Same marker the sf CLI prints in place of an access token in its create result
const ACCESS_TOKEN_REDACTED = "[REDACTED] Use 'sf org auth show-access-token' to view";

// The signup result holds the AuthCode and the tokens. This builds the object the sf CLI returns for create, so
// --create-only returns the same scratchOrgInfo as normal creation.
function redactSignupResult(result: any): AnyJson {
  const { AuthCode: _authCode, ...scratchOrgInfo } = result.scratchOrgInfo ?? {};
  return {
    username: result.username,
    scratchOrgInfo,
    authFields: result.authFields
      ? { ...result.authFields, accessToken: ACCESS_TOKEN_REDACTED, refreshToken: undefined, clientSecret: undefined }
      : undefined,
    warnings: result.warnings ?? [],
    orgId: result.authFields?.orgId,
  };
}

// Top-level identity values, read the same way in both modes from the scratch org info they return
export function scratchOrgIdentity(info: any): Pick<ScratchCreateResult, 'scratchOrgId' | 'scratchOrgDevHubUsername' | 'scratchOrgExpirationDate'> {
  return {
    scratchOrgId: info?.orgId ?? info?.authFields?.orgId ?? null,
    scratchOrgDevHubUsername: info?.devHubUsername ?? info?.authFields?.devHubUsername ?? null,
    scratchOrgExpirationDate: info?.expirationDate ?? info?.authFields?.expirationDate ?? info?.scratchOrgInfo?.ExpirationDate ?? null,
  };
}

export default class ScratchCreate extends AsyncCommand {
  public static title = 'Create and initialize scratch org';

  public static description = `
## Command Behavior

**Creates and fully initializes a Salesforce scratch org with complete development environment setup.**

This command is a comprehensive scratch org provisioning tool that automates the entire process of creating, configuring, and initializing a Salesforce scratch org for development work. It handles everything from basic org creation to advanced configuration including package installation, metadata deployment, and data initialization.

Key functionalities:

- **Intelligent Org Management:** Automatically generates unique scratch org aliases based on username, git branch, and timestamp, with options to reuse existing orgs or force creation of new ones.
- **Scratch Org Pool Integration:** Supports fetching pre-configured scratch orgs from pools for faster development cycles and CI/CD optimization.
- **Custom Scratch Definition:** Dynamically builds project-scratch-def.json files with user-specific configurations including email, username patterns, and org shape settings (set variable **SCRATCH_ORG_SHAPE** to use org shapes).
- **Scratch Org Definition Check:** Validates \`config/project-scratch-def.json\` against the Salesforce CLI schema before asking the Dev Hub for an org, and lists every issue found.
- **Initialization Steps:** Runs the org initialization steps of the project in their order: packages, project sources, permission sets, Apex scripts, data, custom commands... They are defined in \`orgInitSteps\` (edit them from the Org Initialization panel of the VS Code extension). Without that key, the steps are built from the older keys \`installedPackages\`, \`initPermissionSets\`, \`scratchOrgInitApexScripts\`, \`dataPackages\` and the \`scripts/data/ScratchInit\` folder.
- **Pool Readiness:** When filling a scratch org pool (\`--pool\`), the steps flagged \`runAtPoolFill\` (all of them by default) run right away, so a scratch org taken from the pool is ready to use. Taking an org from the pool runs the remaining steps, then resets its source tracking (\`sf project reset tracking\`), so a pull only lists the changes made from then on.
- **User Configuration:** Automatically configures the scratch org admin user with proper names, email, country settings, and marketing user permissions.
- **Password Generation:** Creates and stores secure passwords for easy scratch org access during development.
- **CI/CD Integration:** Provides specialized handling for continuous integration environments including automated cleanup and pool management.
- **Error Handling:** Comprehensive error recovery including scratch org cleanup on failure and detailed troubleshooting messages.

The command configuration can be customized using:

- \`config/.sfdx-hardis.yml\` file with properties like \`orgInitSteps\`, \`installedPackages\`, \`scratchOrgDuration\` and \`poolConfig\`.
- Environment variable **SCRATCH_ORG_SHAPE** with shape org id, if you want to use org shapes
- Branch config \`useScratchOrgSnapshot: true\` on a major branch: in CI, the scratch org of a Pull Request to that branch is created from the newest Active snapshot of the branch whose commit is in the history of the Pull Request (taken by [hardis:scratch:snapshot:refresh](https://sfdx-hardis.cloudity.com/hardis/scratch/snapshot/refresh/)), and only what changed since that commit is deployed. The target branch is the one of the Pull Request the git provider gives; without a Pull Request (no token, local run), it is read from **FORCE_TARGET_BRANCH**, then from the CI tool's own variable (\`GITHUB_BASE_REF\`, \`CI_MERGE_REQUEST_TARGET_BRANCH_NAME\`, \`SYSTEM_PULLREQUEST_TARGETBRANCH\`, \`BITBUCKET_PR_DESTINATION_BRANCH\`, \`CHANGE_TARGET\`). Without a usable snapshot, or when the Pull Request changed the scratch org definition or a step run at pool fill (its definition, its Apex script or its data workspace), the scratch org is created empty and the log says why. These checks apply to the snapshot route only: a scratch org taken from the pool keeps what its pool fill deployed and ran. Outside CI, as in [hardis:work:new](https://sfdx-hardis.cloudity.com/hardis/work/new/) when the pool has no org left, the scratch org starts from the snapshot of the major branch the User Story started from. More info in [Use scratch org snapshots for Pull Requests](https://sfdx-hardis.cloudity.com/salesforce-devops-setup-scratch-org-pool/#use-scratch-org-snapshots-for-pull-requests).
- Environment variable **SCRATCH_ORG_SNAPSHOT** with the name of a Dev Hub org snapshot, to create the scratch org from that snapshot. The commit of the snapshot is not known, so the sources are pushed in full. With a scratch org pool, a pool org is still taken first, as it is already there: the named snapshot is used only when the pool has no org left. A pool fill (\`--pool\`) ignores it.
- With a snapshot, the definition file leaves out the keys a snapshot does not accept (\`features\`, \`edition\`, \`sourceOrg\`...) and the scratch org pool comes first: a Pull Request scratch org is created from the snapshot only when the pool has no org left. A pool fill (\`--pool\`) creates its org from the newest usable snapshot of its own branch: it installs the packages the snapshot lacks, deploys the changes since the snapshot commit and assigns the permission sets, and the steps with \`runAtPoolFill: false\` still run when a job takes the org. The org initialization steps are split as for a pool: the snapshot holds the result of the steps run when filling the pool (\`runAtPoolFill\`), and the scratch org installs the packages it lacks, gets the delta, then the other steps and the permission set assignments. Those steps and packages are read from the config of the snapshot's branch, the one the snapshot was built with, not from the branch the job runs on.
- Environment variables **SF_SCRATCH_SIGNUP_CONNECTED_APP** and **SF_SCRATCH_SIGNUP_CALLBACK_URL**: by default the new org is signed up with the Salesforce CLI built-in app (\`PlatformCLI\`), so a Dev Hub authenticated through an External Client App works (Salesforce CLI 2.147.7 or later). Not applied when you set **SF_SCRATCH_SIGNUP_CONNECTED_APP** or **SFDX_CLIENT_SECRET**.

<details markdown="1">
<summary>Technical explanations</summary>

The command's technical implementation involves:

- **Configuration Management:** Loads hierarchical configuration from \`.sfdx-hardis.yml\`, branch-specific, and user-specific configuration files using \`getConfig('user')\`.
- **Alias Generation Logic:** Creates intelligent scratch org aliases using username, git branch, timestamp patterns with CI and pool prefixes for different environments.
- **Scratch Org Definition Building:** Dynamically constructs \`project-scratch-def.json\` with user email, custom usernames, org shapes, and feature flags like StateAndCountryPicklist and MarketingUser.
- **Pool Integration:** Implements scratch org pool fetching using \`fetchScratchOrg\` for rapid org provisioning in development and CI environments.
- **Salesforce CLI Integration:** Executes \`sf org create scratch\` commands with proper parameter handling including wait times, duration, and dev hub targeting.
- **Initialization Steps:** \`runOrgInitSteps\` (\`src/common/utils/orgInitUtils.ts\`) runs the steps with the deployment actions providers, plus the \`install-packages\`, \`deploy-sources\` and \`assign-permission-sets\` types. The phase is \`pool-fill\` with \`--pool\`, \`after-pool-fetch\` for an org taken from the pool, \`all\` otherwise. With \`--pool\`, the result stores \`orgInit\` (the commit and branch whose sources were deployed). An org taken from the pool gets the delta between that commit and the working copy (\`callSfdxGitDelta\`, then \`sf project deploy start\`), then \`sf project reset tracking\`. A pool org without \`orgInit\` (filled by an older version) runs every step. The scratch org definition is validated with \`sourceOrg\` set from \`scratchOrgShape\` / \`SCRATCH_ORG_SHAPE\`, so an org shape definition needs no edition.
- **Definition Validation:** \`validateScratchOrgDef\` uses \`ScratchOrgDefSchema\` from \`@salesforce/core\`, then checks each \`settings\` name against the Salesforce CLI JSON schema.
- **User Management:** Performs SOQL queries and DML operations to configure scratch org users with proper names, emails, country codes, and permission flags.
- **Authentication Management:** Handles SFDX auth URL generation and storage for CI/CD environments and scratch org pool management.
- **Error Recovery:** Implements comprehensive error handling with scratch org cleanup, pool management, and detailed error messaging for troubleshooting.
- **WebSocket Integration:** Provides real-time status updates and file reporting through WebSocket connections for VS Code extension integration.
</details>

### Alias in Normal Creation

Pass \`--alias <name>\` (or \`-a\`) to name the org in normal creation, for example \`sf hardis:scratch:create --alias my-feature\`. The flag takes precedence over \`SCRATCH_ORG_ALIAS\` and the saved alias. The alias is still saved to user config, the \`CI-\` prefix applies in CI, and an active org with that alias is reused unless \`--forcenew\` is set. \`--alias\` cannot be combined with \`--pool\`, because pool orgs get generated \`PO-\` aliases.

### Create Only Mode

Use \`sf hardis:scratch:create --create-only --skip-hardis-hooks --alias fresh-test --target-dev-hub hub@example.com --json\` for a fresh one-day org. Pass \`--alias\` (or \`-a\`), this flag and \`--skip-hardis-hooks\` directly on the command line. \`--alias\` is required in this mode. \`SCRATCH_ORG_ALIAS\` does not name the org here, and the command refuses to run if it is set to a different value. Without \`--skip-hardis-hooks\` the command refuses to run, because Hardis hooks run before flags are parsed. Supply the authenticated Dev Hub, by username or alias, with \`--target-dev-hub\` (or \`-v\`) and an unused alias. The signup waits \`SCRATCH_ORG_WAIT\` minutes (15 by default) and uses the same connected app as normal creation. The command uses \`config/project-scratch-def.json\` as supplied, skips Hardis hooks, pools, snapshots and initialization, and leaves defaults and passwords alone. Success returns the same JSON keys as normal creation, with \`status: 0\`. \`scratchOrgAlias\`, \`scratchOrgUsername\`, \`scratchOrgId\`, \`scratchOrgDevHubUsername\` and \`scratchOrgExpirationDate\` hold the verified identity (the last three are \`null\` when the signup does not give them). \`scratchOrgPassword\`, \`scratchOrgSfdxAuthUrl\`, \`authFileJson\` and \`orgInit\` are \`null\`. \`scratchOrgInfo\` is the same redacted object the sf CLI returns for create: its access token is a marker, and the refresh token and client secret are removed. Use the alias only with commands that honor explicit targeting. Check the Dev Hub before retrying an uncertain signup.

The project and environment Dev Hub aliases must resolve to the same username. Neither default may name the new alias. Configured pools, snapshots, initialization steps or command hooks are incompatible. Salesforce Core writes a local resume record after submission, including the definition, hub and alias. It removes the record on success. A failure may leave recovery data, authentication or an alias behind. Preserve these records and check the Dev Hub manually before retrying. Hardis never retries or deletes the org in this mode.

### Signup recovery

By default, Hardis submits signup and waits for completion. To recover an ordinary pending signup, repeat the original options with **--alias**, **--resume** and the saved **--job-id**. Keep the same definition and Dev Hub. Pool and force-new options cannot be used for recovery.

### Asynchronous create-only signup

Add \`--async\` to the create-only example to submit once. Replace it with \`--resume\` in the same checkout with the same alias and Dev Hub to check once. Pass \`--job-id\` with \`--resume\` to confirm the saved signup ID. If Hardis did not save the ID, compare the signup in the Dev Hub with your local records manually. Do not supply an ID, remove the lock or resubmit. Keep the local Salesforce CLI cache. An Active signup still needs native authorization and settings deployment, which can take time. Only use the org after a successful resume.

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:scratch:create --agent --target-dev-hub mydevhub@example.com
\`\`\`

In agent mode:

- The scratch org reuse confirmation prompt is skipped and a new org is always created.
- All other interactive prompts are skipped.
`;

  public static examples = [
    '$ sf hardis:scratch:create',
    '$ sf hardis:scratch:create --agent',
    '$ sf hardis:scratch:create --alias my-feature',
    'sf hardis:scratch:create --create-only --skip-hardis-hooks --alias fresh-test --target-dev-hub my-devhub --json',
  ];

  // public static args = [{name: 'file'}];

  public static flags: any = {
    async: Flags.boolean({
      description: t('asyncScratchSubmit'),
      dependsOn: ['create-only'],
      exclusive: ['resume'],
    }),
    resume: Flags.boolean({
      description: t('asyncScratchResume'),
      exclusive: ['async'],
    }),
    'job-id': Flags.string({
      description: t('asyncScratchJobId'),
      dependsOn: ['resume'],
    }),
    'create-only': Flags.boolean({
      description: t('scratchCreateOnly'),
      exclusive: ['flags-dir', 'pool', 'forcenew', 'websocket', 'skipauth', 'debug'],
    }),
    alias: Flags.string({
      char: 'a',
      description: t('scratchCreateAlias'),
    }),
    'skip-hardis-hooks': Flags.boolean({
      description: t('skipHardisHooks'),
      default: false,
    }),
    forcenew: Flags.boolean({
      char: 'n',
      default: false,
      description: messages.getMessage('forceNewScratch'),
    }),
    pool: Flags.boolean({
      default: false,
      description: 'Creates the scratch org for a scratch org pool',
    }),
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    debug: Flags.boolean({
      char: 'd',
      default: false,
      description: messages.getMessage('debugMode'),
    }),
    websocket: Flags.string({
      description: messages.getMessage('websocket'),
    }),
    skipauth: Flags.boolean({
      description: 'Skip authentication check when a default username is required',
    }),
    'target-dev-hub': requiredHubFlagWithDeprecations,
  };

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;

  // List required plugins, their presence will be tested before running the command
  protected static requiresSfdxPlugins = ['sfdmu'];

  protected forceNew = false;

  /* jscpd:ignore-end */

  protected debugMode = false;
  protected agentMode = false;
  protected pool = false;
  protected configInfo: any;
  protected devHubAlias: string;
  protected scratchOrgAlias: string;
  // Value of --alias in normal creation. Takes precedence over SCRATCH_ORG_ALIAS and the saved alias.
  protected requestedAlias: string | undefined;
  protected scratchOrgDuration: number;
  protected userEmail: string;

  protected gitBranch: string;
  protected projectScratchDef: any;
  protected scratchOrgInfo: any;
  protected scratchOrgUsername: string;
  protected scratchOrgPassword: string;
  protected scratchOrgSfdxAuthUrl: string | null;
  protected authFileJson: any;
  protected projectName: string;
  protected scratchOrgFromPool: any;
  protected poolOrgInit: PoolOrgInitInfo | undefined;
  protected snapshot: ScratchSnapshot | null = null;
  // The config the snapshot was built with, read before the signup
  protected snapshotConfig: any = null;

  public async run(): Promise<AnyJson> {
    if (hasCreateOnlyFlag(this.argv)) {
      return this.createOnly();
    }
    const { flags } = await this.parse(ScratchCreate);
    // A flags directory is expanded only after hooks run. Never fall through to normal creation.
    if (flags['create-only'] || flags.async || (flags.resume
      ? !flags.alias || flags.pool || flags.forcenew || !/^2SR[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(flags['job-id'] ?? '')
      : flags['job-id'] !== undefined)) {
      throw new SfError(t('scratchCreateOnlyInvalid'));
    }
    // Same rule for the hooks flag: a value that only came from a flags file arrived after the hooks ran.
    if (flags['skip-hardis-hooks'] && !hasSkipHardisHooksFlag(this.argv)) {
      throw new SfError(t('scratchSkipHardisHooksInvalid'));
    }
    if (flags.alias !== undefined) {
      if (flags.pool) {
        throw new SfError(t('scratchAliasWithPool'));
      }
      if (!isValidScratchOrgAlias(flags.alias)) {
        throw new SfError(t('scratchAliasInvalid'));
      }
      this.requestedAlias = flags.alias;
    }
    this.pool = flags.pool || false;
    this.debugMode = flags.debug || false;
    this.forceNew = flags.forcenew || false;
    this.agentMode = flags.agent === true;
    elapseStart(`Create and initialize scratch org`);
    await this.initConfig();
    // Without devHubAlias in the config, the Dev Hub the command resolved (--target-dev-hub, else the
    // default Dev Hub of sf): passing nothing made sf org create scratch fail on "undefined"
    this.devHubAlias = this.devHubAlias || flags['target-dev-hub']?.getUsername();
    await this.createScratchOrg(flags);
    try {
      await this.updateScratchOrgUser();
      // Pool fill: the steps flagged runAtPoolFill (all by default), so an org taken from the pool
      // is ready. Org taken from the pool: the steps left. New org: every step.
      // A pool org without orgInit was filled by an older sfdx-hardis, which only installed the
      // packages: it gets every step.
      const poolOrgInit: PoolOrgInitInfo | undefined = this.scratchOrgFromPool?.orgInit;
      if (this.scratchOrgFromPool && !poolOrgInit) {
        uxLog('action', this, c.cyan(t('orgInitPoolOrgFromOlderVersion')));
      }
      const initConfig = await this.stepsConfig();
      // A snapshot child installs the packages it lacks before its delta, which can depend on them, then gets the
      // delta before the other steps, so a permission set it adds exists when they assign it
      const snapshotPackageStepIds = this.snapshot ? selectSnapshotOrgInitStepIds(initConfig, 'child-packages') : [];
      if (snapshotPackageStepIds.length > 0) {
        await runOrgInitSteps({
          orgUsername: this.scratchOrgUsername,
          orgAlias: this.scratchOrgAlias,
          orgType: 'scratch',
          phase: 'all',
          stepIds: snapshotPackageStepIds,
          projectScratchDef: this.projectScratchDef,
          debugMode: this.debugMode,
          config: initConfig,
        });
      }
      // A named snapshot has no known commit: full deployment
      if (this.snapshot?.sha) {
        await deploySnapshotDelta(this.snapshot, initConfig, this.scratchOrgUsername, this, this.debugMode);
      } else if (this.snapshot) {
        await initOrgMetadatas(initConfig, this.scratchOrgUsername, this.scratchOrgAlias, this.projectScratchDef, this.debugMode, {
          scratch: true,
        });
      }
      const buildingSnapshotSource = process.env[SCRATCH_SNAPSHOT_DISABLED_ENV] === 'true';
      const stepResults = await runOrgInitSteps({
        orgUsername: this.scratchOrgUsername,
        orgAlias: this.scratchOrgAlias,
        orgType: 'scratch',
        phase: this.pool ? 'pool-fill' : this.scratchOrgFromPool && poolOrgInit ? 'after-pool-fetch' : 'all',
        stepIds: this.snapshot
          ? selectSnapshotOrgInitStepIds(initConfig, this.pool ? 'pool-fill' : 'child')
          : buildingSnapshotSource
            ? selectSnapshotOrgInitStepIds(this.configInfo, 'source')
            : undefined,
        projectScratchDef: this.projectScratchDef,
        debugMode: this.debugMode,
        config: initConfig,
      });
      if (this.pool) {
        // Stored with the org in the pool
        this.poolOrgInit = buildPoolOrgInit(stepResults, this.snapshot?.name || null, {
          commit: await getHeadCommit(),
          branch: (await getCurrentGitBranch()) || null,
        });
      }
      if (this.scratchOrgFromPool) {
        // The pool job deployed the sources of its own commit: deploy what changed since then
        if (poolOrgInit?.sourcesCommit) {
          await syncPoolOrgSources({
            orgUsername: this.scratchOrgUsername,
            orgAlias: this.scratchOrgAlias,
            fromCommit: poolOrgInit.sourcesCommit,
            fromBranch: poolOrgInit.sourcesBranch,
            config: this.configInfo,
            projectScratchDef: this.projectScratchDef,
            debugMode: this.debugMode,
          });
        }
        // A pull must only list the changes made from now on, not the whole project
        await resetSourceTracking(this.scratchOrgUsername);
      }
      if (this.snapshot) {
        // Same for a snapshot child: its tracking lists every component of the snapshot as a remote change
        await resetSourceTracking(this.scratchOrgUsername);
      }
    } catch (e) {
      elapseEnd(`Create and initialize scratch org`);
      uxLog("log", this, c.grey(t('error2') + (e as Error).message + '\n' + (e as Error).stack));
      if (isCI && this.scratchOrgFromPool) {
        this.scratchOrgFromPool.failures = this.scratchOrgFromPool.failures || [];
        this.scratchOrgFromPool.failures.push(JSON.stringify(e, null, 2));
        uxLog(
          "log",
          this,
          '[pool] ' +
          c.yellow('Put back scratch org in the scratch orgs pool. ') +
          c.grey({ result: this.scratchOrgFromPool })
        );
        await addScratchOrgToPool(this.scratchOrgFromPool, { position: 'first' });
      } else if (isCI && this.scratchOrgUsername && !flags.resume) {
        await execCommand(`sf org delete scratch --no-prompt --target-org ${this.scratchOrgUsername}`, this, {
          fail: false,
          output: true,
        });
        uxLog("error", this, c.red(t('deletedScratchOrgAsWeAreIn')));
      }
      throw e;
    }

    if (this.createdNewOrg) {
      if (await this.isolatedAliasOwner(this.scratchOrgAlias) !== this.scratchOrgUsername) {
        throw new SfError(t('scratchCreateOnlyCreated'));
      }
      const config = await Config.create(Config.getDefaultOptions(false));
      config.set('target-org', this.scratchOrgAlias);
      await config.write();
    }
    // Show password to user
    if (this.scratchOrgPassword) {
      uxLog(
        "action",
        this,
        c.cyan(
          `You can connect to your scratch using username ${c.green(this.scratchOrgUsername)} and password ${c.green(
            this.scratchOrgPassword
          )}`
        )
      );
    }
    elapseEnd(`Create and initialize scratch org`);
    // Return an object to be displayed with --json
    return {
      status: 0,
      scratchOrgAlias: this.scratchOrgAlias,
      scratchOrgInfo: this.scratchOrgInfo,
      scratchOrgUsername: this.scratchOrgUsername,
      scratchOrgPassword: this.scratchOrgPassword,
      scratchOrgSfdxAuthUrl: this.scratchOrgSfdxAuthUrl,
      authFileJson: this.authFileJson,
      orgInit: (this.poolOrgInit as any) ?? null,
      outputString: 'Created and initialized scratch org',
      ...scratchOrgIdentity(this.scratchOrgInfo),
    };
  }

  // Initialize configuration from .sfdx-hardis.yml + .gitbranch.sfdx-hardis.yml + .username.sfdx-hardis.yml
  public async initConfig() {
    this.configInfo = await getConfig('user');
    this.gitBranch = (await getCurrentGitBranch({ formatted: true })) || '';
    const newScratchName =
      os.userInfo().username +
      '-' +
      (this.gitBranch.split('/').pop() || '').slice(0, 15) +
      '_' +
      dateHelper().format('YYYYMMDD_hhmm');
    this.scratchOrgAlias =
      this.requestedAlias ||
      process.env.SCRATCH_ORG_ALIAS ||
      (!this.forceNew && this.pool == false ? this.configInfo.scratchOrgAlias : null) ||
      newScratchName;
    if (isCI && !this.scratchOrgAlias.startsWith('CI-')) {
      this.scratchOrgAlias = 'CI-' + this.scratchOrgAlias;
    }
    if (this.pool === true) {
      this.scratchOrgAlias = 'PO-' + Math.random().toString(36).substr(2, 2) + this.scratchOrgAlias;
    }
    // Verify that the user wants to resume scratch org creation. An alias passed with --alias is the user's choice:
    // its org is reused when it exists, and created otherwise, without asking.
    if (!isCI && !this.agentMode && !this.requestedAlias && this.scratchOrgAlias !== newScratchName && this.pool === false) {
      const checkRes = await prompts({
        type: 'confirm',
        name: 'value',
        message: c.cyanBright(
          t('aboutToReuseScratchOrgAreYouSure', { alias: c.green(this.scratchOrgAlias) }) +
          '\n' + c.grey(t('ifNotRunAgainHardisWorkNew'))
        ),
        default: false,
        description: t('confirmReuseExistingScratchOrg'),
      });
      if (checkRes.value === false) {
        process.exit(0);
      }
    }
    this.projectName = process.env.PROJECT_NAME || this.configInfo.projectName;
    this.devHubAlias = process.env.DEVHUB_ALIAS || this.configInfo.devHubAlias;

    this.scratchOrgDuration = process.env?.SCRATCH_ORG_DURATION
      ? process.env.SCRATCH_ORG_DURATION // Priority to global variable if defined
      : isCI && this.pool === false
        ? 1 // If CI and not during pool feed job, default is 1 day because the scratch will not be used after the job
        : this.configInfo?.scratchOrgDuration
          ? this.configInfo.scratchOrgDuration // Override default value in scratchOrgDuration
          : 30; // Default value: 30

    this.userEmail = process.env.USER_EMAIL || process.env.GITLAB_USER_EMAIL || this.configInfo.userEmail;

    // If not found, prompt user email and store it in user config file
    if (this.userEmail == null) {
      if (this.pool === true || this.agentMode) {
        throw new SfError(c.red('You need to define userEmail property in .sfdx-hardis.yml or set USER_EMAIL env var.'));
      }
      this.userEmail = await promptUserEmail();
    }
  }

  // Create a new scratch org or reuse existing one
  public async createScratchOrg(flags) {
    // Build project-scratch-def-branch-user.json
    uxLog("action", this, c.cyan(t('buildingCustomProjectScratchDefJson')));
    this.projectScratchDef = JSON.parse(fs.readFileSync('./config/project-scratch-def.json', 'utf-8'));
    this.projectScratchDef.orgName = this.scratchOrgAlias;
    this.projectScratchDef.adminEmail = this.userEmail;
    // Keep only first 15 and last 15 chars if scratch org alias is too long
    const aliasForUsername = this.scratchOrgAlias.length > 30 ? this.scratchOrgAlias.slice(0, 15) + this.scratchOrgAlias.slice(-15) : this.scratchOrgAlias;
    this.projectScratchDef.username = `${this.userEmail.split('@')[0].slice(0, 20)}@hardis-scratch-${aliasForUsername}.com`;
    const scratchOrgShape = await getScratchOrgShape(this.configInfo);
    if (scratchOrgShape) {
      this.projectScratchDef.sourceOrg = scratchOrgShape;
    }
    uxLog("log", this, c.grey(t('projectScratchDef') + JSON.stringify(this.projectScratchDef, null, 2)));
    const projectScratchDefLocal = `./config/user/project-scratch-def-${this.scratchOrgAlias}.json`;
    let definition = this.projectScratchDef;
    if (!flags.resume) {
      await fs.ensureDir(path.dirname(projectScratchDefLocal));
      await fs.writeFile(projectScratchDefLocal, JSON.stringify(definition, null, 2));
      WebSocketClient.sendReportFileMessage(projectScratchDefLocal, t('scratchOrgDefinition'), "report");
    }

    // Check current scratch org
    const orgListResult = flags.resume ? null : await execSfdxJson('sf org list', this);
    const hubOrgUsername = flags['target-dev-hub'].getUsername();
    const matchingScratchOrgs =
      orgListResult?.result?.scratchOrgs?.filter((org: any) => {
        return org.alias === this.scratchOrgAlias && org.status === 'Active' && org.devHubUsername === hubOrgUsername;
      }) || [];
    // Reuse existing scratch org
    if (matchingScratchOrgs?.length > 0 && !this.forceNew && this.pool == false) {
      this.scratchOrgInfo = matchingScratchOrgs[0];
      this.scratchOrgUsername = this.scratchOrgInfo.username;
      uxLog("action", this, c.cyan(t('reusingOrgWithUser', { scratchOrgAlias: c.green(this.scratchOrgAlias), scratchOrgUsername: c.green(this.scratchOrgUsername) })));
      return;
    }
    // After the reuse check: a reused scratch org was not created from a snapshot and gets the full initialization
    if (flags.resume) this.snapshot = await this.resolveSnapshot(flags);
    else await this.takeOrgSource(flags);
    // The steps of this job's own config first: on a pool fill the snapshot branch is this branch, and a step that
    // cannot run must fail the job here, not first drop the snapshot. An org taken from the pool runs no new step
    if (!this.scratchOrgFromPool) {
      await assertOrgInitStepsValid(this.configInfo, 'scratch');
    }
    await this.loadSnapshotConfig();
    if (this.snapshot) {
      const { scratchDef, droppedKeys } = buildSnapshotScratchDef(this.projectScratchDef, this.snapshot.name);
      uxLog("action", this, c.cyan(t('creatingScratchOrgFromSnapshot', { snapshot: c.green(this.snapshot.name), droppedKeys: droppedKeys.join(', ') || '-' })));
      definition = scratchDef;
      if (!flags.resume) await fs.writeFile(projectScratchDefLocal, JSON.stringify(definition, null, 2));
    }
    if (this.scratchOrgFromPool) {
      this.scratchOrgAlias = this.scratchOrgFromPool.scratchOrgAlias;
      this.scratchOrgInfo = this.scratchOrgFromPool.scratchOrgInfo;
      this.scratchOrgUsername = this.scratchOrgFromPool.scratchOrgUsername;
      this.scratchOrgPassword = this.scratchOrgFromPool.scratchOrgPassword;
      await setConfig('user', { scratchOrgAlias: this.scratchOrgAlias });
      uxLog(
        "log",
        this,
        '[pool] ' +
        c.cyan(
          `Fetched org ${c.green(this.scratchOrgAlias)} from pool with user ${c.green(this.scratchOrgUsername)}`
        )
      );
      if (!isCI) {
        uxLog(
          "action",
          this,
          c.cyan('Now opening org...') +
          ' ' +
          c.yellow('(The org is not ready to work in until this script is completed !)')
        );
        await openOrgInBrowser(this, { debug: this.debugMode });
        // Trigger a status refresh on VS Code WebSocket Client
        WebSocketClient.sendRefreshStatusMessage();
      }
      return;
    }

    // Checked only when a new org is requested: a reused org or one taken from the pool needs no
    // definition, and a mistake found now does not cost a scratch org
    await this.checkScratchOrgDefinition();

    // Create new scratch org
    uxLog("action", this, c.cyan(t('creatingNewScratchOrg')));
    const hub = flags['target-dev-hub'] && this.devHubAlias === flags['target-dev-hub'].getUsername()
      ? flags['target-dev-hub'] : await Org.create({ aliasOrUsername: this.devHubAlias });
    if (flags.resume && hub.getUsername() !== hubOrgUsername) throw new SfError(t('scratchCreateOnlyInvalid'));
    const runCreateCommand = async () => {
      try {
        const created = await this.signupAndWait(hub, this.scratchOrgAlias, definition, true, flags['job-id']);
        if (!created.username || created.authFields?.username !== created.username ||
          created.authFields.devHubUsername !== hub.getUsername()) throw new SfError(t('scratchCreateOnlyCreated'));
        return { status: 0, result: redactSignupResult(created), errorMessage: '' };
      } catch (error) {
        // Only a confirmed terminal rejection can trigger the snapshot fallback.
        if (flags.resume || !(error instanceof ScratchSignupRejected)) throw error;
        return { status: 1, result: null, errorMessage: error.message };
      }
    };
    let createResult = await runCreateCommand();
    // A resolved snapshot can be pruned or expire between its lookup and the signup: then create an empty scratch org
    if ((!createResult || createResult.status !== 0 || !createResult.result) && this.snapshot?.sha && isSnapshotSignupRetryable(createResult)) {
      const error = getSnapshotSignupError(createResult);
      uxLog("log", this, c.grey(String(createResult?.errorMessage ?? JSON.stringify(createResult))));
      uxLog("warning", this, c.yellow(error
        ? t('scratchSnapshotSignupRetry', { name: this.snapshot.name, error })
        : t('scratchSnapshotSignupRetryNoDetail', { name: this.snapshot.name })));
      this.snapshot = null;
      definition = this.projectScratchDef;
      await fs.writeFile(projectScratchDefLocal, JSON.stringify(this.projectScratchDef, null, 2));
      createResult = await runCreateCommand();
    }
    await clearCache('sf org list');
    if (!createResult || createResult.status !== 0 || !createResult.result) {
      uxLog("error", this, this.buildScratchCreateErrorMessage(createResult));
      throw new SfError('Scratch org creation failed');
    }
    this.scratchOrgInfo = createResult.result;
    this.createdNewOrg = true;
    this.scratchOrgUsername = this.scratchOrgInfo.username;
    await setConfig('user', {
      scratchOrgAlias: this.scratchOrgAlias,
      scratchOrgUsername: this.scratchOrgUsername,
    });
    // Generate password
    const passwordCommand = `sf org generate password --target-org ${this.scratchOrgUsername}`;
    const passwordResult = await execSfdxJson(passwordCommand, this, {
      fail: true,
      output: false,
      debug: this.debugMode,
    });
    this.scratchOrgPassword = passwordResult.result.password;
    await setConfig('user', {
      scratchOrgPassword: this.scratchOrgPassword,
    });
    // Trigger a status refresh on VS Code WebSocket Client
    WebSocketClient.sendRefreshStatusMessage();

    if (isCI || this.pool === true) {
      // Try to store sfdxAuthUrl for scratch org reuse during CI
      const displayOrgCommand = `sf org display -o ${this.scratchOrgAlias}`;
      const displayResult = await execSfdxJson(displayOrgCommand, this, {
        fail: true,
        output: false,
        debug: this.debugMode,
      });
      const authUrlFromCommand = await getOrgSfdxAuthUrl(this.scratchOrgAlias, { fail: false, debug: this.debugMode });
      if (authUrlFromCommand) {
        await setConfig('user', {
          scratchOrgSfdxAuthUrl: authUrlFromCommand,
        });
        this.scratchOrgSfdxAuthUrl = authUrlFromCommand;
        displayResult.result.sfdxAuthUrl = authUrlFromCommand;
      } else {
        // Fallback: read auth file directly via @salesforce/core
        try {
          const authInfo = await AuthInfo.create({ username: displayResult.result.username });
          this.scratchOrgSfdxAuthUrl = authInfo.getSfdxAuthUrl();
          displayResult.result.sfdxAuthUrl = this.scratchOrgSfdxAuthUrl;
          await setConfig('user', {
            scratchOrgSfdxAuthUrl: this.scratchOrgSfdxAuthUrl,
          });
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
        } catch (error) {
          uxLog(
            "warning",
            this,
            c.yellow(
              t('unableToFetchSfdxAuthUrlForScratch', { username: displayResult.result.username })
            )
          );
          this.scratchOrgSfdxAuthUrl = null;
        }
      }
      if (this.pool) {
        await setConfig('user', {
          authFileJson: displayResult,
        });
        this.authFileJson = displayResult;
      }
    }
    // Open scratch org for user (in CI and container mode, log the link instead)
    await openOrgInBrowser(this, { username: this.scratchOrgUsername, debug: this.debugMode });
    uxLog(
      "action",
      this,
      c.cyan(t('createdScratchOrgWithUser', { alias: c.green(this.scratchOrgAlias), username: c.green(this.scratchOrgUsername) }))
    );
  }

  // Salesforce CLI only warns on an invalid definition, and the org creation then fails far later
  public async checkScratchOrgDefinition() {
    const validation = validateScratchOrgDef(JSON.parse(fs.readFileSync(PROJECT_SCRATCH_DEF_FILE, 'utf-8')), {
      orgShape: await getScratchOrgShape(this.configInfo),
    });
    if (validation.errors.length > 0) {
      throw new SfError(
        t('scratchOrgDefInvalid', {
          file: PROJECT_SCRATCH_DEF_FILE,
          issues: validation.errors.map((issue) => `- ${issue}`).join('\n'),
        })
      );
    }
    if (validation.warnings.length > 0) {
      uxLog(
        "warning",
        this,
        c.yellow(
          t('scratchOrgDefWarnings', {
            file: PROJECT_SCRATCH_DEF_FILE,
            warnings: validation.warnings.map((warning) => `- ${warning}`).join('\n'),
          })
        )
      );
    }
  }

  public buildScratchCreateErrorMessage(createResult) {
    if (createResult.status === 0 && createResult.result) {
      return c.green('Scratch create OK');
    } else if (
      createResult.status === 1 &&
      createResult.errorMessage.includes('Socket timeout occurred while listening for results')
    ) {
      return c.red(
        `[sfdx-hardis] Error creating scratch org. ${c.bold(
          'This is probably a Salesforce error, try again manually or launch again CI job'
        )}\n${JSON.stringify(createResult, null, 2)}`
      );
    } else if (createResult.status === 1 && createResult.errorMessage.includes('LIMIT_EXCEEDED')) {
      return c.red(
        `[sfdx-hardis] Error creating scratch org. ${c.bold(
          'It seems you have no more scratch orgs available, go delete some in "Active Scratch Orgs" tab in the Dev Hub org'
        )}\n${JSON.stringify(createResult, null, 2)}`
      );
    }
    return c.red(
      `[sfdx-hardis] Error creating scratch org. Maybe try ${c.yellow(
        c.bold('sf hardis:scratch:create --forcenew')
      )} ?\n${JSON.stringify(createResult, null, 2)}`
    );
  }

  // Update scratch org user
  public async updateScratchOrgUser() {
    const config = await getConfig('user');
    // Update scratch org main user
    uxLog("action", this, c.cyan(t('updateFixScratchOrgUser') + this.scratchOrgUsername));
    const userQueryCommand = `sf data get record --sobject User --where "Username=${this.scratchOrgUsername}" --target-org ${this.scratchOrgAlias}`;
    const userQueryRes = await execSfdxJson(userQueryCommand, this, {
      fail: true,
      output: false,
      debug: this.debugMode,
    });
    let updatedUserValues = `LastName='SFDX-HARDIS' FirstName='Scratch Org'`;
    if (config.userEmail !== userQueryRes.result.CountryCode) {
      updatedUserValues += ` Email='${config.userEmail}'`;
    }
    // Fix country value is State & Country picklist activated
    if (
      (this.projectScratchDef.features || []).includes('StateAndCountryPicklist') &&
      userQueryRes.result.CountryCode == null
    ) {
      updatedUserValues += ` CountryCode='${config.defaultCountryCode || 'FR'}' Country='${config.defaultCountry || 'France'
        }'`;
    }
    if (
      (this.projectScratchDef.features || []).includes('MarketingUser') &&
      userQueryRes.result.UserPermissionsMarketingUser === false
    ) {
      // Make sure MarketingUser is checked on scratch org user if it is supposed to be
      updatedUserValues += ' UserPermissionsMarketingUser=true';
    }
    const userUpdateCommand = `sf data update record --sobject User --record-id ${userQueryRes.result.Id} --values "${updatedUserValues}" --target-org ${this.scratchOrgAlias}`;
    await execSfdxJson(userUpdateCommand, this, { fail: false, output: true, debug: this.debugMode });
  }

  protected async isolatedInputs(file: string) {
    const config = await ConfigAggregator.create();
    return {
      envAlias: process.env.SCRATCH_ORG_ALIAS,
      configuredHub: process.env.DEVHUB_ALIAS,
      project: await getConfig('project'),
      defaults: ['target-org', 'target-dev-hub'].map((key) => config.getPropertyValue<string>(key)),
      aliases: (await StateAggregator.getInstance()).aliases.getAll(),
      definition: JSON.parse(fs.readFileSync(file, 'utf8')),
    };
  }

  protected signup = scratchOrgCreate;
  protected resumeSignup = scratchOrgResume;
  protected scratchJobRoot?: string;
  private createdNewOrg = false;

  private submitSignup(hub: Org, alias: string, orgConfig: Record<string, unknown>, ordinary: boolean, minutes = 0) {
    return withSignupEnv(() => this.signup({
      hubOrg: hub, alias, orgConfig, setDefault: false, retry: 0,
      durationDays: ordinary ? Number(this.scratchOrgDuration) : 1, wait: Duration.minutes(minutes),
    }));
  }

  protected async signupAndWait(hub: Org, alias: string, orgConfig: Record<string, unknown>, ordinary: boolean, jobId?: string) {
    const waitMinutes = scratchOrgWaitMinutes();
    const duration = ordinary ? Number(this.scratchOrgDuration) : 1;
    if (!Number.isInteger(duration) || duration < 1 || duration > 30) throw new SfError(t('asyncScratchDuration'));
    const submit = (minutes: number) => this.submitSignup(hub, alias, orgConfig, ordinary, minutes);
    // Older hub adapters without an org identity cannot safely scope a resumable job.
    if (typeof hub.getOrgId !== 'function') {
      if (jobId !== undefined) throw new SfError(t('scratchCreateOnlyInvalid'));
      return submit(waitMinutes);
    }
    let result: Awaited<ReturnType<typeof scratchOrgCreate>> | undefined;
    let limited = false;
    try {
      const outcome = await asyncScratchCreate({
        waitMinutes, resume: jobId !== undefined, 'job-id': jobId,
        ordinary: ordinary ? {
          definition: orgConfig, duration, aliasOwner: () => this.isolatedAliasOwner(alias),
          setup: [this.pool, this.snapshot, this.snapshotConfig, this.configInfo, this.projectScratchDef, isCI, process.env[SCRATCH_SNAPSHOT_DISABLED_ENV]],
        } : undefined,
      }, hub, alias,
        async () => {
          try {
            return (await submit(0)).scratchOrgInfo?.Id ?? '';
          } catch (error) {
            limited = error instanceof Error && (error.name === 'LIMIT_EXCEEDED' || error.message.includes('LIMIT_EXCEEDED'));
            throw error;
          }
        },
        async (created) => { result = created; }, this.scratchJobRoot,
        (id, wait) => withSignupEnv(() => this.resumeSignup(id, wait)));
      if (!outcome.done) throw new SfError(`${t('asyncJobPending')} --resume --job-id ${outcome.id}`);
    } catch (error) {
      if (limited) throw new ScratchSignupRejected('LIMIT_EXCEEDED');
      throw error;
    }
    if (!result) throw new SfError(t('asyncScratchFailed'));
    return result;
  }

  protected async isolatedAliasOwner(alias: string) {
    return (await StateAggregator.getInstance()).aliases.getUsername(alias);
  }

  private async createOnly(): Promise<AnyJson> {
    let mode: ScratchMode;
    let hubOrg: Org;
    let alias: string;
    let orgConfig: Record<string, unknown>;
    let diagnostic = 'scratchCreateOnlyInvalid';
    // Hooks run before flag parsing, so the hooks opt-out must come from the command line too.
    if (!hasSkipHardisHooksFlag(this.argv)) {
      throw new SfError(t('scratchCreateOnlyNeedsSkipHooks'));
    }
    // The alias must come from the command line. SCRATCH_ORG_ALIAS alone does not satisfy create-only.
    const aliasValues = argvFlagValues(this.argv, ALIAS_FLAG_NAMES);
    if (aliasValues.length === 0) {
      throw new SfError(t('scratchCreateOnlyAliasRequired'));
    }
    const requestedAlias = aliasValues.length === 1 ? aliasValues[0] : undefined;
    try {
      if (!requestedAlias || requestedAlias.startsWith('-')) {
        throw new Error();
      }
      // Reject an implicit hub before the Salesforce flag parser can resolve the default. The username or an alias of
      // it, from --target-dev-hub, -v or the deprecated --targetdevhubusername.
      const hubValues = argvFlagValues(this.argv, DEV_HUB_FLAG_NAMES);
      const requested = hubValues.length === 1 ? hubValues[0] : undefined;
      if (!requested || requested.startsWith('-')) {
        throw new Error();
      }
      const { flags } = await this.parse(ScratchCreate);
      // A flags file cannot supply the alias: it must match the command line value.
      mode = { async: flags.async, resume: flags.resume, 'job-id': flags['job-id'] };
      if (flags.alias !== requestedAlias) {
        throw new Error();
      }
      hubOrg = flags['target-dev-hub'];
      const inputs = await this.isolatedInputs(PROJECT_SCRATCH_DEF_FILE);
      const { project, aliases } = inputs;
      diagnostic = 'scratchCreateOnlyHub';
      const hubUsername = hubOrg.getUsername();
      if (!flags['create-only'] || !hubOrg.isDevHubOrg() || resolveAliasUsername(aliases, requested) !== hubUsername ||
        [project.devHubAlias, inputs.configuredHub].some((name) => name &&
          (typeof name !== 'string' || resolveAliasUsername(aliases, name) !== hubUsername))) {
        throw new Error();
      }
      diagnostic = 'scratchCreateOnlyPolicy';
      if (project.poolConfig || project.useScratchOrgSnapshot || project.scratchOrgSnapshot ||
        (!project.orgInitSteps && (fs.existsSync(path.join('scripts', 'data', 'ScratchInit')) ||
          project.installedPackages?.some((pkg) => pkg.installOnScratchOrgs !== false))) ||
        [project.orgInitSteps, project.initPermissionSets, project.scratchOrgInitApexScripts, project.preCommands, project.postCommands]
          .some((value) => value != null && (!Array.isArray(value) || value.length > 0))) {
        throw new Error();
      }
      diagnostic = 'scratchCreateOnlyAlias';
      if (!isValidScratchOrgAlias(requestedAlias) || requestedAlias in aliases || inputs.defaults.includes(requestedAlias)) {
        throw new Error();
      }
      diagnostic = 'scratchCreateOnlyAliasConflict';
      if (inputs.envAlias && inputs.envAlias !== requestedAlias) {
        throw new Error();
      }
      diagnostic = 'scratchCreateOnlyInvalid';
      alias = requestedAlias;
      orgConfig = inputs.definition;
      const validation = validateScratchOrgDef(orgConfig);
      if (validation.errors.length || validation.warnings.length || !orgConfig.edition ||
        Object.keys(orgConfig).some((key) => ['snapshot', 'sourceOrg'].some((name) => name.toLowerCase() === key.toLowerCase()))) {
        throw new Error();
      }
    } catch (error) {
      throw createOnlyError(diagnostic, error);
    }

    let created = false;
    const verify = async (result: Awaited<ReturnType<typeof scratchOrgCreate>>): Promise<ScratchCreateResult> => {
      const signedUp = result.scratchOrgInfo?.Username ?? result.scratchOrgInfo?.SignupUsername;
      created = Boolean(signedUp && result.username === signedUp);
      if (!result.username || result.username !== signedUp || result.authFields?.username !== result.username ||
        result.authFields.devHubUsername !== hubOrg.getUsername() || await this.isolatedAliasOwner(alias) !== result.username) {
        throw new Error();
      }
      // Same keys as normal creation. Passwords and auth URLs are never generated here, and tokens are redacted.
      const scratchOrgInfo = redactSignupResult(result);
      return {
        status: 0,
        scratchOrgAlias: alias,
        scratchOrgInfo,
        scratchOrgUsername: result.username as string,
        scratchOrgPassword: null,
        scratchOrgSfdxAuthUrl: null,
        authFileJson: null,
        orgInit: null,
        outputString: 'Created scratch org in create-only mode, without initialization',
        ...scratchOrgIdentity(scratchOrgInfo),
      };
    };
    if (mode.async || mode.resume) {
      const outcome = await asyncScratchCreate(mode, hubOrg, alias,
        async () => (await this.submitSignup(hubOrg, alias, orgConfig, false)).scratchOrgInfo?.Id ?? '',
        async (result) => {
          const verified = await verify(result);
          return {
            scratchOrgAlias: alias,
            scratchOrgUsername: verified.scratchOrgUsername,
            ...scratchOrgIdentity(verified.scratchOrgInfo),
          };
        }, this.scratchJobRoot, (id, wait) => withSignupEnv(() => this.resumeSignup(id, wait)));
      this.log(`${outcome.id} ${outcome.status}`);
      if (outcome.done && 'success' in outcome && !outcome.success) process.exitCode = 1;
      return outcome;
    }
    try {
      return await verify(await this.signupAndWait(hubOrg, alias, orgConfig, false));
    } catch (error) {
      // Signup may already have succeeded. Never replay the request or delete an unverified org.
      throw createOnlyError(created ? 'scratchCreateOnlyCreated' : 'scratchCreateOnlyUncertain', error, true);
    }
  }

  // The pool first, then a snapshot when the pool has no org left. A pool fill takes the snapshot of its own branch,
  // not of a Pull Request target. The source org of a snapshot, which must start empty, takes neither
  protected async takeOrgSource(flags): Promise<void> {
    if (this.pool) {
      this.snapshot = await this.resolveSnapshot(flags, (await getCurrentGitBranch()) || '');
      return;
    }
    if (this.configInfo.poolConfig && process.env[SCRATCH_SNAPSHOT_DISABLED_ENV] !== 'true') {
      this.scratchOrgFromPool = await this.fetchFromPool(flags);
      if (this.scratchOrgFromPool) {
        return;
      }
    }
    this.snapshot = await this.resolveSnapshot(flags);
  }

  protected async fetchFromPool(flags): Promise<any> {
    return fetchScratchOrg({
      devHubConn: flags['target-dev-hub'].getConnection(),
      devHubUsername: flags['target-dev-hub'].getUsername(),
    });
  }

  // SCRATCH_ORG_SNAPSHOT names a snapshot (no known commit, so a full push), except on a pool fill.
  // Otherwise the newest usable snapshot of the branch snapshotBranch gives. Any failure falls back to an empty org.
  protected async resolveSnapshot(flags, branch?: string): Promise<ScratchSnapshot | null> {
    if (process.env[SCRATCH_SNAPSHOT_DISABLED_ENV] === 'true') {
      return null;
    }
    const snapshotName = getEnvVar('SCRATCH_ORG_SNAPSHOT');
    if (snapshotName && !this.pool) {
      return { name: snapshotName, sha: '' };
    }
    if (snapshotName) {
      uxLog("log", this, c.grey(t('scratchSnapshotEnvIgnoredOnPoolFill')));
    }
    try {
      const { snapshot, reason } = await resolveScratchSnapshot(flags['target-dev-hub'].getConnection(), await this.snapshotBranch(branch));
      if (!snapshot && reason) {
        uxLog("log", this, c.grey(t('scratchSnapshotNotUsed', { reason })));
      }
      return snapshot || null;
    } catch (e) {
      uxLog("warning", this, c.yellow(t('scratchSnapshotNotUsed', { reason: (e as Error).message })));
      return null;
    }
  }

  // An org from a snapshot is finished with the config it was built with. Read and checked before the signup: one
  // that cannot be read or has a step that cannot run drops the snapshot, and the org is created empty
  protected async loadSnapshotConfig(): Promise<void> {
    if (!this.snapshot?.branch) {
      return;
    }
    try {
      const config = await getConfigOfSnapshotBranch(this.snapshot.branch);
      // Only the steps this org runs: the snapshot already holds the result of the others
      const stepIds = [...selectSnapshotOrgInitStepIds(config, 'child-packages'), ...selectSnapshotOrgInitStepIds(config, this.pool ? 'pool-fill' : 'child')];
      await assertOrgInitStepsValid(config, 'scratch', stepIds);
      this.snapshotConfig = config;
    } catch (e) {
      uxLog("warning", this, c.yellow(t('scratchSnapshotNotUsed', { reason: (e as Error).message })));
      this.snapshot = null;
    }
  }

  // A signup retried without its snapshot, or a named one with no branch, keeps the config of this job
  protected async stepsConfig(): Promise<any> {
    return this.snapshot && this.snapshotConfig ? this.snapshotConfig : this.configInfo;
  }

  // The branch whose snapshot is looked up: the given one (pool fill); in CI, the Pull Request target (undefined);
  // outside CI (hardis:work:new), the major branch the User Story started from
  protected async snapshotBranch(branch?: string, ci = isCI): Promise<string | undefined> {
    return branch ?? (ci ? undefined : (await getScratchOrgMajorBranch(this.configInfo)) || '');
  }
}
