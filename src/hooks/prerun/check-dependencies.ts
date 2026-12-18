import { shouldSkipHardisHooks } from '../skipHardisHooks.js';
/* jscpd:ignore-start */
import { Hook } from '@oclif/core';
import { t } from '../../common/utils/i18n.js';
import type { SimpleGitUnsafeOptions } from '../../common/utils/simpleGitInstance.js';

export type HookGitConfigEntry = { key: string; value: string; unsafe?: SimpleGitUnsafeOptions };

// Fixed git config values the hook writes when they are missing (user.name and user.email are computed at run time).
// simple-git v4 guards mergetool.*.cmd and difftool.*.cmd: these fixed values are the only ones the hook lets through.
export const GIT_QUOTE_PATH_CONFIG: HookGitConfigEntry = { key: 'core.quotepath', value: 'false' };
export const GIT_MERGE_TOOL_CONFIG: HookGitConfigEntry[] = [
  { key: 'merge.tool', value: 'vscode' },
  { key: 'mergetool.vscode.cmd', value: 'code --wait $MERGED', unsafe: { allowUnsafeMergeDriver: true } },
];
export const GIT_DIFF_TOOL_CONFIG: HookGitConfigEntry[] = [
  { key: 'diff.tool', value: 'vscode' },
  { key: 'difftool.vscode.cmd', value: 'code --wait --diff $LOCAL $REMOTE', unsafe: { allowUnsafeDiffExternal: true } },
];

const hook: Hook<'prerun'> = async (options) => {
  if (shouldSkipHardisHooks(options)) {
    return;
  }
  // Skip hooks from other commands than hardis commands
  const commandId = options?.Command?.id || '';
  if (!commandId.startsWith('hardis')) {
    return;
  }
  if (
    commandId.startsWith('hardis:doc') ||
    commandId.startsWith('hardis:org:files') ||
    commandId.startsWith('hardis:org:data')
  ) {
    return;
  }

  // Dynamic imports in parallel to improve perfs
  const [
    os,
    { checkSfdxPlugin, git, uxLog, isCI, checkAppDependency, isGitRepo },
    { getConfig },
  ] = await Promise.all([
    import('os'),
    import('../../common/utils/index.js'),
    import('../../config/index.js'),
  ]);

  /* jscpd:ignore-end */
  // Check Git config and complete it if necessary (asynchronously so the script is not stopped)
  if (!isCI && isGitRepo()) {
    const { default: c } = await import('chalk');
    const tryAddGitConfig = async (key: string, value: string, unsafe?: SimpleGitUnsafeOptions) => {
      try {
        await git({ output: true, unsafe }).addConfig(key, value);
        return true;
      } catch (e: any) {
        uxLog("warning", this, c.yellow(t('couldNotSetGitConfig', { key, value, message: e.message })));
        return false;
      }
    };
    // Writes every entry, even after a failure, and tells if all of them were written
    const tryAddGitConfigs = async (entries: HookGitConfigEntry[]) => {
      let allOk = true;
      for (const entry of entries) {
        allOk = (await tryAddGitConfig(entry.key, entry.value, entry.unsafe)) && allOk;
      }
      return allOk;
    };
    git()
      .listConfig()
      .then(async (gitConfig) => {
        const allConfigs = gitConfig.all;
        // User
        if (allConfigs['user.name'] == null) {
          const username = os.userInfo().username;
          if (await tryAddGitConfig('user.name', username)) {
            uxLog("log", this, t('definedAsGitUserName', { username }));
          }
        }
        // Email
        if (allConfigs['user.email'] == null) {
          const config = await getConfig('user');
          const email = config.userEmail || 'default@cloudity.com';
          if (await tryAddGitConfig('user.email', email)) {
            uxLog("log", this, t('definedAsGitUserEmail', { email }));
          }
        }
        // Manage special characters in git file / folder names
        if (allConfigs['core.quotepath'] == null || allConfigs['core.quotepath'] == 'true') {
          if (await tryAddGitConfig(GIT_QUOTE_PATH_CONFIG.key, GIT_QUOTE_PATH_CONFIG.value)) {
            uxLog("log", this, t('definedFalseAsGitCoreQuotepath'));
          }
        }
        // Merge tool
        if (allConfigs['merge.tool'] == null) {
          if (await tryAddGitConfigs(GIT_MERGE_TOOL_CONFIG)) {
            uxLog("log", this, t('definedVsCodeAsGitMergeTool'));
          }
        }
        // Diff tool
        if (allConfigs['diff.tool'] == null) {
          if (await tryAddGitConfigs(GIT_DIFF_TOOL_CONFIG)) {
            uxLog("log", this, t('definedVsCodeAsGitDiffTool'));
          }
        }
      })
      .catch((e: any) => {
        uxLog("warning", this, c.yellow(t('couldNotSetGitConfig', { key: '*', value: '*', message: e.message })));
      });
  }

  // Check required sfdx-plugins to be installed
  const requiresSfdxPlugins = (options?.Command as any)?.requiresSfdxPlugins || [];
  for (const sfdxPluginName of requiresSfdxPlugins) {
    await checkSfdxPlugin(sfdxPluginName);
  }

  // Check required dependencies installed
  const requiresDependencies = (options?.Command as any).requiresDependencies || [];
  requiresDependencies.push('git');
  for (const appName of requiresDependencies) {
    await checkAppDependency(appName);
  }

  // Check if gitignore and forceignore are right

  if (!options.argv.includes('--json')) {
    await manageGitIgnoreForceIgnore(commandId);
  }
};

async function manageGitIgnoreForceIgnore(commandId: string) {
  // Dynamic imports to improve performances when other CLI commands are called
  const { isCI, isMonitoringJob, uxLog } = await import('../../common/utils/index.js');
  // Run this command only during a monitoring job, or a Release Manager local operation
  const isMon = await isMonitoringJob();
  if (
    !((isMon && commandId.includes('backup')) || commandId.startsWith("hardis:project:configure:auth") || commandId.startsWith("hardis:doc:mkdocs-to-salesforce") || commandId.startsWith("hardis:doc:project2markdown"))
  ) {
    return;
  }
  // Dynamic imports in parallel to improve performances when other CLI commands are called
  const [
    { default: c },
    { default: fs },
    { getConfig, setConfig },
    { prompts },
  ] = await Promise.all([
    import('chalk'),
    import('../../common/utils/fsUtils.js'),
    import('../../config/index.js'),
    import('../../common/utils/prompts.js'),
  ]);

  const config = await getConfig('user');
  // Manage .gitignore
  if (!config.skipUpdateGitIgnore === true) {
    const gitIgnoreFile = './.gitignore';
    if (fs.existsSync(gitIgnoreFile)) {
      const gitIgnore = await fs.readFile(gitIgnoreFile, 'utf-8');
      const gitIgnoreLines = gitIgnore
        .replace('\r\n', '\n')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      let updated = false;
      for (const gitIgnoreMandatoryLine of await getHardisGitRepoIgnoreContent(isMon)) {
        if (!gitIgnoreLines.includes(gitIgnoreMandatoryLine)) {
          gitIgnoreLines.push(gitIgnoreMandatoryLine);
          updated = true;
        }
      }
      // Remove duplicates
      const gitIgnoreLinesUnique = Array.from(new Set(gitIgnoreLines));
      // Propose user to apply updates
      if ((updated || gitIgnoreLines.length !== gitIgnoreLinesUnique.length) && !isCI) {
        const confirm = await prompts({
          type: 'select',
          name: 'value',
          initial: true,
          message: c.cyanBright(t('yourGitignoreIsDeprecatedDoYouAgree')),
          description: t('updatesGitignore'),
          choices: [
            { title: t('choiceYes'), value: 'true' },
            { title: t('choiceNo'), value: 'false' },
            { title: t('neverAskAgain'), value: 'never' },
          ],
        });
        if (confirm.value === 'true' || isCI) {
          await fs.writeFile(gitIgnoreFile, gitIgnoreLinesUnique.join('\n') + '\n', 'utf-8');
          uxLog("action", this, c.cyan('[sfdx-hardis] ' + t('updatedGitignoreFile')));
        }
        if (confirm.value === 'never') {
          await setConfig('project', { skipUpdateGitIgnore: true });
        }
      }
    }
  }

  // Manage .forceignore
  if (!config.skipUpdateForceIgnore === true) {
    const forceIgnoreFile = './.forceignore';
    if (fs.existsSync(forceIgnoreFile)) {
      const forceIgnore = await fs.readFile(forceIgnoreFile, 'utf-8');
      const forceIgnoreLines = forceIgnore
        .replace('\r\n', '\n')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      let updated = false;
      for (const forceIgnoreMandatoryLine of await getHardisForceIgnoreContent()) {
        if (!forceIgnoreLines.includes(forceIgnoreMandatoryLine)) {
          forceIgnoreLines.push(forceIgnoreMandatoryLine);
          updated = true;
        }
      }
      // Remove duplicates
      const forceIgnoreLinesUnique = Array.from(new Set(forceIgnoreLines));
      // Propose user to apply updates
      /* jscpd:ignore-start */
      if ((updated || forceIgnoreLines.length !== forceIgnoreLinesUnique.length) && !isCI) {
        const confirm = await prompts({
          type: 'select',
          name: 'value',
          initial: true,
          message: c.cyanBright(t('yourForceignoreIsDeprecatedDoYouAgree')),
          description: t('updatesForceIgnore'),
          choices: [
            { title: t('choiceYes'), value: 'true' },
            { title: t('choiceNo'), value: 'false' },
            { title: t('neverAskAgain'), value: 'never' },
          ],
        });
        /* jscpd:ignore-end */
        if (confirm.value === 'true' || isCI) {
          await fs.writeFile(forceIgnoreFile, forceIgnoreLinesUnique.join('\n') + '\n', 'utf-8');
          uxLog("action", this, c.cyan('[sfdx-hardis] ' + t('updatedForceignoreFile')));
        }
        if (confirm.value === 'never') {
          await setConfig('project', { skipUpdateForceIgnore: true });
        }
      }
    }
  }
}

async function getHardisGitRepoIgnoreContent(isMonitoring: boolean) {
  const gitIgnoreContent = [
    '.cache/',
    'config/user/',
    'hardis-report/',
    'tmp/',
    '**/__tests__/**',
    // Metadatas to be ignored
    '**/cleanDataServices/',
    '**/siteDotComSites/*.site',
    // SFDX Items to be ignored
    '**/data/**/source/**',
    '**/data/**/target/**',
    'force-app/main/default/appMenus/AppSwitcher.appMenu-meta.xml',
  ];
  if (isMonitoring) {
    gitIgnoreContent.push('site/');
  }
  return gitIgnoreContent;
}

async function getHardisForceIgnoreContent() {
  const forceIgnoreContent = [
    '**/appMenu/**',
    '**/appSwitcher/**',
    '**/appMenus/AppSwitcher.appMenu-meta.xml',

    '**/connectedApps/**',
    '**/certs/**',
    '**/profilePasswordPolicies/**',

    //"**/objectTranslations/**",
    // "**/profiles/**",
    // "**/settings/**",

    '**/jsconfig.json',
    '**/.eslintrc.json',

    '**/__tests__/**',
    '**SfdxHardisDeferSharingRecalc**',
  ];
  return forceIgnoreContent;
}

export default hook;
