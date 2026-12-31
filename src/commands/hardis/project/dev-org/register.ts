/* jscpd:ignore-start */
import c from 'chalk';
import { SfCommand, Flags, optionalOrgFlagWithDeprecations } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import { AnyJson } from '@salesforce/ts-types';
import { CONSTANTS, getConfig } from '../../../../config/index.js';
import { isCI, uxLog } from '../../../../common/utils/index.js';
import { t } from '../../../../common/utils/i18n.js';
import { selectTargetBranch } from '../../../../common/utils/gitUtils.js';
import { promptOrg } from '../../../../common/utils/orgUtils.js';
import {
  parseDevOrgPersonFlag,
  parseDevOrgPersonList,
  parseDevOrgTagList,
  promptDevOrgIsDefault,
  promptDevOrgOwner,
  promptDevOrgTags,
  promptDevOrgUsers,
} from '../../../../common/utils/devOrgsCommandUtils.js';
import {
  DEV_ORGS_DOC_URL,
  DevOrgsRegistry,
  getCurrentGitUser,
  getDevOrgIdentity,
  getDevOrgsAllowedTags,
  isDevOrgsRegistryEnabled,
} from '../../../../common/utils/devOrgsRegistry.js';
import { DevOrgIdentity, devOrgDisplayName, findDevOrg, proposeDevOrgTagsAndDefault } from '../../../../common/utils/devOrgsRules.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('sfdx-hardis', 'org');

export default class DevOrgRegister extends SfCommand<any> {
  public static title = 'Register a development org';

  public static description = `
## Command Behavior

**Registers a developer sandbox or a scratch org in the development orgs list of the project, or changes its target branch, owner, users and tags, and makes it the default org of its target branch.**

The list lives in a "Development Orgs Dashboard" of the git provider (an issue, an Azure DevOps work item, or a dedicated Pull Request on Bitbucket). It tells the owner of each org when Pull Requests were merged into its target branch since its last [backpromote](${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-backpromote/). See [hardis:project:dev-org:list](${CONSTANTS.DOC_URL_ROOT}/hardis/project/dev-org/list/).

sfdx-hardis registers an org on its own when a developer starts a User Story in it ([hardis:work:new](${CONSTANTS.DOC_URL_ROOT}/hardis/work/new/)), saves it ([hardis:work:save](${CONSTANTS.DOC_URL_ROOT}/hardis/work/save/)), runs a backpromote, or creates a sandbox with [hardis:org:create](${CONSTANTS.DOC_URL_ROOT}/hardis/org/create/). This command is for the release manager who creates a sandbox and assigns it, or who fixes an entry:

- \`--target-org\` registers an org you are connected to. Without it, the command asks which one (the default org in agent mode and in CI);
- \`--org-id\` edits a registered org without connecting to it;
- \`--target-branch\` sets the only target branch of the org;
- \`--owner\` sets the owner, \`--users\` replaces the users, \`--add-user\` and \`--remove-user\` change them one at a time. A person is written \`Name <email>\`, or a bare email whose name is what comes before the @. In interactive mode, a person that cannot be read asks the question again;
- \`--default\` makes the org the default one of its target branch, for the whole team, in place of the previous one. \`--no-default\` takes it back. An org that moves to another target branch is not a default org anymore;
- \`--tags\` replaces the tags, \`--add-tag\` and \`--remove-tag\` change them. A tag is made of letters, digits, \`-\`, \`_\` and \`.\`, whatever the case. \`auto\`, \`new-scratch\` and \`new-or-reuse-scratch\` are reserved. When the project defines its tags in \`devOrgsTags\` (\`config/.sfdx-hardis.yml\`), any other tag is refused.

The default org and the tags are what a coding agent finds its org by: see \`--dev-org\` of [hardis:work:new](${CONSTANTS.DOC_URL_ROOT}/hardis/work/new/), and \`--default\` and \`--tag\` of [hardis:project:dev-org:list](${CONSTANTS.DOC_URL_ROOT}/hardis/project/dev-org/list/). Both are asked in interactive mode, unless their flags are used.

A production org, or the org of a major branch, is never registered. A sandbox registered under a new org id with the name of a registered one is a refreshed sandbox: it replaces the old entry, as a new sandbox. It only keeps the tags, and stays the default org when its target branch is the same.

Read more in the [Development orgs](${DEV_ORGS_DOC_URL}) documentation.

<details markdown="1">
<summary>Technical explanations</summary>

- The org is identified by its org id. Its name is the sandbox name read from its instance URL, or the alias of a scratch org.
- The new comment of the org is written before the old one is deleted: a delete that fails (a comment written by another account) loses nothing, the newest comment is the one that counts.
- The dashboard is created at the first registration. Its body is rebuilt from the comments at every write.
- Requires a git provider token (\`GITHUB_TOKEN\`, \`CI_SFDX_HARDIS_GITLAB_TOKEN\`, \`SYSTEM_ACCESSTOKEN\` or \`CI_SFDX_HARDIS_BITBUCKET_TOKEN\`).
- With \`--json\`, \`devOrg\` holds the registered entry, \`created\` says whether it is new and \`dashboardUrl\` links the dashboard.
</details>

### Agent Mode

Supports non-interactive execution with \`--agent\`:

\`\`\`sh
sf hardis:project:dev-org:register --agent --target-org my-dev-sandbox --target-branch integration --owner "Jane Doe <jane.doe@example.com>"
\`\`\`

In agent mode, nothing is asked: the target branch is \`--target-branch\`, else the registered one, else \`developmentBranch\`; the owner of a new entry is \`--owner\`, else the git user of the checkout; the users only change with \`--users\`, \`--add-user\` or \`--remove-user\`, the tags with \`--tags\`, \`--add-tag\` or \`--remove-tag\`.
`;

  public static examples = [
    '$ sf hardis:project:dev-org:register',
    '$ sf hardis:project:dev-org:register --target-org my-dev-sandbox --target-branch integration --owner "Jane Doe <jane.doe@example.com>"',
    '$ sf hardis:project:dev-org:register --org-id 00D000000000001AAA --add-user "John Smith <john.smith@example.com>"',
    '$ sf hardis:project:dev-org:register --org-id 00D000000000001AAA --default --add-tag agentforce',
    '$ sf hardis:project:dev-org:register --agent --target-org my-dev-sandbox --target-branch integration',
  ];

  public static flags: any = {
    'org-id': Flags.string({
      description: 'Org id of a registered org to edit, without connecting to it',
    }),
    'target-branch': Flags.string({
      description: 'The major branch the org targets',
    }),
    owner: Flags.string({
      description: 'Owner of the org: "Name <email>" or an email',
    }),
    users: Flags.string({
      description: 'Users of the org, comma-separated ("Name <email>" or emails). Replaces the current users',
    }),
    'add-user': Flags.string({
      description: 'Adds one user ("Name <email>" or an email)',
    }),
    'remove-user': Flags.string({
      description: 'Removes the user with this email',
    }),
    default: Flags.boolean({
      allowNo: true,
      description: 'Make the org the default one of its target branch, for the whole team (--no-default takes it back)',
    }),
    tags: Flags.string({
      description: 'Tags of the org, comma-separated, among devOrgsTags when the project defines it. Replaces the current tags',
    }),
    'add-tag': Flags.string({
      description: 'Adds a tag, or several comma-separated ones',
    }),
    'remove-tag': Flags.string({
      description: 'Removes a tag, or several comma-separated ones',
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
    'target-org': optionalOrgFlagWithDeprecations,
  };

  public static requiresProject = true;

  /* jscpd:ignore-end */

  public async run(): Promise<AnyJson> {
    const { flags } = await this.parse(DevOrgRegister);
    const interactive = flags.agent !== true && !isCI;
    let tags = flags.tags !== undefined ? parseDevOrgTagList(flags.tags) : null;
    const addTags = parseDevOrgTagList(flags['add-tag']);
    const removeTags = parseDevOrgTagList(flags['remove-tag']);
    if (!(await isDevOrgsRegistryEnabled())) {
      throw new SfError(t('devOrgsRegistryDisabled'));
    }
    const registry = await DevOrgsRegistry.open();
    if (!registry) {
      throw new SfError(t('devOrgsNoGitProvider', { docUrl: DEV_ORGS_DOC_URL }));
    }
    const loaded = await registry.load(false);
    let identity: DevOrgIdentity;
    if (flags['org-id']) {
      const registered = loaded ? findDevOrg(loaded.state, flags['org-id']) : null;
      if (!registered) {
        throw new SfError(t('devOrgNotFound', { orgId: flags['org-id'] }));
      }
      const data = registered.data;
      identity = { orgId: data.orgId, orgType: data.orgType, sandboxName: data.sandboxName, alias: data.alias, instanceUrl: data.instanceUrl, expirationDate: data.expirationDate };
    } else {
      let username = flags['target-org']?.getUsername();
      // Interactive without --target-org: ask which org, rather than registering the default one
      if (interactive && !this.argv.some((arg) => /^(--target-org|-o|--targetusername|-u)(=|$)/.test(arg))) {
        const selected = await promptOrg(this, {
          setDefault: false,
          devSandbox: false,
          promptMessage: t('devOrgSelectOrgToRegister'),
          defaultOrgUsername: username || null,
        });
        username = selected?.username || username;
      }
      if (!username) {
        throw new SfError(t('devOrgTargetOrgMissing'));
      }
      const found = await getDevOrgIdentity(username, null);
      if (!found) {
        throw new SfError(t('devOrgRegistrationRefused', { name: username }));
      }
      identity = found;
    }
    const existing = loaded ? findDevOrg(loaded.state, identity.orgId)?.data || null : null;
    const currentUser = await getCurrentGitUser();

    // Target branch: the flag, else a question, else what is registered, else the development branch
    let targetBranch: string | null = flags['target-branch'] || null;
    if (!targetBranch && interactive) {
      targetBranch = await selectTargetBranch({ message: t('devOrgTargetBranchPrompt', { name: identity.sandboxName }) });
    }
    if (!targetBranch && !existing) {
      targetBranch = (await getConfig('branch')).developmentBranch || null;
    }
    let owner = flags.owner !== undefined ? parseDevOrgPersonFlag(flags.owner) : undefined;
    let users = flags.users !== undefined ? parseDevOrgPersonList(flags.users) : null;
    if (interactive && flags.owner === undefined) {
      owner = await promptDevOrgOwner(this, existing?.owner || currentUser);
    }
    if (interactive && flags.users === undefined && !flags['add-user'] && !flags['remove-user']) {
      users = await promptDevOrgUsers(this, existing?.users || []);
    }
    const allowedTags = await getDevOrgsAllowedTags();
    let setDefault: boolean | undefined = flags.default;
    if (interactive) {
      const orgName = devOrgDisplayName(identity);
      const proposal = proposeDevOrgTagsAndDefault(loaded?.state || null, identity, targetBranch || existing?.targetBranch || '');
      if (tags === null && addTags.length === 0 && removeTags.length === 0) {
        tags = await promptDevOrgTags(this, orgName, proposal.tags, allowedTags);
      }
      if (setDefault === undefined && targetBranch) {
        const answer = await promptDevOrgIsDefault(orgName, targetBranch, proposal.isDefault, proposal.otherDefault);
        // The same answer as today changes nothing
        setDefault = answer === proposal.isDefault ? undefined : answer;
      }
    }
    uxLog("action", this, c.cyan(t('devOrgRegistering', { name: existing?.name || identity.sandboxName })));
    const result = await registry.register(
      {
        org: identity,
        targetBranch,
        setTargetBranch: targetBranch !== null,
        currentUser,
        addCurrentUser: false,
        owner,
        users,
        addUsers: flags['add-user'] ? [parseDevOrgPersonFlag(flags['add-user'])!] : [],
        removeUsers: flags['remove-user'] ? [flags['remove-user']] : [],
        setDefault,
        tags,
        addTags,
        removeTags,
        allowedTags,
        // Registering an org you are connected to is using it; editing an entry is not
        touchActivity: !flags['org-id'],
      },
      { fullCleanup: true }
    );
    if (result.changed) {
      uxLog("success", this, c.green(t('devOrgRegistered', { name: result.data.name, branch: result.data.targetBranch })));
    } else {
      uxLog("log", this, c.grey(t('devOrgUnchanged', { name: result.data.name })));
    }
    if (result.replacedDefault) {
      uxLog("log", this, c.grey(t('devOrgDefaultReplaced', { name: result.data.name, previous: result.replacedDefault, branch: result.data.targetBranch })));
    }
    if (registry.dashboardUrl()) {
      uxLog("log", this, c.grey(t('devOrgsDashboardUrl', { url: registry.dashboardUrl() })));
    }
    return { status: 0, outputString: `Registered ${result.data.name}`, devOrg: result.data as any, created: result.isNew, dashboardUrl: registry.dashboardUrl() };
  }
}
