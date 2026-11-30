import { SfError } from '@salesforce/core';
import { t } from '../utils/i18n.js';
import { AzureBoardsProvider } from '../ticketProvider/azureBoardsProvider.js';
import { TestRunProviderRoot } from './testRunProviderRoot.js';
import { TestZeusTestRunProvider } from './testZeusTestRunProvider.js';
import { GenericTestRunProvider } from './genericTestRunProvider.js';
import { XrayTestRunProvider } from './xrayTestRunProvider.js';
import { AzureTestPlansTestRunProvider } from './azureTestPlansTestRunProvider.js';

/**
 * Test run providers. `key` is what the `provider` property of a gate matches on.
 * `readsGitRemote`: the provider reads its organization and project from the git remote.
 */
export const allTestRunProviders: Array<{
  key: string;
  label: string;
  readsGitRemote?: boolean;
  build: (config: any) => TestRunProviderRoot;
}> = [
  { key: TestZeusTestRunProvider.providerKey, label: TestZeusTestRunProvider.providerLabel, build: () => new TestZeusTestRunProvider() },
  { key: GenericTestRunProvider.providerKey, label: GenericTestRunProvider.providerLabel, build: () => new GenericTestRunProvider() },
  { key: XrayTestRunProvider.providerKey, label: XrayTestRunProvider.providerLabel, build: (config) => new XrayTestRunProvider(config) },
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

/** Providers already built in this run, so a gate list reuses one session per provider. */
const builtProviders = new Map<string, TestRunProviderRoot>();

/** The provider of `key`, built once per run. Refuses an unknown key. */
export async function getTestRunProvider(key: string, config: any): Promise<TestRunProviderRoot> {
  const normalizedKey = String(key || '').toLowerCase();
  const descriptor = allTestRunProviders.find((candidate) => candidate.key === normalizedKey);
  if (!descriptor) {
    throw new SfError(t('testRunProviderUnknown', { provider: key, providers: TEST_RUN_PROVIDER_KEYS.join(', ') }));
  }
  if (!builtProviders.has(normalizedKey)) {
    if (descriptor.readsGitRemote) {
      await AzureBoardsProvider.autoDetectFromGitRemote();
    }
    builtProviders.set(normalizedKey, descriptor.build(config));
  }
  return builtProviders.get(normalizedKey)!;
}

/** Forget the providers built so far (tests, or a long-lived process between two runs). */
export function resetTestRunProviders(): void {
  builtProviders.clear();
}
