import c from 'chalk';
import { AuthInfo, Org, SfError } from '@salesforce/core';
import { uxLog } from './index.js';
import { t } from './i18n.js';
import { isUsableAuthorization } from './authUtils.js';
import { DEV_ORGS_DOC_URL, DevOrgsRegistry, getCurrentGitUser, getDevOrgsStaleDays, isDevOrgsRegistryEnabled } from './devOrgsRegistry.js';
import {
  analyzeDevOrgComments,
  buildDevOrgsSummary,
  DEV_ORG_AUTO,
  DEV_ORG_NEW_OR_REUSE_SCRATCH,
  DEV_ORG_NEW_SCRATCH,
  DevOrgSummary,
  findReusableScratchOrgs,
  isSameDevOrgId,
  selectDevOrgs,
} from './devOrgsRules.js';

// The logins of this computer to the development orgs of the registry, and the org a User Story
// starts in when it is named by work:new --dev-org.

const LOGIN_TEST_TIMEOUT_MS = 20000;

export interface DevOrgLogin {
  // Null when nobody logged in to this org on this computer
  username: string | null;
  // Null when there is a login that was not tested
  connected: boolean | null;
}

export type DevOrgSummaryWithLogin = DevOrgSummary & DevOrgLogin;

/** The org work:new works in: a registered one, or a scratch org to create */
export type DevOrgChoice = { kind: 'registered'; name: string; username: string; instanceUrl: string } | { kind: 'newScratch' };

interface LocalAuthorization {
  username: string;
  orgId?: string;
  configs?: string[] | null;
  error?: string;
  isExpired?: boolean | string;
}

// What reads the logins of this computer, replaceable in tests
export interface DevOrgLoginRunners {
  listAuthorizations: () => Promise<LocalAuthorization[]>;
  testLogin: (username: string) => Promise<boolean>;
}

const DEFAULT_RUNNERS: DevOrgLoginRunners = { listAuthorizations: listLocalAuthorizations, testLogin };

/** Completes the orgs with their login on this computer, tested when checkConnection is true */
export async function addDevOrgLogins(orgs: DevOrgSummary[], checkConnection: boolean, runners: DevOrgLoginRunners = DEFAULT_RUNNERS): Promise<DevOrgSummaryWithLogin[]> {
  if (orgs.length === 0) {
    return [];
  }
  const authorizations = await runners.listAuthorizations();
  return Promise.all(orgs.map(async (org) => ({ ...org, ...(await findDevOrgLogin(org.orgId, authorizations, checkConnection, runners)) })));
}

/**
 * The org named by work:new --dev-org: "auto" (the default org of the target branch),
 * "new-scratch", "new-or-reuse-scratch", or a tag. Throws when no org, or more than one, matches,
 * and when this computer has no working login to it: never another org than the one asked for.
 */
export async function resolveDevOrgChoice(
  selector: string,
  targetBranch: string,
  commandThis: any,
  registry: DevOrgsRegistry | null = null,
  runners: DevOrgLoginRunners = DEFAULT_RUNNERS
): Promise<DevOrgChoice> {
  const value = selector.trim().toLowerCase();
  if (value === DEV_ORG_NEW_SCRATCH) {
    return { kind: 'newScratch' };
  }
  if (value === DEV_ORG_NEW_OR_REUSE_SCRATCH) {
    return findScratchToReuse(targetBranch, commandThis, registry, runners);
  }
  const loaded = await (await openRegistry(registry)).load(false, { onlyTrustedAuthors: true });
  const summary = buildDevOrgsSummary(loaded?.state || analyzeDevOrgComments([]), {
    enabled: true,
    dashboardUrl: null,
    currentUser: null,
    staleDays: await getDevOrgsStaleDays(),
  });
  const matching = selectDevOrgs(summary.orgs, { targetBranch, ...(value === DEV_ORG_AUTO ? { onlyDefault: true } : { tag: value }) });
  if (matching.length === 0) {
    const candidates = describeCandidates(selectDevOrgs(summary.orgs, { targetBranch }));
    throw new SfError(
      value === DEV_ORG_AUTO ? t('devOrgNoDefault', { branch: targetBranch, candidates }) : t('devOrgNoTagMatch', { branch: targetBranch, tag: value, candidates })
    );
  }
  if (matching.length > 1) {
    throw new SfError(t('devOrgSeveralTagMatches', { branch: targetBranch, tag: value, candidates: describeCandidates(matching) }));
  }
  const [org] = await addDevOrgLogins(matching, true, runners);
  if (!org.username || !org.connected) {
    throw new SfError(t('devOrgNotAuthenticated', { name: org.name, instanceUrl: org.instanceUrl }));
  }
  uxLog("log", commandThis, c.grey(t('devOrgSelected', { name: org.name, username: org.username })));
  return { kind: 'registered', name: org.name, username: org.username, instanceUrl: org.instanceUrl };
}

async function openRegistry(registry: DevOrgsRegistry | null): Promise<DevOrgsRegistry> {
  if (!(await isDevOrgsRegistryEnabled())) {
    throw new SfError(t('devOrgsRegistryDisabled'));
  }
  const opened = registry || (await DevOrgsRegistry.open());
  if (!opened) {
    throw new SfError(t('devOrgsNoGitProvider', { docUrl: DEV_ORGS_DOC_URL }));
  }
  return opened;
}

// A new scratch org is always a right answer: whatever prevents a reuse is only told
async function findScratchToReuse(targetBranch: string, commandThis: any, registry: DevOrgsRegistry | null, runners: DevOrgLoginRunners): Promise<DevOrgChoice> {
  try {
    const loaded = await (await openRegistry(registry)).load(false, { onlyTrustedAuthors: true });
    const candidates = loaded ? findReusableScratchOrgs(loaded.state, targetBranch, await getCurrentGitUser()) : [];
    const authorizations = candidates.length > 0 ? await runners.listAuthorizations() : [];
    for (const candidate of candidates) {
      const login = await findDevOrgLogin(candidate.orgId, authorizations, true, runners);
      if (login.username && login.connected) {
        uxLog("log", commandThis, c.grey(t('devOrgScratchReused', { name: candidate.name, username: login.username })));
        return { kind: 'registered', name: candidate.name, username: login.username, instanceUrl: candidate.instanceUrl };
      }
    }
    uxLog("log", commandThis, c.grey(t('devOrgNoScratchToReuse', { branch: targetBranch })));
  } catch (e) {
    uxLog("warning", commandThis, c.yellow((e as Error).message));
    uxLog("log", commandThis, c.grey(t('devOrgNoScratchToReuse', { branch: targetBranch })));
  }
  return { kind: 'newScratch' };
}

// The logins of an org, the default org of the project first, until one works
async function findDevOrgLogin(orgId: string, authorizations: LocalAuthorization[], checkConnection: boolean, runners: DevOrgLoginRunners): Promise<DevOrgLogin> {
  const rank = (auth: LocalAuthorization) => (isUsableAuthorization(auth) ? 0 : 2) + (auth.configs?.includes('target-org') ? 0 : 1);
  const logins = authorizations.filter((auth) => isSameDevOrgId(auth.orgId, orgId)).sort((a, b) => rank(a) - rank(b));
  if (logins.length === 0) {
    return { username: null, connected: false };
  }
  if (!checkConnection) {
    return { username: logins[0].username, connected: null };
  }
  for (const login of logins.filter(isUsableAuthorization)) {
    if (await runners.testLogin(login.username)) {
      return { username: login.username, connected: true };
    }
  }
  return { username: logins[0].username, connected: false };
}

async function listLocalAuthorizations(): Promise<LocalAuthorization[]> {
  try {
    return await AuthInfo.listAllAuthorizations();
  } catch {
    // No org was ever authenticated on this computer
    return [];
  }
}

// One request to the org, which renews an expired session. An org that does not answer is not
// connected: it must not block the command.
async function testLogin(username: string): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), LOGIN_TEST_TIMEOUT_MS);
  });
  const request = Org.create({ aliasOrUsername: username })
    .then((org) => org.refreshAuth())
    .then(() => true)
    .catch(() => false);
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function describeCandidates(orgs: DevOrgSummary[]): string {
  const names = orgs.map((org) => {
    const details = [...(org.isDefault ? [t('devOrgDefaultLabel')] : []), ...org.tags];
    return details.length > 0 ? `${org.name} (${details.join(', ')})` : org.name;
  });
  return names.length > 0 ? names.join(', ') : '-';
}
