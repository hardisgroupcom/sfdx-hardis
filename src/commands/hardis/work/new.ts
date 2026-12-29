/* jscpd:ignore-start */
import { SfCommand, Flags, optionalHubFlagWithDeprecations, optionalOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import c from 'chalk';
import { MetadataUtils } from '../../../common/metadata-utils/index.js';
import {
  checkGitClean,
  createWorkBranchFromTarget,
  execCommand,
  getGitRepoUrl,
  isCI,
  uxLog,
  firstFreeWorkBranchName,
  workBranchExists,
} from '../../../common/utils/index.js';
import { buildAvailableTargetBranches, selectTargetBranch } from '../../../common/utils/gitUtils.js';
import { listMajorOrgs } from '../../../common/utils/orgConfigUtils.js';
import {
  makeSureOrgIsConnected,
  openOrgInBrowser,
  promptOrg,
} from '../../../common/utils/orgUtils.js';
import { prompts } from '../../../common/utils/prompts.js';
import { WebSocketClient } from '../../../common/websocketClient.js';
import { CONSTANTS, getConfig, setConfig } from '../../../config/index.js';
import SandboxCreate from '../org/create.js';
import ScratchCreate from '../scratch/create.js';
import { t } from '../../../common/utils/i18n.js';
import { runAuthHook } from '../../../common/utils/authUtils.js';
import { getCurrentGitUser, registerDevOrgUsage } from '../../../common/utils/devOrgsRegistry.js';
import { DevOrgChoice, resolveDevOrgChoice } from '../../../common/utils/devOrgsLoginUtils.js';
import { DEV_ORG_NEW_OR_REUSE_SCRATCH, DEV_ORG_NEW_SCRATCH, formatDevOrgPerson } from '../../../common/utils/devOrgsRules.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class NewTask extends SfCommand<any> {
  public static title = 'New User Story';

  public static description = `
## Command Behavior

**Assisted menu to start working on a Salesforce User Story, streamlining the setup of your development environment.**

[![](https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/new-user-story-2026.gif)](https://www.youtube.com/watch?v=58OPSy40nNA)

This command guides you through the process of preparing your local environment and a Salesforce org for a new development or configuration based User Story. It automates several steps, ensuring consistency and adherence to project standards.

Key features include:

- **Git Branch Management:** Creates a new Git branch with a formatted name based on your User Story details, based on the latest version of the target branch. The new branch is created from \`origin/<target>\` instead of checking out the target branch locally, so it works even when the target branch is already checked out in another git worktree. Branch naming conventions can be customized via the \`branchPrefixChoices\` property in \`.sfdx-hardis.yml\`. A new User Story never reuses an existing branch: if a branch with the same name already exists, locally or on the remote, the command says so and asks for another name (in \`--agent\` mode or in CI, where nobody can answer, it adds a number suffix instead: \`-2\`, \`-3\`...). When the remote cannot be reached, only the branches of the last fetch are checked, with a warning.

- **Org Provisioning & Initialization:** Facilitates the creation and initialization of either a scratch org or a source-tracked sandbox. The configuration for org initialization (e.g., package installation, source push, permission set assignments, Apex script execution, data loading) can be defined in \`config/.sfdx-hardis.yml\

- **Project-Specific Configuration:** Supports defining multiple target branches (\`availableTargetBranches\`) and projects (\`availableProjects\`) in \`.sfdx-hardis.yml\`, allowing for tailored User Stories workflows.

- **User Story Name Validation:** Enforces User Story name formatting using \`newTaskNameRegex\` and provides examples via \`newTaskNameRegexExample\`. The regex is applied to the name as you type it, so a pattern such as \`^MYPROJECT-[0-9]+ .*\` can require spaces. Once validated, the name is converted into a git-compatible branch name, where spaces and special characters become \`-\`.

- **Shared Development Sandboxes:** Accounts for scenarios with shared development sandboxes, adjusting prompts to prevent accidental overwrites.
- **Sandbox initialization:** The command never initializes a selected sandbox. Run [hardis:org:init](${CONSTANTS.DOC_URL_ROOT}/hardis/org/init/) to run the org initialization steps on it. A new scratch org, or one taken from the pool, gets them when it is created.

- **Development orgs list:** The selected or created org is registered in the [development orgs](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-dev-orgs/) list of the project: you become one of its users (its owner when it is new), with the User Story branch and its target branch. When the org is already registered for another target branch, a warning says so and the registered one stays. Without a git provider token, the command only says it could not register the org.
- **Default org:** The org you start the User Story in becomes the default org of the project folder (\`sf config set target-org\`), so [hardis:work:save](${CONSTANTS.DOC_URL_ROOT}/hardis/work/save/) and the other commands use it. Your other projects keep theirs, and so does another git worktree of the same project.
- **Developer sandbox metadata:** The metadata of an existing sandbox is not updated by this command. To bring into it what the team merged in the target branch, use [hardis:work:backpromote](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-backpromote/) (the Backpromote panel in VS Code).

- **Agent Mode (\`--agent\`):** Enables a fully non-interactive execution path for AI agents and automation. In this mode, all required decisions must be provided as flags and are validated at command start with explicit error messages listing missing inputs and available options.

### Agent Mode Invocation

Use \`--agent\` to disable all prompts. Typical usage:

\`sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --branch-prefix feature\`

Required in agent mode:

- \`--task-name\`
- \`--target-branch\`

Optional in agent mode:

- \`--branch-prefix\` (must be one of configured \`branchPrefixChoices\` values, usually \`feature\`, \`fix\`, or \`retrofit\`)
- \`--org-type\` (\`scratch\`, \`sandbox\`, \`currentOrg\` or \`noOrg\`: \`scratch\` and \`sandbox\` must be allowed by \`allowedOrgTypes\`)
- \`--dev-org\`: the org to work in, chosen by its role instead of its username. It cannot be used with \`--target-org\` or \`--org-type\`:
  - \`auto\`: the default org of the target branch in the [development orgs](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-dev-orgs/) list
  - \`new-scratch\`: a new scratch org, when \`allowedOrgTypes\` allows scratch orgs
  - \`new-or-reuse-scratch\`: one of your scratch orgs that is free, otherwise a new one. A scratch org is free when you own it, it targets the same branch, this computer is logged in to it, it has more than a day left, it has no tag and is not the default org, and the User Stories started in it (at least one) are all merged
  - any other value: the org of the target branch that has this tag

In \`--agent\` mode, the org type is the value of \`--org-type\`, otherwise the first value of \`allowedOrgTypes\`, otherwise \`currentOrg\`. A sandbox cannot be chosen or created without a prompt, so \`sandbox\` works in the \`--target-org\` org, like \`currentOrg\`: both need a target org, passed with \`--target-org\` or set as the default org (\`sf config set target-org\`). A step that would still need a prompt stops the command with an error instead of waiting for an answer.

The org of \`--dev-org\` is found before anything is created. The command stops when no org matches, when several orgs have the tag, or when this computer is not logged in to the org: it never works in another org instead. The default orgs and the tags are set with [hardis:project:dev-org:register](${CONSTANTS.DOC_URL_ROOT}/hardis/project/dev-org/register/).

Without \`--agent\`, \`--org-type\` skips the org type prompt, and \`--dev-org\` all the org prompts.

With \`--json\`, the result holds \`branch\`, \`targetBranch\` and \`org\` (\`username\` and \`instanceUrl\`, null without an org).

In \`--agent\` mode, the command also computes automatically:

- branch prefix: value provided by \`--branch-prefix\`, otherwise first configured branch prefix choice, fallback \`feature\`
- scratch mode: always create a new scratch org
- branch name: when a branch with the same name already exists, locally or on the remote, a number suffix (\`-2\`, \`-3\`...) is added, and a warning names the branch created

In \`--agent\` mode, the command intentionally skips:

- sandbox initialization
- updating default target branch in user config

In \`--agent\` mode, opening org in browser is optional via \`--open-org\`.

Advanced instructions are available in the [Create New User Story documentation](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-create-new-user-story/).

<details markdown="1">
<summary>Technical explanations</summary>

The command's logic orchestrates various underlying processes:

- **Git Operations:** Utilizes \`checkGitClean\` and \`createWorkBranchFromTarget\` to manage Git repository state and branches. \`createWorkBranchFromTarget\` fetches \`origin/<target>\` and creates the new branch from it (falling back to the local target ref), refuses a branch that already exists (\`workBranchExists\` checks the local branches and \`git ls-remote --heads origin\`, and drops a stale remote-tracking ref of a branch deleted on the remote), and fails with a clear message if it is checked out in another git worktree.
- **Interactive Prompts:** Leverages the \`prompts\` library to gather user input for User Story type, source types, and User Story names.
- **Configuration Management:** Reads and applies project-specific configurations from \`.sfdx-hardis.yml\` using \`getConfig\` and \`setConfig\
- **Org Initialization Utilities:** Calls a suite of utility functions for org setup, including \`makeSureOrgIsConnected\
- **Salesforce CLI Interaction:** Executes Salesforce CLI commands (e.g., \`sf config set target-org\`, \`sf org open\`) via \`execCommand\` and \`execSfdxJson\
- **Dynamic Org Selection:** Presents choices for scratch orgs or sandboxes based on project configuration and existing orgs, dynamically calling \`ScratchCreate.run\` or \`SandboxCreate.run\` as needed. A scratch org that a major branch deploys to is never offered for reuse.
- **WebSocket Communication:** Sends refresh status messages via \`WebSocketClient.sendRefreshStatusMessage()\` to update connected VS Code clients.
</details>

<!-- training-links:start -->

## Learn by doing

The free [Salesforce DevOps with sfdx-hardis](https://sfdx-hardis-training.cloudity.com) course runs this command, click by click, on an org of your own, in these labs:

- [Lab 1.3 - Start a User Story on its own Git branch](https://sfdx-hardis-training.cloudity.com/en/level-1-contributor-basics/1-3-start-a-user-story-on-a-git-branch/)
- [Lab 1.7 - Capstone: deliver a User Story on your own](https://sfdx-hardis-training.cloudity.com/en/level-1-contributor-basics/1-7-capstone-deliver-a-user-story-on-your-own/)
- [Lab 2.2 - Fix a deployment error caused by a missing dependency](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-2-fix-a-missing-dependency-deployment-error/)
- [Lab 2.9 - Capstone: deliver a User Story that has it all](https://sfdx-hardis-training.cloudity.com/en/level-2-contributor-advanced/2-9-capstone-deliver-a-user-story-that-has-it-all/)
- [Lab 3.1 - Configure the CI/CD pipeline up to production](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-1-configure-the-pipeline-up-to-production/)
- [Lab 3.7 - Production is broken: hotfix and retrofit](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-7-hotfix-and-retrofit/)
- [Lab 3.10 - Promote a subset with promotion branches](https://sfdx-hardis-training.cloudity.com/en/level-3-release-manager/3-10-promote-a-subset-with-promotion-branches/)

<!-- training-links:end -->
`;

  public static examples = [
    '$ sf hardis:work:new',
    '$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration',
    '$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --branch-prefix retrofit',
    '$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --org-type sandbox --target-org my-dev-sandbox',
    '$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --dev-org auto',
    '$ sf hardis:work:new --agent --task-name "MYPROJECT-123 My Story" --target-branch integration --dev-org new-or-reuse-scratch'
  ];

  // public static args = [{name: 'file'}];

  private static readonly ORG_TYPES = ['sandbox', 'scratch', 'currentOrg', 'noOrg'] as const;

  public static flags: any = {
    agent: Flags.boolean({
      default: false,
      description: 'Run in non-interactive mode for agents and automation',
    }),
    'task-name': Flags.string({
      description: 'Task name used in created branch name',
    }),
    'target-branch': Flags.string({
      description: 'Target branch to branch from',
    }),
    'branch-prefix': Flags.string({
      description: 'Branch prefix to use (must be in configured branchPrefixChoices, e.g. feature, fix, retrofit)',
    }),
    'org-type': Flags.string({
      description:
        'Type of org to work in, instead of the org type prompt. scratch and sandbox must be allowed by allowedOrgTypes, currentOrg needs a target org (--target-org or the default org). In --agent mode, sandbox works in that org',
      options: [...NewTask.ORG_TYPES],
    }),
    'dev-org': Flags.string({
      description:
        'Org to work in: auto (default org of the target branch in the development orgs list), new-scratch, new-or-reuse-scratch, or a tag of the development orgs list',
      exclusive: ['target-org', 'org-type'],
    }),
    'open-org': Flags.boolean({
      default: false,
      description: 'Open the selected org in browser',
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
    'target-dev-hub': optionalHubFlagWithDeprecations,
    'target-org': optionalOrgFlagWithDeprecations
  };

  // Set this to true if your command requires a project workspace; 'requiresProject' is false by default
  public static requiresProject = true;

  protected targetBranch: string;
  protected debugMode = false;
  protected agentMode = false;

  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    const { flags, metadata } = await this.parse(NewTask);
    this.debugMode = flags.debug || false;

    const config = await getConfig('project');
    this.agentMode = flags.agent === true;
    const hasTargetOrg = Boolean(flags['target-org']?.getUsername());
    const agentInputs = this.agentMode ? await this.validateAgentInputs(flags, config) : null;
    // Checked before anything is created, like --branch-prefix (validateAgentInputs covers --agent mode)
    const requestedOrgType = flags['org-type'];
    if (!this.agentMode && requestedOrgType) {
      const orgTypeError = this.checkRequestedOrgType(requestedOrgType, config, hasTargetOrg);
      if (orgTypeError) {
        throw new SfError(orgTypeError);
      }
    }

    uxLog("action", this, c.cyan(t('creatingNewUserStoryDevOrConfig')));
    if (!this.agentMode) {
      uxLog("log", this, c.grey(t('whenUnsurePressEnterToUseThe')));
    }

    // Make sure the git status is clean, to not delete uncommitted updates
    await checkGitClean({ allowStash: true });

    this.targetBranch = this.agentMode
      ? agentInputs.targetBranch
      : (flags['target-branch'] || await selectTargetBranch());
    // Found before anything is created (validateAgentInputs covers --agent mode)
    const devOrg: DevOrgChoice | null = this.agentMode
      ? agentInputs.devOrg
      : flags['dev-org'] !== undefined
        ? await this.resolveDevOrg(flags['dev-org'], this.targetBranch, config)
        : null;

    const defaultBranchPrefixChoices = [
      {
        title: t('choiceBranchFeature'),
        value: 'feature',
        description: t('branchPrefixFeatureDescription'),
      },
      {
        title: t('choiceBranchFix'),
        value: 'fix',
        description: t('branchPrefixFixDescription'),
      },
      {
        title: t('choiceBranchRetrofit'),
        value: 'retrofit',
        description: t('branchPrefixRetrofitDescription'),
      },
    ];
    const branchPrefixChoices = config.branchPrefixChoices || defaultBranchPrefixChoices;
    const availableBranchPrefixes = branchPrefixChoices.map((choice: any) => choice.value);
    const requestedBranchPrefix = flags['branch-prefix'];
    if (requestedBranchPrefix && !availableBranchPrefixes.includes(requestedBranchPrefix)) {
      throw new SfError(
        `branch-prefix="${requestedBranchPrefix}" is not an allowed branch prefix. Available: ${this.toOptionList(availableBranchPrefixes)}`
      );
    }

    // Select project if multiple projects are defined in availableProjects .sfdx-hardis.yml property
    let projectBranchPart = '';
    const availableProjects = config.availableProjects || [];
    if (!this.agentMode && availableProjects.length > 1) {
      const projectResponse = await prompts({
        type: 'select',
        name: 'project',
        message: c.cyanBright(t('pleaseSelectTheProjectYourUserStory')),
        description: t('chooseWhichProjectWorkItemBelongsTo'),
        placeholder: t('selectAProject'),
        choices: availableProjects.map((project: string) => {
          return {
            title: project.includes(',') ? project.split(',').join(' - ') : project,
            value: project.includes(',') ? project.split(',')[0] : project,
          };
        }),
      });
      projectBranchPart = projectResponse.project + '/';
    }

    // Request info to build branch name. ex features/config/MYTASK
    const response = this.agentMode
      ? { branch: agentInputs.branchPrefix }
      : requestedBranchPrefix
        ? { branch: requestedBranchPrefix }
        : await prompts([
          {
            type: 'select',
            name: 'branch',
            message: c.cyanBright(t('whatTypeOfUserStoryDoYou')),
            description: t('selectCategoryOfWorkForUserStory'),
            placeholder: t('selectUserStoryType'),
            initial: 0,
            choices: branchPrefixChoices,
          },
        ]);

    // Request task name.
    // newTaskNameRegex is always checked against the name as typed by the user: the normalization
    // into a git-compatible branch name (spaces become "-") happens only once the name is validated.
    let taskName: string;
    if (this.agentMode) {
      // Already validated against newTaskNameRegex in validateAgentInputs
      taskName = agentInputs.normalizedTaskName;
    } else if (flags['task-name']) {
      taskName = this.validateAndNormalizeTaskName(
        flags['task-name'],
        config.newTaskNameRegex || null,
        config.newTaskNameRegexExample || null
      );
    } else {
      // promptTaskName validates the typed name and returns it normalized
      taskName = await this.promptTaskName(config.newTaskNameRegex || null, config.newTaskNameRegexExample || null);
    }

    // Create the new branch from the latest version of the target branch.
    // We branch from origin/<target> instead of checking out <target>, so this works even
    // when the target branch is checked out in another git worktree.
    // A new User Story never reuses an existing branch: an old branch with the same name would
    // carry its commits into the new Pull Request. The user picks another name instead, and when
    // nobody can be asked (CI, --agent) a number suffix makes the name free.
    let branchName = `${projectBranchPart}${response.branch || 'feature'}/${taskName}`;
    if (this.agentMode || isCI) {
      const freeBranchName = await firstFreeWorkBranchName(branchName);
      if (freeBranchName !== branchName) {
        uxLog("warning", this, c.yellow(t('workBranchAlreadyExistsUsingSuffix', { branch: branchName, newBranch: freeBranchName })));
        branchName = freeBranchName;
      }
    } else {
      while (await workBranchExists(branchName)) {
        uxLog("action", this, c.yellow(t('workBranchAlreadyExistsChooseAnotherName', { branch: branchName })));
        taskName = await this.promptTaskName(config.newTaskNameRegex || null, config.newTaskNameRegexExample || null);
        branchName = `${projectBranchPart}${response.branch || 'feature'}/${taskName}`;
      }
    }
    const repoUrl = await getGitRepoUrl();
    uxLog(
      "action",
      this,
      c.cyan(t('checkingOutLatestVersionOfBranch', { branch: c.bold(this.targetBranch), repoUrl }))
    );
    uxLog("action", this, c.cyan(t('creatingNewBranch', { branchName: c.green(branchName) })));
    await createWorkBranchFromTarget(branchName, this.targetBranch, { refuseExisting: true });
    // Update config if necessary
    if (config.developmentBranch !== this.targetBranch && (config.availableTargetBranches || null) == null) {
      let shouldUpdateDefaultTargetBranch = false;
      if (this.agentMode) {
        shouldUpdateDefaultTargetBranch = false;
      } else {
        const updateDefaultBranchRes = await prompts({
          type: 'confirm',
          name: 'value',
          message: c.cyanBright(t('doYouWantToUpdateDefaultTargetBranch', { branch: c.green(this.targetBranch) })),
          description: t('setAsDefaultTargetForFutureWorkItems'),
          default: false,
        });
        shouldUpdateDefaultTargetBranch = updateDefaultBranchRes.value === true;
      }
      if (shouldUpdateDefaultTargetBranch) {
        await setConfig('user', { developmentBranch: this.targetBranch });
      }
    }
    // Update local user config files to store the target of the just created branch
    const currentUserConfig = await getConfig('user');
    const localStorageBranchTargets = currentUserConfig.localStorageBranchTargets || {};
    localStorageBranchTargets[branchName] = this.targetBranch;
    await setConfig('user', { localStorageBranchTargets: localStorageBranchTargets });

    // Get allowed work org types from config if possible
    const allowedOrgTypes = this.readAllowedOrgTypes(config);
    let selectedOrgType = allowedOrgTypes.length == 1 ? allowedOrgTypes[0] : null;
    // If necessary, Prompt if you want to use a scratch org or a tracked sandbox org, or no org
    const selectableOrgTypes = this.listSelectableOrgTypes(config, hasTargetOrg);
    const orgTypeChoices: any[] = [];
    if (selectableOrgTypes.includes('sandbox')) {
      orgTypeChoices.push({
        title: t('choiceSandboxOrgWithSourceTracking'),
        value: 'sandbox',
        description: t('workInDeveloperSandboxDescription'),
      });
    }
    if (selectableOrgTypes.includes('scratch')) {
      orgTypeChoices.push({
        title: t('choiceScratchOrg'),
        value: 'scratch',
        description: t('scratchOrgsConfiguredCreateOrReuse'),
      });
    }
    if (selectableOrgTypes.includes('currentOrg')) {
      orgTypeChoices.push({
        title: `😎 Current org ${flags['target-org']?.getConnection().instanceUrl.replace("https://", "")}`,
        value: 'currentOrg',
        description: t('useYourDefaultOrgWithUsername', { username: flags['target-org']?.getUsername() }),
      });
    }
    orgTypeChoices.push({
      title: t('choiceHardcoreNoOrg'),
      value: 'noOrg',
      description: t('workWithXmlAndSfdxHardisConfigOnly'),
    });
    if (this.agentMode) {
      selectedOrgType = agentInputs.selectedOrgType;
    } else if (devOrg) {
      selectedOrgType = this.orgTypeOfDevOrg(devOrg);
    } else if (requestedOrgType) {
      selectedOrgType = requestedOrgType;
    } else {
      const orgTypeResponse = await prompts({
        type: 'select',
        name: 'value',
        message: c.cyanBright(t('whichSalesforceOrgDoYouWantToWorkIn')),
        description: t('chooseTypeOfSalesforceOrgForWork'),
        placeholder: t('selectOrgType'),
        initial: 0,
        choices: orgTypeChoices,
      });
      selectedOrgType = orgTypeResponse.value;
    }

    let selectedOrgInfo: { username?: string; instanceUrl?: string } | null = null;

    // Select or create org that user will work in
    if (selectedOrgType === 'scratch') {
      // scratch org
      selectedOrgInfo = devOrg ? await this.createScratchOrg() : await this.selectOrCreateScratchOrg(branchName, flags, agentInputs);
    } else if (selectedOrgType === 'sandbox' || selectedOrgType === 'currentOrg') {
      // source tracked sandbox, or any org named by --target-org or --dev-org
      const isAlreadyDefault = !devOrg && metadata?.flags?.['target-org']?.setFromDefault === true;
      selectedOrgInfo = await this.selectOrCreateSandbox(branchName, config, flags, selectedOrgType, agentInputs, devOrg, isAlreadyDefault);
    } else {
      uxLog("action", this, c.cyan(t('noOrgSelectedEnsureYouKnow')));
    }

    // The org joins the development orgs list, so its users know when to run a backpromote
    if (selectedOrgInfo?.username) {
      await registerDevOrgUsage({ username: selectedOrgInfo.username, targetBranch: this.targetBranch, featureBranch: branchName, commandThis: this });
    }

    uxLog("action", this, c.cyan(t('readyToWorkInBranch', { branchName: c.green(branchName) })));
    if (selectedOrgInfo?.username) {
      uxLog("log", this, c.cyan(t('useYourDefaultOrgWithUsername', { username: c.green(selectedOrgInfo.username) })));
    }
    if (selectedOrgInfo?.instanceUrl) {
      uxLog("log", this, c.cyan(t('yourCurrentOrgUrlIs', { url: c.green(selectedOrgInfo.instanceUrl) })));
    }
    // Return an object to be displayed with --json
    return {
      outputString: 'Created new User Story',
      branch: branchName,
      targetBranch: this.targetBranch,
      org: selectedOrgInfo?.username ? { username: selectedOrgInfo.username, instanceUrl: selectedOrgInfo.instanceUrl || null } : null,
    };
  }

  /**
   * The User Story name as it was given, checked against newTaskNameRegex and turned into a
   * branch name. The order is the whole point: normalizing first replaces every space with "-",
   * so a pattern like "^MYPROJECT-[0-9]+ .*" could never match a name anybody types.
   */
  private validateAndNormalizeTaskName(
    rawTaskName: string,
    validationRegex: string | null,
    taskNameExample: string | null
  ): string {
    this.validateTaskNameOrThrow(rawTaskName, validationRegex, taskNameExample);
    return this.normalizeTaskName(rawTaskName);
  }

  // The name is checked as typed by the user, before it is normalized into a branch name
  private validateTaskNameOrThrow(rawTaskName: string, validationRegex: string | null, taskNameExample: string | null): void {
    const effectiveTaskNameExample = taskNameExample || 'MYPROJECT-123 Update account status validation rule';
    if (validationRegex != null && !new RegExp(validationRegex).test(rawTaskName)) {
      throw new SfError(
        `task-name "${rawTaskName}" does not match required pattern (${validationRegex}). Example: ${effectiveTaskNameExample}`
      );
    }
  }

  private buildAgentUsageHelp(): string {
    return [
      'Agent mode usage:',
      '  --agent',
      '  --task-name <name>',
      '  --target-branch <branch>',
      '  --branch-prefix <prefix> (optional, must be in configured branchPrefixChoices)',
      '  --org-type <scratch|sandbox|currentOrg|noOrg> (optional, scratch and sandbox must be allowed by allowedOrgTypes)',
      '  --dev-org <auto|new-scratch|new-or-reuse-scratch|TAG> (optional, instead of --target-org and --org-type: default org of the target branch, scratch org, or org having this tag in the development orgs list)',
      '  --open-org (optional, opens org in browser when set)',
      '  branch-prefix in --agent mode: value from --branch-prefix, else first configured prefix, else feature',
      '  project is never used in --agent mode',
      '  org-type in --agent mode: value from --org-type, else first allowedOrgTypes value, else currentOrg',
      '  sandbox in --agent mode works in the target org (currentOrg, from --target-org or the default org): a sandbox cannot be chosen or created without a prompt',
      '  scratch mode is auto-selected in --agent mode: always new',
      'In --agent mode, sandbox init and updating default target branch are always skipped.',
    ].join('\n');
  }

  private computeAgentBranchPrefix(config: any): string {
    const defaultBranchPrefixChoices = [
      {
        title: t('choiceBranchFeature'),
        value: 'feature',
        description: t('branchPrefixFeatureDescription'),
      },
      {
        title: t('choiceBranchFix'),
        value: 'fix',
        description: t('branchPrefixFixDescription'),
      },
      {
        title: t('choiceBranchRetrofit'),
        value: 'retrofit',
        description: t('branchPrefixRetrofitDescription'),
      },
    ];
    const branchPrefixChoices = config.branchPrefixChoices || defaultBranchPrefixChoices;
    return branchPrefixChoices[0]?.value || 'feature';
  }

  private parseProjectValue(project: string): string {
    return project.includes(',') ? project.split(',')[0] : project;
  }

  private toOptionList(items: string[]): string {
    return items.length > 0 ? items.join(', ') : '(none)';
  }

  private throwAgentValidationError(missing: string[], availableOptions: string[]): never {
    const missingBlock = missing.length > 0 ? missing.map((m) => `- ${m}`).join('\n') : '- (none)';
    const optionsBlock = availableOptions.length > 0 ? availableOptions.map((o) => `- ${o}`).join('\n') : '- (none)';
    throw new SfError(
      `Invalid --agent invocation.\n\nMissing or invalid inputs:\n${missingBlock}\n\nAvailable options:\n${optionsBlock}\n\n${this.buildAgentUsageHelp()}`
    );
  }

  private normalizeTaskName(taskName: string): string {
    let normalizedTaskName = taskName.replace(/[^a-zA-Z0-9 -]|\s/g, '-');
    normalizedTaskName = normalizedTaskName.replace(/-+/g, '-');
    normalizedTaskName = normalizedTaskName.replace(/^-+|-+$/g, '');
    return normalizedTaskName;
  }

  private async validateAgentInputs(flags: any, config: any): Promise<any> {
    const missing: string[] = [];
    const available: string[] = [];

    const defaultBranchPrefixChoices = [
      {
        title: t('choiceBranchFeature'),
        value: 'feature',
        description: t('branchPrefixFeatureDescription'),
      },
      {
        title: t('choiceBranchFix'),
        value: 'fix',
        description: t('branchPrefixFixDescription'),
      },
      {
        title: t('choiceBranchRetrofit'),
        value: 'retrofit',
        description: t('branchPrefixRetrofitDescription'),
      },
    ];

    const branchPrefixChoices = config.branchPrefixChoices || defaultBranchPrefixChoices;
    const availableBranchPrefixes = branchPrefixChoices.map((choice: any) => choice.value);
    const requestedBranchPrefix = flags['branch-prefix'];
    let branchPrefix = this.computeAgentBranchPrefix(config);
    if (requestedBranchPrefix) {
      if (!availableBranchPrefixes.includes(requestedBranchPrefix)) {
        missing.push(
          `branch-prefix="${requestedBranchPrefix}" is not an allowed branch prefix. Available: ${this.toOptionList(availableBranchPrefixes)}`
        );
      } else {
        branchPrefix = requestedBranchPrefix;
      }
    }
    available.push(`branch-prefix: ${requestedBranchPrefix ? `selected ${branchPrefix}` : `auto-selected as ${branchPrefix}`} from ${this.toOptionList(availableBranchPrefixes)}`);

    const { branches: availableTargetBranches, display: availableTargetBranchesDisplay } = buildAvailableTargetBranches(config);
    available.push(`target-branch: ${this.toOptionList(availableTargetBranchesDisplay)}`);

    const availableProjects = (config.availableProjects || []).map((project: string) => this.parseProjectValue(project));
    if (availableProjects.length > 0) {
      available.push(`project: ignored in --agent mode. Configured values: ${this.toOptionList(availableProjects)}`);
    }

    const hasTargetOrg = Boolean(flags['target-org']?.getUsername());
    // An empty value is a mistake to report (an unset variable), not a missing flag
    const requestedDevOrg: string | null = flags['dev-org'] ?? null;
    const requestedOrgType = flags['org-type'] || null;
    // A missing --target-org for currentOrg is reported once, below, with the org type actually used
    if (requestedOrgType && requestedOrgType !== 'currentOrg') {
      const orgTypeError = this.checkRequestedOrgType(requestedOrgType, config, hasTargetOrg);
      if (orgTypeError) {
        missing.push(orgTypeError);
      }
    }
    let orgType = this.computeAgentOrgType(config, requestedOrgType);
    if (requestedDevOrg === null && !(NewTask.ORG_TYPES as readonly string[]).includes(orgType)) {
      missing.push(
        `allowedOrgTypes contains unknown org type "${orgType}". Known: ${this.toOptionList([...NewTask.ORG_TYPES])}. Pass --org-type or fix .sfdx-hardis.yml`
      );
    }
    available.push(
      requestedDevOrg !== null ? `dev-org: selected ${requestedDevOrg}` : `org-type: ${requestedOrgType ? `selected ${requestedOrgType}` : 'auto-selected'}, works in ${orgType}. Available: ${this.toOptionList(this.listSelectableOrgTypes(config, hasTargetOrg))}`
    );

    const taskNameRaw = flags['task-name'];
    if (!taskNameRaw) {
      missing.push('task-name is required with --agent');
    }
    let targetBranch = flags['target-branch'];
    if (!targetBranch) {
      if (availableTargetBranches.length === 1) {
        targetBranch = availableTargetBranches[0];
      } else {
        missing.push(`target-branch is required with --agent. Available: ${this.toOptionList(availableTargetBranchesDisplay)}`);
      }
    } else if (availableTargetBranches.length > 0 && !availableTargetBranches.includes(targetBranch)) {
      missing.push(
        `target-branch="${targetBranch}" is not an allowed target branch. Available: ${this.toOptionList(availableTargetBranchesDisplay)}`
      );
    } else if (availableTargetBranches.length === 0) {
      missing.push(
        `target-branch cannot be validated: configure availableTargetBranches or developmentBranch in .sfdx-hardis.yml`
      );
    }

    const taskNameExample = config.newTaskNameRegexExample || 'MYPROJECT-123 Update account status validation rule';
    const normalizedTaskName = this.normalizeTaskName(taskNameRaw || '');
    if (!normalizedTaskName) {
      missing.push('task-name produced an empty normalized value');
    }
    // newTaskNameRegex applies to the value passed by the caller, not to its normalized version
    if (config.newTaskNameRegex && taskNameRaw && !new RegExp(config.newTaskNameRegex).test(taskNameRaw)) {
      missing.push(
        `task-name "${taskNameRaw}" does not match newTaskNameRegex (${config.newTaskNameRegex}). Example: ${taskNameExample}`
      );
    }

    if (orgType === 'scratch' && requestedDevOrg === null) {
      available.push('scratch-mode: auto-selected as new');
    }
    available.push(`open-org: ${flags['open-org'] === true ? 'enabled' : 'disabled'}`);

    if (orgType === 'currentOrg' && !hasTargetOrg && requestedDevOrg === null) {
      missing.push('a target org is required: in --agent mode, org-type currentOrg and sandbox work in the target org. Pass --target-org or set a default org (sf config set target-org)');
    }

    // Looked for last: it calls the git provider and the org
    let devOrg: DevOrgChoice | null = null;
    if (requestedDevOrg !== null && missing.length === 0) {
      try {
        devOrg = await this.resolveDevOrg(requestedDevOrg, targetBranch, config);
        orgType = this.orgTypeOfDevOrg(devOrg);
      } catch (e) {
        missing.push((e as Error).message);
      }
    }

    if (missing.length > 0) {
      this.throwAgentValidationError(missing, available);
    }

    return {
      taskNameRaw,
      normalizedTaskName,
      branchPrefix,
      targetBranch,
      project: null,
      selectedOrgType: orgType,
      devOrg,
      scratchMode: 'new',
      scratchOrgUsername: null,
      sandboxOrgUsername: null,
      openOrg: flags['open-org'] === true,
      updateDefaultTargetBranch: false,
    };
  }

  // The org named by --dev-org. Throws when it cannot be used.
  private async resolveDevOrg(requestedDevOrg: string, targetBranch: string, config: any): Promise<DevOrgChoice> {
    if ([DEV_ORG_NEW_SCRATCH, DEV_ORG_NEW_OR_REUSE_SCRATCH].includes(requestedDevOrg.trim().toLowerCase())) {
      const orgTypeError = this.checkRequestedOrgType('scratch', config, false);
      if (orgTypeError) {
        throw new SfError(orgTypeError);
      }
    }
    const devOrg = await resolveDevOrgChoice(requestedDevOrg, targetBranch, this);
    if (devOrg.kind === 'newScratch' && this.agentMode) {
      await this.checkDevHubIsSelected();
    }
    return devOrg;
  }

  private orgTypeOfDevOrg(devOrg: DevOrgChoice): string {
    return devOrg.kind === 'newScratch' ? 'scratch' : 'currentOrg';
  }

  // Error message when --org-type is not one of the org types the prompt would offer, else null
  private checkRequestedOrgType(requestedOrgType: string, config: any, hasTargetOrg: boolean): string | null {
    const selectableOrgTypes = this.listSelectableOrgTypes(config, hasTargetOrg);
    if (selectableOrgTypes.includes(requestedOrgType)) {
      return null;
    }
    if (requestedOrgType === 'currentOrg') {
      return t('workNewOrgTypeNeedsTargetOrg');
    }
    return t('workNewOrgTypeNotAllowed', { orgType: requestedOrgType, available: this.toOptionList(selectableOrgTypes) });
  }

  // Returns the raw allowedOrgTypes value when it is not a known org type, so the caller can report it
  private computeAgentOrgType(config: any, requestedOrgType: string | null = null): string {
    const orgType = requestedOrgType || this.readAllowedOrgTypes(config)[0] || 'currentOrg';
    // A sandbox cannot be listed, chosen or created without a prompt: in --agent mode,
    // the developer sandbox is the --target-org org
    return orgType === 'sandbox' ? 'currentOrg' : orgType;
  }

  // The org types the org type prompt offers: sandbox and scratch when allowedOrgTypes allows them
  // (all of them when it is not set), currentOrg with a target org, noOrg always
  private listSelectableOrgTypes(config: any, hasTargetOrg: boolean): string[] {
    const allowedOrgTypes = this.readAllowedOrgTypes(config);
    return NewTask.ORG_TYPES.filter((orgType) => {
      if (orgType === 'sandbox' || orgType === 'scratch') {
        return allowedOrgTypes.length === 0 || allowedOrgTypes.includes(orgType);
      }
      return orgType === 'noOrg' || hasTargetOrg;
    });
  }

  private readAllowedOrgTypes(config: any): string[] {
    return Array.isArray(config?.allowedOrgTypes) ? config.allowedOrgTypes : [];
  }

  async promptTaskName(validationRegex: string | null, taskNameExample: string | null) {
    if (taskNameExample == null) {
      taskNameExample = 'MYPROJECT-123 Update account status validation rule';
    }
    this.ensureNotAgentMode('User Story name');
    const taskResponse = await prompts({
      type: 'text',
      name: 'taskName',
      message: c.cyanBright(t('whatIsNameOfNewUserStory')),
      description: t('enterDescriptiveNameForUserStoryBranch'),
      placeholder: `Ex: ${taskNameExample}`,
    });
    const rawTaskName = taskResponse.taskName || '';
    // Validate the name as typed by the user: normalizing it first would turn every space into "-",
    // so a regex like "^MYPROJECT-[0-9]+ .*" could never match
    if (validationRegex != null && !new RegExp(validationRegex).test(rawTaskName)) {
      uxLog(
        "action",
        this,
        c.cyan(t('userStoryNameDoesNotMatchPattern', { taskName: c.bold(rawTaskName), validationRegex: c.bold(validationRegex) }))
      );
      return this.promptTaskName(validationRegex, taskNameExample);
    }
    // Once validated, turn the name into a git-compatible branch name
    return this.normalizeTaskName(rawTaskName);
  }

  // Select/Create scratch org
  async selectOrCreateScratchOrg(branchName, flags, agentInputs: any = null): Promise<{ username?: string; instanceUrl?: string } | null> {
    if (agentInputs) {
      return this.createScratchOrg();
    }

    this.ensureNotAgentMode('Scratch org selection');
    const hubOrgUsername = flags['target-dev-hub']?.getUsername();
    // A scratch org a major branch deploys to is not a place to build a User Story in
    const majorOrgUsernames = (await listMajorOrgs()).map((majorOrg: any) => majorOrg.targetUsername).filter(Boolean);
    // Read fresh: a cached list still offers scratch orgs deleted since, and misses the new ones
    const scratchOrgList = (await MetadataUtils.listLocalOrgs('scratch', { devHubUsername: hubOrgUsername, useCache: false })).filter(
      (scratchOrg: any) => !majorOrgUsernames.includes(scratchOrg.username)
    );
    const currentOrg = await MetadataUtils.getCurrentOrg();

    const baseChoices = [
      {
        title: c.yellow(t('createNewScratchOrg')),
        value: 'newScratchOrg',
        description: t('generateNewScratchOrgReady'),
      },
    ];
    if (currentOrg) {
      baseChoices.push({
        title: c.yellow(t('reuseCurrentOrg')),
        value: currentOrg,
        description: t('reuseCurrentOrgBewareConflicts', { instanceUrl: currentOrg.instanceUrl }),
      });
    }
    const scratchResponse = await prompts({
      type: 'select',
      name: 'value',
      message: c.cyanBright(t('selectScratchOrgForBranch', { branchName: c.green(branchName) })),
      description: t('chooseCreateOrReuseScratchOrg'),
      placeholder: t('selectScratchOrgOption'),
      initial: 0,
      choices: [
        ...baseChoices,
        ...scratchOrgList.map((scratchOrg: any) => {
          return {
            title: t('reuseScratchOrgAlias', { alias: c.yellow(scratchOrg.alias) }),
            description: scratchOrg.instanceUrl,
            value: scratchOrg,
          };
        }),
      ],
    });
    if (scratchResponse.value === 'newScratchOrg') {
      return this.createScratchOrg();
    } else {
      uxLog(
        "action",
        this,
        c.cyan(
          `Selected scratch org ${c.green(scratchResponse.value.instanceUrl)} with user ${c.green(
            scratchResponse.value.username
          )}`
        )
      );
      await this.setDefaultOrg(scratchResponse.value.username, scratchResponse.value.instanceUrl);
      // Open selected org
      uxLog("action", this, c.cyan(t('openingScratchOrgInBrowser')));
      await openOrgInBrowser(this);
      // Trigger a status refresh on VS Code WebSocket Client
      WebSocketClient.sendRefreshStatusMessage();
      return {
        username: scratchResponse.value.username,
        instanceUrl: scratchResponse.value.instanceUrl,
      };
    }
    return null;
  }

  // A new scratch org becomes the default org of the project
  private async createScratchOrg(): Promise<{ username?: string; instanceUrl?: string } | null> {
    if (this.agentMode) {
      await this.checkDevHubIsSelected();
    }
    await this.forgetScratchOrg();
    if (!this.agentMode) {
      // Check if DevHub is connected
      await runAuthHook(this, {
        Command: this,
        devHub: true,
        scratch: false,
      });
    }
    const config = await getConfig();
    const createResult = await ScratchCreate.run(['--forcenew', '--targetdevhubusername', config.devHubAlias]);
    if (createResult == null) {
      throw new SfError('Unable to create scratch org');
    }
    const currentScratchOrg = await MetadataUtils.getCurrentOrg();
    return currentScratchOrg
      ? { username: currentScratchOrg.username, instanceUrl: currentScratchOrg.instanceUrl }
      : null;
  }

  // The Dev Hub cannot be chosen in --agent mode
  private async checkDevHubIsSelected(): Promise<void> {
    const config = await getConfig();
    if (!config.devHubAlias) {
      throw new SfError(
        'No DevHub is currently selected. Please authenticate and select a DevHub first (e.g. sf hardis:auth:login --devhub), then retry.'
      );
    }
  }

  // Remove scratch org info in user config
  private async forgetScratchOrg(): Promise<void> {
    await setConfig('user', {
      scratchOrgAlias: null,
      scratchOrgUsername: null,
    });
  }

  // The next commands of the User Story (save, backpromote...) use the default org
  private async setDefaultOrg(username: string, instanceUrl: string | undefined): Promise<void> {
    uxLog("action", this, c.cyan(t('settingAsDefaultOrg', { sandboxResponse: c.green(instanceUrl || username), sandboxResponse1: username })));
    await execCommand(`sf config set target-org=${username}`, this, {
      output: true,
      fail: true,
    });
  }

  // Select or create sandbox
  async selectOrCreateSandbox(
    branchName,
    config,
    flags,
    selectedOrgType: 'sandbox' | 'currentOrg',
    agentInputs: any = null,
    devOrg: DevOrgChoice | null = null,
    isAlreadyDefault = false
  ): Promise<{ username?: string; instanceUrl?: string } | null> {
    let openOrg = false;
    let orgUsername = '';
    let orgInstanceUrl: string | undefined;
    if (devOrg?.kind === 'registered') {
      // Its login was tested when it was found
      openOrg = true;
      orgUsername = devOrg.username;
      orgInstanceUrl = devOrg.instanceUrl;
      await this.forgetScratchOrg();
      await this.setDefaultOrg(orgUsername, orgInstanceUrl);
    } else if (selectedOrgType === 'currentOrg') {
      openOrg = true;
      const requestedUsername = flags['target-org'].getUsername();
      // An expired login is replaced by a new one, which can be another user of the org
      const connectedOrg = await makeSureOrgIsConnected(requestedUsername);
      orgUsername = connectedOrg?.username || requestedUsername;
      orgInstanceUrl = connectedOrg?.instanceUrl || flags['target-org'].getConnection()?.instanceUrl;
      if (!isAlreadyDefault || orgUsername !== requestedUsername) {
        await this.setDefaultOrg(orgUsername, orgInstanceUrl);
      }
    } else {
      const promptRes = await this.promptSandbox(flags, branchName);
      orgUsername = promptRes.orgUsername;
      orgInstanceUrl = promptRes.instanceUrl;
      openOrg = promptRes.openOrg;
    }

    // A sandbox is never initialized from here: its metadata comes from a backpromote, and
    // sf hardis:org:init runs the org initialization steps on demand
    if (!(config.sharedDevSandboxes === true)) {
      uxLog(
        "action",
        this,
        c.cyan(t('workNewBackpromoteHint', { branch: this.targetBranch, docUrl: `${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-backpromote/` }))
      );
    }
    // Open of if not already open
    if (openOrg === true) {
      let shouldOpenOrg = false;
      if (agentInputs) {
        shouldOpenOrg = agentInputs.openOrg === true;
      } else {
        this.ensureNotAgentMode('Opening the org');
        const openOrgRes = await prompts({
          type: 'confirm',
          name: 'value',
          message: c.cyanBright(t('doYouWantToOpenOrgIn', { orgUsername: c.green(orgUsername) })),
          description: t('openTheSandboxOrgInYourWebBrowser'),
          initial: true
        });
        shouldOpenOrg = openOrgRes.value === true;
      }

      if (shouldOpenOrg) {
        uxLog("action", this, c.cyan(t('openingOrg', { orgUsername: c.green(orgUsername) })));
        await openOrgInBrowser(this);
      }
    }

    // Trigger a status refresh on VS Code WebSocket Client
    WebSocketClient.sendRefreshStatusMessage();
    return {
      username: orgUsername || undefined,
      instanceUrl: orgInstanceUrl,
    };
  }

  private async promptSandbox(flags: any, branchName: any) {
    this.ensureNotAgentMode('Sandbox selection');
    const hubOrgUsername = flags['target-dev-hub']?.getUsername();
    const sandboxOrgList = await MetadataUtils.listLocalOrgs('devSandbox', { devHubUsername: hubOrgUsername });
    const defaultSandbox = sandboxOrgList.find((org: any) => {
      return org.username === flags['target-org']?.getUsername();
    });
    const sandboxResponse = await prompts({
      type: 'select',
      name: 'value',
      message: c.cyanBright(t('selectSandboxOrgToWorkInBranch', { branchName: c.green(branchName) })),
      description: t('chooseExistingSandboxOrConnectNew'),
      placeholder: t('selectSandbox'),
      default: defaultSandbox ? defaultSandbox : undefined,
      choices: [
        ...[
          {
            title: c.yellow('🌐 ' + t('connectToSandboxNotInList')),
            description: t('connectToSandboxNotInListDescription'),
            value: 'connectSandbox',
          },
          /* {
            title: c.yellow("Create new sandbox from another sandbox or production org (ALPHA -> UNSTABLE, DO NOT USE YET)"),
            value: "newSandbox",
          }, */
        ],
        ...sandboxOrgList.map((sandboxOrg: any) => {
          return {
            title: sandboxOrg.instanceUrl,
            description: `☁️ ${t('useSandboxOrg', { sandbox: c.yellow(sandboxOrg.username || sandboxOrg.alias) })}`,
            value: sandboxOrg,
          };
        }),
      ],
    });
    // Remove scratch org info in user config if necessary
    const config = await getConfig("user");
    if (config.scratchOrgAlias || config.scratchOrgUsername) {
      await this.forgetScratchOrg();
    }

    // Connect to a sandbox
    let orgUsername = '';
    let openOrg = false;
    let instanceUrl: string | undefined;
    if (sandboxResponse.value === 'connectSandbox') {
      const slctdOrg = await promptOrg(this, { setDefault: true, devSandbox: true });
      orgUsername = slctdOrg.username;
      instanceUrl = slctdOrg.instanceUrl;
    }

    // Create a new sandbox ( NOT WORKING YET, DO NOT USE)
    else if (sandboxResponse.value === 'newSandbox') {
      // The person who creates the sandbox for their User Story owns it: nothing more to ask
      const currentUser = await getCurrentGitUser();
      const createResult = await SandboxCreate.run([
        ...(currentUser ? ['--owner', formatDevOrgPerson(currentUser)] : []),
        '--target-branch',
        this.targetBranch,
      ]);
      if (createResult == null) {
        throw new SfError('Unable to create sandbox org');
      }
      orgUsername = (createResult as any).username;
      instanceUrl = (createResult as any).instanceUrl;
    }

    // Selected sandbox from list
    else {
      await makeSureOrgIsConnected(sandboxResponse.value);
      await this.setDefaultOrg(sandboxResponse.value.username, sandboxResponse.value.instanceUrl);
      orgUsername = sandboxResponse.value.username;
      instanceUrl = sandboxResponse.value.instanceUrl;
      openOrg = true;
    }
    return { orgUsername, instanceUrl, openOrg };
  }

  // Safety net: a step that would open a prompt stops an --agent run with a clear error instead
  private ensureNotAgentMode(step: string): void {
    if (this.agentMode) {
      this.throwAgentValidationError([`${step} needs an interactive prompt, which --agent mode never opens`], []);
    }
  }
}
