import { SfError } from '@salesforce/core';
import { t } from '../utils/i18n.js';
import { AzureBoardsProvider } from '../ticketProvider/azureBoardsProvider.js';
import type { ProviderConnectionStatus } from '../utils/providerCliAuthUtils.js';
import { ExternalTestProviderRoot } from './externalTestProviderRoot.js';
import { TestZeusExternalTestProvider } from './testZeusExternalTestProvider.js';
import { GenericExternalTestProvider } from './genericExternalTestProvider.js';
import { AzureDevopsExternalTestProvider } from './azureDevopsExternalTestProvider.js';
import { ServiceNowExternalTestProvider } from './serviceNowExternalTestProvider.js';
import { XrayExternalTestProvider } from './xrayExternalTestProvider.js';
import { EXTERNAL_TEST_PROVIDERS_KEY, ExternalTestGateField, ExternalTestProviderCapability, ExternalTestProviderDeclaration } from './utils/externalTestTypes.js';

export interface ExternalTestProviderDescriptor {
  /** What the `provider` property of a gate and of an externalTestProviders entry, --provider and `testCasesProvider` match on */
  key: string;
  label: string;
  /** tests: external tests (gates). test-cases: hardis:ticket:test-cases:upsert */
  capabilities: ExternalTestProviderCapability[];
  /** The provider reads its organization and project from the git remote */
  readsGitRemote?: boolean;
  /** `config`: the project config. `declaration`: the entry of externalTestProviders (its non-secret settings) */
  build: (config: any, declaration: ExternalTestProviderDeclaration) => ExternalTestProviderRoot;
}

/** Every test tool, one provider class per tool. A tool only appears where its capabilities allow. */
export const allExternalTestProviders: ExternalTestProviderDescriptor[] = [
  {
    key: TestZeusExternalTestProvider.providerKey,
    label: TestZeusExternalTestProvider.providerLabel,
    capabilities: ['tests'],
    build: (_config, declaration) => new TestZeusExternalTestProvider(declaration),
  },
  {
    key: GenericExternalTestProvider.providerKey,
    label: GenericExternalTestProvider.providerLabel,
    capabilities: ['tests'],
    build: (_config, declaration) => new GenericExternalTestProvider(declaration),
  },
  {
    key: AzureDevopsExternalTestProvider.providerKey,
    label: AzureDevopsExternalTestProvider.providerLabel,
    capabilities: ['tests', 'test-cases'],
    readsGitRemote: true,
    build: () => new AzureDevopsExternalTestProvider(),
  },
  {
    key: ServiceNowExternalTestProvider.providerKey,
    label: ServiceNowExternalTestProvider.providerLabel,
    capabilities: ['test-cases'],
    build: () => new ServiceNowExternalTestProvider(),
  },
  {
    key: XrayExternalTestProvider.providerKey,
    label: XrayExternalTestProvider.providerLabel,
    capabilities: ['tests', 'test-cases'],
    build: (config, declaration) => new XrayExternalTestProvider(config, declaration),
  },
];

/** What gates and externalTestProviders accept. */
export const EXTERNAL_TEST_PROVIDER_KEYS = _keysWith('tests');
/** What --provider and `testCasesProvider` of hardis:ticket:test-cases:upsert accept. */
export const TEST_CASE_PROVIDER_KEYS = _keysWith('test-cases');

/* ------------------------------------------------------------------------------------------ */
/* External tests                                                                             */
/* ------------------------------------------------------------------------------------------ */

export function isKnownExternalTestProvider(key: string | undefined): boolean {
  return _descriptorsWith('tests').some((descriptor) => descriptor.key === String(key || '').toLowerCase());
}

/**
 * The test tools the project declares in externalTestProviders (project config), unknown keys
 * included. Each one has an id, in lower case: the one it declares, else its provider key.
 */
export function getDeclaredExternalTestProviders(projectConfig: any): Array<ExternalTestProviderDeclaration & { id: string }> {
  const declared = projectConfig?.[EXTERNAL_TEST_PROVIDERS_KEY];
  if (!Array.isArray(declared)) {
    return [];
  }
  return declared
    .filter((entry) => entry && typeof entry === 'object' && String(entry.provider || '').trim() !== '')
    .map((entry) => {
      const provider = String(entry.provider).trim().toLowerCase();
      return { ...entry, provider, id: String(entry.id || '').trim().toLowerCase() || provider };
    });
}

/** The declaration of the test tool an external test names (its id), null when the project does not declare it. */
export function getExternalTestProviderDeclaration(id: string | undefined, projectConfig: any): (ExternalTestProviderDeclaration & { id: string }) | null {
  const normalizedId = String(id || '').trim().toLowerCase();
  return getDeclaredExternalTestProviders(projectConfig).find((declaration) => declaration.id === normalizedId) || null;
}

/** A gate may only use a test tool the project declares. */
export function isDeclaredExternalTestProvider(id: string | undefined, projectConfig: any): boolean {
  return getExternalTestProviderDeclaration(id, projectConfig) !== null;
}

/** Providers already built in this run, by id, so a gate list reuses one session per tool. */
const builtProviders = new Map<string, ExternalTestProviderRoot>();

/**
 * The provider of the test tool `id` names (a declared id, else a provider key), built once per run
 * from its declaration. Refuses a tool whose kind is unknown.
 */
export async function getExternalTestProvider(id: string, projectConfig: any): Promise<ExternalTestProviderRoot> {
  const normalizedId = String(id || '').trim().toLowerCase();
  const declaration = getExternalTestProviderDeclaration(normalizedId, projectConfig);
  const providerKey = declaration?.provider || normalizedId;
  const descriptor = _descriptorsWith('tests').find((candidate) => candidate.key === providerKey);
  if (!descriptor) {
    throw new SfError(t('externalTestProviderUnknown', { provider: providerKey, providers: EXTERNAL_TEST_PROVIDER_KEYS.join(', ') }));
  }
  if (!builtProviders.has(normalizedId)) {
    builtProviders.set(normalizedId, await _build(descriptor, projectConfig, declaration || undefined));
  }
  return builtProviders.get(normalizedId)!;
}

/** The fields of the editor of an external test of a tool, for each phase (null: not usable in that phase). */
export function describeExternalTestGateFields(provider: ExternalTestProviderRoot): {
  preDeploy: ExternalTestGateField[] | null;
  postDeploy: ExternalTestGateField[] | null;
} {
  return { preDeploy: provider.getGateFields('pre-deploy'), postDeploy: provider.getGateFields('post-deploy') };
}

/** Forget the providers built so far (tests, or a long-lived process between two runs). */
export function resetExternalTestProviders(): void {
  builtProviders.clear();
}

/**
 * Connection of every test tool the project declares, for hardis:project:connection:check. Nothing
 * when none is declared: a project without external tests is not a broken one.
 */
export async function checkExternalTestProviderConnections(projectConfig: any): Promise<ProviderConnectionStatus[]> {
  const statuses: ProviderConnectionStatus[] = [];
  for (const declaration of getDeclaredExternalTestProviders(projectConfig)) {
    if (!isKnownExternalTestProvider(declaration.provider)) {
      statuses.push({
        type: 'external-tests',
        provider: declaration.id,
        providerType: declaration.provider,
        label: declaration.id,
        connected: false,
        tokenSource: null,
        detail: t('externalTestProviderUnknownDeclared', { provider: declaration.provider, providers: EXTERNAL_TEST_PROVIDER_KEYS.join(', ') }),
      });
      continue;
    }
    const provider = await getExternalTestProvider(declaration.id, projectConfig);
    const connection = await provider.checkConnection();
    statuses.push({
      type: 'external-tests',
      provider: declaration.id,
      providerType: declaration.provider,
      label: provider.getLabel(),
      connected: connection.connected,
      tokenSource: connection.tokenSource,
      detail: connection.detail,
      // Names only, never values: what VS Code asks for and keeps in its secret storage
      credentialMethods: provider.getCredentialMethods(),
      gateFields: describeExternalTestGateFields(provider),
      credentialsUrl: provider.getCredentialsUrl(),
    });
  }
  return statuses;
}

/* ------------------------------------------------------------------------------------------ */
/* Test cases                                                                                 */
/* ------------------------------------------------------------------------------------------ */

/**
 * Build the test case provider of `key`, or every test case provider when no key is given. A
 * provider reading the git remote (Azure DevOps organization and project) reads it only when built.
 */
export async function buildTestCaseProviders(config: any, key?: string): Promise<Array<{ key: string; provider: ExternalTestProviderRoot }>> {
  const descriptors = _descriptorsWith('test-cases').filter((descriptor) => !key || descriptor.key === key.toLowerCase());
  const built: Array<{ key: string; provider: ExternalTestProviderRoot }> = [];
  for (const descriptor of descriptors) {
    built.push({ key: descriptor.key, provider: await _build(descriptor, config) });
  }
  return built;
}

/** Return the provider of `key`, refusing an unknown key or a provider whose test case settings are missing. */
export function selectTestCaseProvider(providers: Array<{ key: string; provider: ExternalTestProviderRoot }>, key: string): ExternalTestProviderRoot {
  const match = providers.find((descriptor) => descriptor.key === key.toLowerCase());
  if (!match) {
    throw new SfError(t('testCasesUnknownProvider', { provider: key, providers: TEST_CASE_PROVIDER_KEYS.join(', ') }));
  }
  if (!match.provider.testCasesActive) {
    throw new SfError(t('testCasesProviderNotConfigured', { label: match.provider.getLabel() }) + '\n' + describeTestCaseRequiredSettings([match]));
  }
  return match.provider;
}

/** Human readable list of what would have to be set for each provider to write test cases. */
export function describeTestCaseRequiredSettings(providers: Array<{ key: string; provider: ExternalTestProviderRoot }>): string {
  return providers.map(({ key, provider }) => `  - ${provider.getLabel()} (${key}): ${provider.getTestCaseRequiredEnvVars().join(', ')}`).join('\n');
}

/* ------------------------------------------------------------------------------------------ */
/* Private                                                                                    */
/* ------------------------------------------------------------------------------------------ */

function _keysWith(capability: ExternalTestProviderCapability): string[] {
  return _descriptorsWith(capability).map((descriptor) => descriptor.key);
}

function _descriptorsWith(capability: ExternalTestProviderCapability): ExternalTestProviderDescriptor[] {
  return allExternalTestProviders.filter((descriptor) => descriptor.capabilities.includes(capability));
}

/**
 * Build a provider with its declaration in externalTestProviders (the first one of its kind when
 * none is given), reading the git remote first when it needs it.
 */
async function _build(descriptor: ExternalTestProviderDescriptor, projectConfig: any, declaration?: ExternalTestProviderDeclaration): Promise<ExternalTestProviderRoot> {
  if (descriptor.readsGitRemote) {
    await AzureBoardsProvider.autoDetectFromGitRemote();
  }
  const resolved = declaration || getDeclaredExternalTestProviders(projectConfig).find((entry) => entry.provider === descriptor.key) || { provider: descriptor.key };
  return descriptor.build(projectConfig, resolved);
}
