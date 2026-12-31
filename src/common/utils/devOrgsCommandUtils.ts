import c from 'chalk';
import { SfError } from '@salesforce/core';
import { uxLog } from './index.js';
import { t } from './i18n.js';
import { prompts } from './prompts.js';
import { uxLogTableWithReport } from './filesUtils.js';
import {
  DEV_ORG_RESERVED_TAGS,
  DevOrgPerson,
  DevOrgSummary,
  DevOrgsSummary,
  formatDevOrgPerson,
  isValidDevOrgTag,
  normalizeDevOrgTag,
  parseDevOrgPerson,
} from './devOrgsRules.js';
import type { DevOrgSummaryWithLogin } from './devOrgsLoginUtils.js';

/** "Jane <jane@x.com>, john@y.com": throws on an entry that has no email */
export function parseDevOrgPersonList(value: string | null | undefined): DevOrgPerson[] {
  // "Name <email>" (a name may hold a comma, like "Doe, Jane") or a bare email, separated by
  // commas, semicolons or new lines
  const text = value || '';
  const pattern = /[^\s,;<>]+@[^\s,;<>]+(?![^<]*>)|[^;\n<>]*<[^<>\n]+>/g;
  const entries: string[] = [];
  let leftover = '';
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    leftover += text.slice(last, match.index);
    entries.push(match[0].replace(/^[\s,]+/, '').trim());
    last = (match.index || 0) + match[0].length;
  }
  leftover += text.slice(last);
  const stray = leftover.replace(/[\s,;]+/g, ' ').trim();
  if (stray !== '') {
    throw new SfError(t('devOrgInvalidPerson', { value: stray }));
  }
  return entries.filter((entry) => entry !== '').map((entry) => {
    const person = parseDevOrgPerson(entry);
    if (!person) {
      throw new SfError(t('devOrgInvalidPerson', { value: entry }));
    }
    return person;
  });
}

/** One person, or null for an empty value. Throws when the value has no email. */
export function parseDevOrgPersonFlag(value: string | null | undefined): DevOrgPerson | null {
  if (!value || value.trim() === '') {
    return null;
  }
  const person = parseDevOrgPerson(value);
  if (!person) {
    throw new SfError(t('devOrgInvalidPerson', { value }));
  }
  return person;
}

/** "agentforce, qa": comma-separated tags in lower case. Throws on a tag that cannot be one. */
export function parseDevOrgTagList(value: string | null | undefined): string[] {
  const tags = (value || '').split(',').map(normalizeDevOrgTag).filter((tag) => tag !== '');
  for (const tag of tags) {
    if (DEV_ORG_RESERVED_TAGS.includes(tag)) {
      throw new SfError(t('devOrgReservedTag', { tag }));
    }
    if (!isValidDevOrgTag(tag)) {
      throw new SfError(t('devOrgInvalidTag', { tag }));
    }
  }
  return [...new Set(tags)];
}

// A person that cannot be read asks the question again, with what was wrong, rather than
// failing the command
export async function promptDevOrgOwner(commandThis: any, initial: DevOrgPerson | null): Promise<DevOrgPerson | null> {
  let initialText = formatDevOrgPerson(initial);
  for (;;) {
    const response = await prompts({
      type: 'text',
      name: 'owner',
      message: c.cyanBright(t('devOrgOwnerPrompt')),
      description: t('devOrgOwnerPromptDescription'),
      placeholder: 'Ex: Jane Doe <jane.doe@example.com>',
      initial: initialText,
    });
    try {
      return parseDevOrgPersonFlag(response.owner) || initial;
    } catch (e) {
      uxLog("action", commandThis, c.yellow(t('devOrgPersonAskAgain', { message: (e as Error).message })));
      initialText = String(response.owner || '');
    }
  }
}

export async function promptDevOrgUsers(commandThis: any, initial: DevOrgPerson[]): Promise<DevOrgPerson[]> {
  let initialText = initial.map((person) => formatDevOrgPerson(person)).join(', ');
  for (;;) {
    const response = await prompts({
      type: 'text',
      name: 'users',
      message: c.cyanBright(t('devOrgUsersPrompt')),
      description: t('devOrgUsersPromptDescription'),
      placeholder: 'Ex: Jane Doe <jane.doe@example.com>, john.smith@example.com',
      initial: initialText,
    });
    try {
      return parseDevOrgPersonList(response.users);
    } catch (e) {
      uxLog("action", commandThis, c.yellow(t('devOrgPersonAskAgain', { message: (e as Error).message })));
      initialText = String(response.users || '');
    }
  }
}

/** The tags of the project to pick from, or free text when it defines none. A tag that cannot be one asks again */
export async function promptDevOrgTags(commandThis: any, name: string, initial: string[], allowedTags: string[]): Promise<string[]> {
  if (allowedTags.length > 0) {
    // A tag the org already has stays allowed, even when the project does not list it anymore
    const choices = [...new Set([...allowedTags, ...initial])];
    const response = await prompts({
      type: 'multiselect',
      name: 'tags',
      message: c.cyanBright(t('devOrgTagsPrompt', { name })),
      description: t('devOrgTagsPromptDescription'),
      choices: choices.map((tag) => ({ title: tag, value: tag })),
      initial,
    });
    return Array.isArray(response.tags) ? response.tags : initial;
  }
  let initialText = initial.join(', ');
  for (;;) {
    const response = await prompts({
      type: 'text',
      name: 'tags',
      message: c.cyanBright(t('devOrgTagsPrompt', { name })),
      description: t('devOrgTagsFreePromptDescription'),
      placeholder: 'Ex: agentforce, qa',
      initial: initialText,
    });
    try {
      return parseDevOrgTagList(response.tags);
    } catch (e) {
      uxLog("action", commandThis, c.yellow(t('devOrgPersonAskAgain', { message: (e as Error).message })));
      initialText = String(response.tags || '');
    }
  }
}

/** @param currentDefault name of the default org of the branch, when it is another org */
export async function promptDevOrgIsDefault(name: string, branch: string, isDefault: boolean, currentDefault: string | null): Promise<boolean> {
  const response = await prompts({
    type: 'confirm',
    name: 'isDefault',
    message: c.cyanBright(t('devOrgDefaultPrompt', { name, branch })),
    description: currentDefault
      ? t('devOrgDefaultPromptReplaces', { current: currentDefault })
      : t('devOrgDefaultPromptDescription'),
    initial: isDefault,
  });
  return response.isDefault === true;
}

export async function selectRegisteredDevOrg(orgs: DevOrgSummary[]): Promise<DevOrgSummary | null> {
  if (orgs.length === 0) {
    return null;
  }
  const response = await prompts({
    type: 'select',
    name: 'orgId',
    message: c.cyanBright(t('devOrgSelectToRemove')),
    description: t('devOrgSelectToRemoveDescription'),
    choices: orgs.map((org) => ({
      title: `${org.name} (${org.targetBranch})`,
      description: [org.owner?.name, org.instanceUrl].filter(Boolean).join(' - '),
      value: org.orgId,
    })),
  });
  return orgs.find((org) => org.orgId === response.orgId) || null;
}

export async function confirmDevOrgRemoval(org: DevOrgSummary): Promise<boolean> {
  const response = await prompts({
    type: 'confirm',
    name: 'value',
    message: c.cyanBright(t('devOrgConfirmRemove', { name: org.name })),
    description: t('devOrgConfirmRemoveDescription'),
    initial: false,
  });
  return response.value === true;
}

/** The orgs of the registry, as a table (with a report file when there are many) */
export async function logDevOrgsSummary(commandThis: any, summary: DevOrgsSummary, orgs: DevOrgSummaryWithLogin[]): Promise<void> {
  if (orgs.length > 0) {
    await uxLogTableWithReport(
      commandThis,
      orgs.map((org) => ({
        org: org.name,
        type: org.orgType,
        targetBranch: org.targetBranch,
        default: org.isDefault ? 'yes' : '',
        tags: org.tags.join(', '),
        owner: org.owner?.name || '',
        users: org.users.map((user) => user.name).join(', '),
        behind: org.behind ? `${org.behind.count}${org.behind.cutOff ? '+' : ''}` : '?',
        lastBackpromote: org.lastBackpromote ? org.lastBackpromote.date.slice(0, 10) : '',
        lastActivity: org.lastActivityAt.slice(0, 10),
        stale: org.stale ? 'yes' : '',
        connected: org.connected === null ? '' : org.connected ? 'yes' : 'no',
      })),
      ['org', 'type', 'targetBranch', 'default', 'tags', 'owner', 'users', 'behind', 'lastBackpromote', 'lastActivity', 'stale', 'connected'],
      { fileNamePrefix: 'dev-orgs', fileTitle: 'Development orgs' }
    );
  }
  for (const org of orgs.filter((candidate) => (candidate.behind?.count || 0) > 0)) {
    uxLog("log", commandThis, c.grey(t('devOrgBehindSummary', { name: org.name, count: org.behind!.count, branch: org.targetBranch, date: org.startDate.slice(0, 10) })));
  }
  if (summary.dashboardUrl) {
    uxLog("log", commandThis, c.grey(t('devOrgsDashboardUrl', { url: summary.dashboardUrl })));
  }
}
