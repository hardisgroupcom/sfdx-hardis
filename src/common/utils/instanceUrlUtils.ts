// Salesforce instance URLs: prompt, and short name of an org.
import c from 'chalk';
import { prompts } from './prompts.js';
import { t } from './i18n.js';

export async function promptInstanceUrl(
  orgTypes = ['login', 'test'],
  alias = 'default org',
  defaultOrgChoice: any = null
) {
  const customLoginUrlExample =
    orgTypes && orgTypes.length === 1 && orgTypes[0] === 'login'
      ? 'https://myclient.lightning.force.com/'
      : 'https://myclient--preprod.sandbox.lightning.force.com/';
  const allChoices = [
    {
      title: t('titleCustomLoginUrl'),
      description: t('descRecommendedOption', { example: customLoginUrlExample }),
      value: 'custom',
    },
    {
      title: t('titleSandboxScratchOrg'),
      description: t('descConnectSandboxOrScratch'),
      value: 'https://test.salesforce.com',
    },
    {
      title: t('titleOtherOrgType'),
      description: t('descConnectNonSandbox'),
      value: 'https://login.salesforce.com',
    },
  ];
  const choices = allChoices.filter((choice) => {
    if (choice.value === 'https://login.salesforce.com' && !orgTypes.includes('login')) {
      return false;
    }
    if (choice.value === 'https://test.salesforce.com' && !orgTypes.includes('test')) {
      return false;
    }
    return true;
  });
  if (defaultOrgChoice != null) {
    choices.unshift({
      title: `♻️ ${defaultOrgChoice.instanceUrl}`,
      description: t('descYourCurrentDefaultOrg'),
      value: defaultOrgChoice.instanceUrl,
    });
  }
  const orgTypeResponse = await prompts({
    type: 'select',
    name: 'value',
    message: c.cyanBright(t('whatIsTheBaseUrlOrDomain', { alias: alias || t('defaultOrg') })),
    description: t('descSelectOrgTypeOrUrl'),
    choices: choices,
    initial: 1,
  });
  // login.salesforce.com or test.salesforce.com
  const url = orgTypeResponse.value;
  if (url.startsWith('http')) {
    return url;
  }
  // Custom url to input
  const customUrlResponse = await prompts({
    type: 'text',
    name: 'value',
    message: c.cyanBright(t('pleaseInputTheBaseUrlOfThe')),
    description: t('copyPasteTheFullUrlOfYourCurrentlyOpenSalesforceOrg'),
    placeholder: t('exSalesforceOrgUrl'),
  });
  let urlCustom = (customUrlResponse?.value || "")
    .replace('.lightning.force.com', '.my.salesforce.com')
    .replace('.my.salesforce-setup.com', '.my.salesforce.com');
  // Remove everything after '.my.salesforce.com' if existing
  if (urlCustom.includes('.my.salesforce.com')) {
    urlCustom = urlCustom.substring(0, urlCustom.indexOf('.my.salesforce.com') + '.my.salesforce.com'.length);
  }
  if (!urlCustom.startsWith('https://')) {
    urlCustom = 'https://' + urlCustom;
  }
  if (!urlCustom.endsWith('.my.salesforce.com')) {
    urlCustom = urlCustom + '.my.salesforce.com';
  }
  return urlCustom;
}

// Build a stable slug from an org instance URL (used to name branch/auth configs from an org domain)
export function buildOrgSlugFromInstanceUrl(instanceUrl: string): string {
  // Only the host counts: an instance URL can end with a slash (or carry a path),
  // and a slash at the end of a git branch name makes git refuse it.
  // Not new URL(): it lowercases the host, which would rename existing branches.
  return (instanceUrl || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split(/[/?#]/)[0]
    .replace('.my.salesforce.com', '')
    .replace(/\./gm, '_')
    .replace(/--/gm, '__')
    .replace(/-/gm, '_');
}
