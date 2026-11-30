/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import { ExternalTestProviderRoot, ExternalTestProviderNotSupported } from '../../../src/common/externalTestProvider/externalTestProviderRoot.js';
import type { TestCaseRef } from '../../../src/common/externalTestProvider/utils/testCaseTypes.js';
import { pushCases } from '../../../src/common/externalTestProvider/utils/testCaseUtils.js';
import {
  selectTestCaseProvider,
  buildTestCaseProviders,
  describeTestCaseRequiredSettings,
  allExternalTestProviders,
  EXTERNAL_TEST_PROVIDER_KEYS,
  TEST_CASE_PROVIDER_KEYS,
} from '../../../src/common/externalTestProvider/index.js';
import { AzureDevopsExternalTestProvider } from '../../../src/common/externalTestProvider/azureDevopsExternalTestProvider.js';
import { ServiceNowExternalTestProvider } from '../../../src/common/externalTestProvider/serviceNowExternalTestProvider.js';
import { XrayExternalTestProvider } from '../../../src/common/externalTestProvider/xrayExternalTestProvider.js';
import { GenericExternalTestProvider } from '../../../src/common/externalTestProvider/genericExternalTestProvider.js';
import { NormalizedTestCase } from '../../../src/common/utils/testNotebookUtils.js';

function makeCase(id = 'PROJ-123-F01'): NormalizedTestCase {
  return {
    id,
    ticket: 'PROJ-123',
    kind: 'functional',
    module: 'Quotes',
    priority: 1,
    title: `Case ${id}`,
    preconditions: 'An active account',
    steps: [{ action: 'Open the page', expected: 'The page is displayed' }],
    expected: 'The quote exists',
  };
}

class FakeProvider extends ExternalTestProviderRoot {
  public calls: string[] = [];
  public created: string[] = [];
  public updated: string[] = [];
  public linked: string[] = [];
  public existingKeys = new Set<string>();
  public failOn: string | null = null;
  public failFindOn: string | null = null;
  public failLinkOn: string | null = null;
  public failProbe = false;
  public failPrepare = false;

  public constructor(public label = 'Fake', active = true) {
    super();
    this.testCasesActive = active;
  }

  public getLabel(): string {
    return this.label;
  }

  public getTestCaseRequiredEnvVars(): string[] {
    return ['FAKE_URL', 'FAKE_TOKEN'];
  }

  public async checkTestCasePrerequisites(): Promise<void> {
    this.calls.push('checkPrerequisites');
    if (this.failProbe) {
      throw new Error(`${this.label} is unreachable`);
    }
  }

  public async prepareTestCases(cases: NormalizedTestCase[]): Promise<void> {
    this.calls.push(`prepare:${cases.length}`);
    if (this.failPrepare) {
      throw new Error('carrier PROJ-123 not found');
    }
  }

  public async findTestCaseByKey(key: string): Promise<TestCaseRef | null> {
    this.calls.push(`findByKey:${key}`);
    if (this.failFindOn === key) {
      throw new Error(`search failed for ${key}`);
    }
    return this.existingKeys.has(key) ? { id: 'existing-1', url: 'https://example.test/existing-1' } : null;
  }

  public async createTestCase(testCase: NormalizedTestCase): Promise<TestCaseRef> {
    this.calls.push(`create:${testCase.id}`);
    if (this.failOn === testCase.id) {
      throw new Error(`boom on ${testCase.id}`);
    }
    this.created.push(testCase.id);
    return { id: `new-${testCase.id}`, url: `https://example.test/${testCase.id}` };
  }

  public async updateTestCase(ref: TestCaseRef, testCase: NormalizedTestCase): Promise<TestCaseRef> {
    this.calls.push(`update:${testCase.id}`);
    this.updated.push(testCase.id);
    return ref;
  }

  public async linkTestCaseToStory(ref: TestCaseRef, storyId: string): Promise<void> {
    this.calls.push(`link:${ref.id}`);
    if (this.failLinkOn === ref.id) {
      throw new Error(`link refused for ${ref.id}`);
    }
    this.linked.push(`${ref.id}->${storyId}`);
  }
}

describe('test cases pushCases', () => {
  it('probes and prepares before any search, then creates and links a new case', async () => {
    const provider = new FakeProvider();
    const report = await pushCases(provider, [makeCase()]);
    expect(provider.calls).to.deep.equal([
      'checkPrerequisites',
      'prepare:1',
      'findByKey:TESTKIT:PROJ-123:F01',
      'create:PROJ-123-F01',
      'link:new-PROJ-123-F01',
    ]);
    expect(provider.linked).to.deep.equal(['new-PROJ-123-F01->PROJ-123']);
    expect(report.exitCode).to.equal(0);
    expect(report.created).to.equal(1);
    expect(report.rows).to.deep.equal([
      { provider: 'Fake', caseId: 'PROJ-123-F01', action: 'created', trackerId: 'new-PROJ-123-F01', url: 'https://example.test/PROJ-123-F01' },
    ]);
  });

  it('updates instead of creating when the idempotency key already exists, without linking again', async () => {
    const provider = new FakeProvider();
    provider.existingKeys.add('TESTKIT:PROJ-123:F01');
    const report = await pushCases(provider, [makeCase()]);
    expect(provider.created).to.be.empty;
    expect(provider.updated).to.deep.equal(['PROJ-123-F01']);
    expect(provider.linked).to.be.empty;
    expect(report.updated).to.equal(1);
    expect(report.rows[0]).to.include({ action: 'updated', trackerId: 'existing-1' });
    expect(report.exitCode).to.equal(0);
  });

  it('returns exit code 1 and fails every case when the prerequisites fail, before prepare', async () => {
    const provider = new FakeProvider();
    provider.failProbe = true;
    const report = await pushCases(provider, [makeCase('PROJ-123-F01'), makeCase('PROJ-123-F02')]);
    expect(provider.calls).to.deep.equal(['checkPrerequisites']);
    expect(report.exitCode).to.equal(1);
    expect(report.failed).to.equal(2);
    expect(report.created).to.equal(0);
    expect(report.rows.map((row) => row.caseId)).to.deep.equal(['PROJ-123-F01', 'PROJ-123-F02']);
    expect(report.rows.every((row) => row.action === 'failed' && row.error === 'Fake is unreachable')).to.be.true;
  });

  it('returns exit code 1 and fails every case when prepare fails, dry run included', async () => {
    const provider = new FakeProvider();
    provider.failPrepare = true;
    const report = await pushCases(provider, [makeCase('PROJ-123-F01'), makeCase('PROJ-123-F02')], { dryRun: true });
    expect(provider.calls).to.deep.equal(['checkPrerequisites', 'prepare:2']);
    expect(report.exitCode).to.equal(1);
    expect(report.failed).to.equal(2);
    expect(report.rows.every((row) => row.action === 'failed' && row.error === 'carrier PROJ-123 not found')).to.be.true;
  });

  it('keeps going after one case fails and returns exit code 2', async () => {
    const provider = new FakeProvider();
    provider.failOn = 'PROJ-123-F01';
    const report = await pushCases(provider, [makeCase('PROJ-123-F01'), makeCase('PROJ-123-F02')]);
    expect(provider.created).to.deep.equal(['PROJ-123-F02']);
    expect(report.exitCode).to.equal(2);
    expect(report.created).to.equal(1);
    expect(report.failed).to.equal(1);
    expect(report.rows[0]).to.include({ caseId: 'PROJ-123-F01', action: 'failed', error: 'boom on PROJ-123-F01' });
    expect(report.rows[0].trackerId).to.be.undefined;
    expect(report.rows[1]).to.include({ caseId: 'PROJ-123-F02', action: 'created' });
  });

  it('counts a failed search as a failed case', async () => {
    const provider = new FakeProvider();
    provider.failFindOn = 'TESTKIT:PROJ-123:F02';
    const report = await pushCases(provider, [makeCase('PROJ-123-F01'), makeCase('PROJ-123-F02')]);
    expect(report.exitCode).to.equal(2);
    expect(report.rows[1]).to.include({ caseId: 'PROJ-123-F02', action: 'failed', error: 'search failed for TESTKIT:PROJ-123:F02' });
  });

  it('writes nothing in dry run mode and says what would happen to each case', async () => {
    const provider = new FakeProvider();
    provider.existingKeys.add('TESTKIT:PROJ-123:F02');
    const report = await pushCases(provider, [makeCase('PROJ-123-F01'), makeCase('PROJ-123-F02')], { dryRun: true });
    expect(provider.created).to.be.empty;
    expect(provider.updated).to.be.empty;
    expect(provider.linked).to.be.empty;
    expect(provider.calls.slice(0, 2)).to.deep.equal(['checkPrerequisites', 'prepare:2']);
    expect(report.exitCode).to.equal(0);
    expect(report.created).to.equal(0);
    expect(report.updated).to.equal(0);
    expect(report.rows[0]).to.deep.equal({ provider: 'Fake', caseId: 'PROJ-123-F01', action: 'would create', trackerId: undefined, url: undefined });
    expect(report.rows[1]).to.deep.equal({
      provider: 'Fake',
      caseId: 'PROJ-123-F02',
      action: 'would update',
      trackerId: 'existing-1',
      url: 'https://example.test/existing-1',
    });
  });

  it('reports a created case that could not be linked as failed, with its tracker id', async () => {
    const provider = new FakeProvider();
    provider.failLinkOn = 'new-PROJ-123-F01';
    const report = await pushCases(provider, [makeCase('PROJ-123-F01'), makeCase('PROJ-123-F02')]);
    expect(provider.created).to.deep.equal(['PROJ-123-F01', 'PROJ-123-F02']);
    expect(report.created).to.equal(1);
    expect(report.failed).to.equal(1);
    expect(report.rows[0]).to.include({
      action: 'failed',
      caseId: 'PROJ-123-F01',
      trackerId: 'new-PROJ-123-F01',
      url: 'https://example.test/PROJ-123-F01',
    });
    expect(report.rows[0].error).to.be.a('string').and.not.empty;
    expect(report.rows[1]).to.include({ action: 'created', caseId: 'PROJ-123-F02' });
    expect(report.exitCode).to.equal(2);
  });

  it('returns exit code 0 with no row for an empty case list', async () => {
    const provider = new FakeProvider();
    const report = await pushCases(provider, []);
    expect(report.exitCode).to.equal(0);
    expect(report.rows).to.be.empty;
  });
});

describe('test cases selectTestCaseProvider', () => {
  const providers = (): Array<{ key: string; provider: ExternalTestProviderRoot }> => [
    { key: 'azure-devops', provider: new FakeProvider('Azure DevOps', true) },
    { key: 'xray', provider: new FakeProvider('Xray Cloud', false) },
  ];

  it('returns the active provider of the key, whatever its case', () => {
    const list = providers();
    expect(selectTestCaseProvider(list, 'azure-devops')).to.equal(list[0].provider);
    expect(selectTestCaseProvider(list, 'Azure-DevOps')).to.equal(list[0].provider);
  });

  it('refuses an unknown key', () => {
    let message = '';
    try {
      selectTestCaseProvider(providers(), 'unknown-tool');
    } catch (e) {
      message = (e as Error).message;
    }
    // The unknown key and the valid ones are named
    expect(message).to.contain('unknown-tool');
    expect(message).to.contain('azure-devops, servicenow, xray');
  });

  it('refuses an inactive provider and names the settings it needs', () => {
    let message = '';
    try {
      selectTestCaseProvider(providers(), 'xray');
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).to.contain('Xray Cloud (xray): FAKE_URL, FAKE_TOKEN');
  });
});

describe('test case provider descriptors', () => {
  const ENV_KEYS = [
    'SYSTEM_COLLECTIONURI',
    'SYSTEM_TEAMPROJECT',
    'CI_SFDX_HARDIS_AZURE_TOKEN',
    'SYSTEM_ACCESSTOKEN',
    'AZURE_DEVOPS_EXT_PAT',
    'SERVICENOW_URL',
    'SERVICENOW_USERNAME',
    'SERVICENOW_PASSWORD',
    'XRAY_CLIENT_ID',
    'XRAY_CLIENT_SECRET',
    'XRAY_REGION',
    'JIRA_HOST',
    'JIRA_PROJECT_KEY',
    'JIRA_EMAIL',
    'JIRA_TOKEN',
  ];
  let savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    savedEnv = {};
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('exposes one descriptor per provider, keyed for the --provider flag', () => {
    expect(TEST_CASE_PROVIDER_KEYS).to.deep.equal(['azure-devops', 'servicenow', 'xray']);
    // A label is display text: it must never be what the flag matches on.
    expect(allExternalTestProviders.every((descriptor) => descriptor.label.length > 0)).to.be.true;
  });

  it('builds every provider, passing the configuration to Xray', async () => {
    // Both set: the git remote detection is a no-op
    process.env.SYSTEM_COLLECTIONURI = 'https://dev.azure.com/acme';
    process.env.SYSTEM_TEAMPROJECT = 'Sales';
    process.env.XRAY_CLIENT_ID = 'cid';
    process.env.XRAY_CLIENT_SECRET = 'secret';
    process.env.JIRA_PROJECT_KEY = 'PROJ';
    process.env.JIRA_EMAIL = 'bot@acme.test';
    process.env.JIRA_TOKEN = 'jira-token';
    const built = await buildTestCaseProviders({ jiraHost: 'acme.atlassian.net' });
    expect(built.map((entry) => entry.key)).to.deep.equal(['azure-devops', 'servicenow', 'xray']);
    expect(built[0].provider).to.be.instanceOf(AzureDevopsExternalTestProvider);
    expect(built[1].provider).to.be.instanceOf(ServiceNowExternalTestProvider);
    expect(built[2].provider).to.be.instanceOf(XrayExternalTestProvider);
    // No token for Azure DevOps, no ServiceNow variable, but a complete Xray setup through the config
    expect(built.map((entry) => entry.provider.testCasesActive)).to.deep.equal([false, false, true]);
    expect(selectTestCaseProvider(built, 'xray')).to.equal(built[2].provider);
    expect(() => selectTestCaseProvider(built, 'servicenow')).to.throw(/SERVICENOW_URL/);
  });

  it('builds only the provider of the given key', async () => {
    const built = await buildTestCaseProviders({ jiraHost: 'acme.atlassian.net' }, 'XRAY');
    expect(built.map((entry) => entry.key)).to.deep.equal(['xray']);
    expect(built[0].provider).to.be.instanceOf(XrayExternalTestProvider);
    expect(await buildTestCaseProviders({}, 'unknown')).to.deep.equal([]);
  });

  it('describes the settings of each provider on its own line', () => {
    const text = describeTestCaseRequiredSettings([
      { key: 'servicenow', provider: new ServiceNowExternalTestProvider() },
      { key: 'xray', provider: new XrayExternalTestProvider() },
    ]);
    const lines = text.split('\n');
    expect(lines).to.have.lengthOf(2);
    expect(lines[0]).to.equal('  - ServiceNow (servicenow): SERVICENOW_URL, SERVICENOW_USERNAME, SERVICENOW_PASSWORD');
    expect(lines[1]).to.contain('XRAY_CLIENT_ID');
    expect(lines[1]).to.not.contain('SERVICENOW');
  });
});

describe('ExternalTestProviderRoot.describeHttpError', () => {
  it('keeps an error given as a plain string, as Xray answers a refused authentication', () => {
    const error = { message: 'Request failed with status code 401', response: { data: { error: 'Invalid client credentials!' } } };
    expect(ExternalTestProviderRoot.describeHttpError(error)).to.equal('Request failed with status code 401: Invalid client credentials!');
  });
});

describe('test tools capabilities', () => {
  it('only accepts the tools reading test results in gates, and the tools writing test cases in the upsert', () => {
    expect(EXTERNAL_TEST_PROVIDER_KEYS).to.deep.equal(['testzeus', 'generic', 'azure-devops', 'xray']);
    expect(TEST_CASE_PROVIDER_KEYS).to.not.include('testzeus');
    expect(TEST_CASE_PROVIDER_KEYS).to.not.include('generic');
  });

  it('refuses to write test cases with a tool that cannot', async () => {
    const provider = new GenericExternalTestProvider();
    expect(provider.testCasesActive).to.be.false;
    let error: unknown = null;
    try {
      await provider.checkTestCasePrerequisites();
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(ExternalTestProviderNotSupported);
  });

  it('never uses ServiceNow for test results', async () => {
    const provider = new ServiceNowExternalTestProvider();
    expect(provider.isActive).to.be.false;
    expect(provider.canCheck({ id: 'g', provider: 'servicenow' })).to.be.false;
    expect(provider.supportsRun()).to.be.false;
    let error: unknown = null;
    try {
      await provider.check({} as any);
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(ExternalTestProviderNotSupported);
  });
});
