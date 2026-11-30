import { SfError } from '@salesforce/core';
import { t } from '../utils/i18n.js';
import { AzureBoardsProvider } from '../ticketProvider/azureBoardsProvider.js';
import type { ProviderConnectionStatus } from '../utils/providerCliAuthUtils.js';
import { TestRunProviderRoot } from './testRunProviderRoot.js';
import { TestZeusTestRunProvider } from './testZeusTestRunProvider.js';
import { GenericTestRunProvider } from './genericTestRunProvider.js';
import { XrayTestRunProvider } from './xrayTestRunProvider.js';
import { AzureTestPlansTestRunProvider } from './azureTestPlansTestRunProvider.js';
import { TEST_RUN_PROVIDERS_KEY, TestRunProviderDeclaration } from './utils/testRunTypes.js';

/**
 * Test run providers. `key` is what the `provider` property of a gate and of a testRunProviders
 * entry matches on. `readsGitRemote`: the provider reads its organization and project from the git remote.
 * `build` receives the entry of testRunProviders (its non-secret settings) and the project config.
 */
export const allTestRunProviders: Array<{
  key: string;
  label: string;
  readsGitRemote?: boolean;
  build: (declaration: TestRunProviderDeclaration, config: any) => TestRunProviderRoot;
}> = [
  {
    key: TestZeusTestRunProvider.providerKey,
    label: TestZeusTestRunProvider.providerLabel,
    build: (declaration) => new TestZeusTestRunProvider(declaration),
  },
  { key: GenericTestRunProvider.providerKey, label: GenericTestRunProvider.providerLabel, build: () => new GenericTestRunProvider() },
  {
    key: XrayTestRunProvider.providerKey,
    label: XrayTestRunProvider.providerLabel,
    build: (declaration, config) => new XrayTestRunProvider(config, declaration),
  },
  {
    key: AzureTestPlansTestRunProvider.providerKey,
    label: AzureTestPlansTestRunProvider.providerLabel,
    readsGitRemote: true,
    build: () => new AzureTestPlansTestRunProvider(),
  },
];

export const TEST_RUN_PROVIDER_KEYS = allTestRunProviders.map((descriptor) => descriptor.key);

export function isKnownTestRunProvider(key: string | undefined): boolean {
  return allTestRunProviders.some((descriptor) => descriptor.key === String(key || '').toLowerCase());
}

/** The test tools the project declares in testRunProviders (project config), unknown keys included. */
export function getDeclaredTestRunProviders(projectConfig: any): TestRunProviderDeclaration[] {
  const declared = projectConfig?.[TEST_RUN_PROVIDERS_KEY];
  if (!Array.isArray(declared)) {
    return [];
  }
  return declared
    .filter((entry) => entry && typeof entry === 'object' && String(entry.provider || '').trim() !== '')
    .map((entry) => ({ ...entry, provider: String(entry.provider).trim().toLowerCase() }));
}

/** A gate may only use a test tool the project declares. */
export function isDeclaredTestRunProvider(key: string | undefined, projectConfig: any): boolean {
  const normalizedKey = String(key || '').toLowerCase();
  return getDeclaredTestRunProviders(projectConfig).some((declaration) => declaration.provider === normalizedKey);
}

/** Providers already built in this run, so a gate list reuses one session per provider. */
const builtProviders = new Map<string, TestRunProviderRoot>();

/** The provider of `key`, built once per run from its declaration. Refuses an unknown key. */
export async function getTestRunProvider(key: string, projectConfig: any): Promise<TestRunProviderRoot> {
  const normalizedKey = String(key || '').toLowerCase();
  const descriptor = allTestRunProviders.find((candidate) => candidate.key === normalizedKey);
  if (!descriptor) {
    throw new SfError(t('testRunProviderUnknown', { provider: key, providers: TEST_RUN_PROVIDER_KEYS.join(', ') }));
  }
  if (!builtProviders.has(normalizedKey)) {
    if (descriptor.readsGitRemote) {
      await AzureBoardsProvider.autoDetectFromGitRemote();
    }
    const declaration = getDeclaredTestRunProviders(projectConfig).find((entry) => entry.provider === normalizedKey) || { provider: normalizedKey };
    builtProviders.set(normalizedKey, descriptor.build(declaration, projectConfig));
  }
  return builtProviders.get(normalizedKey)!;
}

/** Forget the providers built so far (tests, or a long-lived process between two runs). */
export function resetTestRunProviders(): void {
  builtProviders.clear();
}

/**
 * Connection of every test tool the project declares, for hardis:project:connection:check. Nothing
 * when none is declared: a project without test run gates is not a broken one.
 */
export async function checkTestRunProviderConnections(projectConfig: any): Promise<ProviderConnectionStatus[]> {
  const statuses: ProviderConnectionStatus[] = [];
  for (const declaration of getDeclaredTestRunProviders(projectConfig)) {
    if (!isKnownTestRunProvider(declaration.provider)) {
      statuses.push({
        type: 'test-runs',
        provider: declaration.provider,
        label: declaration.provider,
        connected: false,
        tokenSource: null,
        detail: t('testRunProviderUnknownDeclared', { provider: declaration.provider, providers: TEST_RUN_PROVIDER_KEYS.join(', ') }),
      });
      continue;
    }
    const provider = await getTestRunProvider(declaration.provider, projectConfig);
    const connection = await provider.checkConnection();
    statuses.push({
      type: 'test-runs',
      provider: declaration.provider,
      label: provider.getLabel(),
      connected: connection.connected,
      tokenSource: connection.tokenSource,
      detail: connection.detail,
    });
  }
  return statuses;
}
