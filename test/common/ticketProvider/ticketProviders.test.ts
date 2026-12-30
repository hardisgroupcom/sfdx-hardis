import { expect } from 'chai';
// Load the barrel first, exactly as the CLI does. There is a pre-existing import cycle
// (ticketProviderRoot -> utils/index -> gitUtils -> ticketProvider/index -> jiraProvider, which
// extends TicketProviderRoot). Entering through the barrel resolves it in the order the app proves
// to work; entering through a provider module would throw "Cannot access 'TicketProviderRoot'
// before initialization".
import { allTicketProviders, missingTicketProviderLog, ticketDetailsProviderKeys, Ticket } from '../../../src/common/ticketProvider/index.js';
import { AzureBoardsProvider } from '../../../src/common/ticketProvider/azureBoardsProvider.js';
import { GenericTicketingProvider } from '../../../src/common/ticketProvider/genericProvider.js';
import { JiraProvider } from '../../../src/common/ticketProvider/jiraProvider.js';
import { ServiceNowProvider } from '../../../src/common/ticketProvider/serviceNowProvider.js';
import { setFetchForTests } from '../../../src/common/utils/httpUtils.js';
import { t } from '../../../src/common/utils/i18n.js';
import { restoreProcessEnv } from '../utils/envTestHelper.js';

/** Sets env vars for the duration of one test, and restores whatever was there before */
function withEnv(vars: Record<string, string>, run: () => Promise<void>): () => Promise<void> {
  return async () => {
    const previous: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(vars)) {
      previous[key] = process.env[key];
      process.env[key] = value;
    }
    try {
      await run();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  };
}

const AZURE_ENV = {
  SYSTEM_COLLECTIONURI: 'https://dev.azure.com/acme',
  SYSTEM_TEAMPROJECT: 'Salesforce',
  CI_SFDX_HARDIS_AZURE_TOKEN: 'token',
};

const SERVICENOW_ENV = {
  SERVICENOW_URL: 'https://acme.service-now.com',
  SERVICENOW_USERNAME: 'integration',
  SERVICENOW_PASSWORD: 'secret',
};

describe('ticket providers', () => {
  describe('identifier routing', () => {
    it('routes a JIRA key to JIRA only', () => {
      expect(JiraProvider.matchesTicketId('ACME-4567')).to.equal(true);
      expect(AzureBoardsProvider.matchesTicketId('ACME-4567')).to.equal(false);
      expect(ServiceNowProvider.matchesTicketId('ACME-4567')).to.equal(false);
    });

    it('routes AB- and bare numbers to Azure Boards only', () => {
      for (const id of ['AB-4567', '4567']) {
        expect(AzureBoardsProvider.matchesTicketId(id), id).to.equal(true);
        expect(JiraProvider.matchesTicketId(id), id).to.equal(false);
        expect(ServiceNowProvider.matchesTicketId(id), id).to.equal(false);
      }
    });

    it('does not claim GitHub / GitLab issue prefixes for JIRA', () => {
      expect(JiraProvider.matchesTicketId('GH-123')).to.equal(false);
      expect(JiraProvider.matchesTicketId('GL-123')).to.equal(false);
    });

    it('routes ServiceNow record numbers to ServiceNow only', () => {
      for (const id of ['INC0012345', 'CHG0030307', 'DMND0001231', 'RITM0099887']) {
        expect(ServiceNowProvider.matchesTicketId(id), id).to.equal(true);
        expect(JiraProvider.matchesTicketId(id), id).to.equal(false);
        expect(AzureBoardsProvider.matchesTicketId(id), id).to.equal(false);
      }
    });

    it('maps a ServiceNow prefix to its table, and rejects an unknown one', () => {
      expect(ServiceNowProvider.tableOfTicketId('INC0012345')).to.equal('incident');
      expect(ServiceNowProvider.tableOfTicketId('DMND0001231')).to.equal('dmn_demand');
      expect(ServiceNowProvider.tableOfTicketId('CHG0030307')).to.equal('change_request');
      expect(ServiceNowProvider.tableOfTicketId('ZZZ0001234')).to.equal(null);
    });
  });

  describe('AzureBoardsProvider configuration', () => {
    it('accepts AZURE_DEVOPS_EXT_PAT as a token, so the Azure CLI variable is enough', withEnv(
      { SYSTEM_COLLECTIONURI: 'https://dev.azure.com/acme/', SYSTEM_TEAMPROJECT: 'Salesforce', AZURE_DEVOPS_EXT_PAT: 'token' },
      async () => {
        delete process.env.SYSTEM_ACCESSTOKEN;
        delete process.env.CI_SFDX_HARDIS_AZURE_TOKEN;
        expect(AzureBoardsProvider.isAvailable({})).to.equal(true);
      }
    ));

    it('is unavailable without any token', withEnv(
      { SYSTEM_COLLECTIONURI: 'https://dev.azure.com/acme/', SYSTEM_TEAMPROJECT: 'Salesforce' },
      async () => {
        for (const name of ['SYSTEM_ACCESSTOKEN', 'CI_SFDX_HARDIS_AZURE_TOKEN', 'AZURE_DEVOPS_EXT_PAT']) {
          delete process.env[name];
        }
        expect(AzureBoardsProvider.isAvailable({})).to.equal(false);
      }
    ));

    it('leaves an explicit organization and project untouched', withEnv(
      { SYSTEM_COLLECTIONURI: 'https://dev.azure.com/explicit/', SYSTEM_TEAMPROJECT: 'Explicit Project' },
      async () => {
        // Both already set: the git remote must not be consulted, nor override a CI agent's values
        await AzureBoardsProvider.autoDetectFromGitRemote();
        expect(process.env.SYSTEM_COLLECTIONURI).to.equal('https://dev.azure.com/explicit/');
        expect(process.env.SYSTEM_TEAMPROJECT).to.equal('Explicit Project');
      }
    ));
  });

  describe('AzureBoardsProvider.getTicketDetails', () => {
    // The Azure Boards mapping cannot be exercised against a live org in CI, so the work item
    // payload is fed in directly through a stubbed WorkItemTracking API.
    const workItem = {
      id: 4567,
      _links: { html: { href: 'https://dev.azure.com/acme/Salesforce/_workitems/edit/4567' } },
      fields: {
        'System.Title': 'Block a past close date',
        'System.WorkItemType': 'User Story',
        'System.State': 'Active',
        'System.Reason': 'Implementation started',
        'System.AssignedTo': { displayName: 'Alice Martin' },
        'System.CreatedBy': 'Bob Durand <bob@acme.com>',
        'System.CreatedDate': '2026-08-01T09:00:00Z',
        'System.ChangedDate': '2026-08-12T15:30:00Z',
        'System.Tags': 'salesforce; opportunity',
        'System.AreaPath': 'Salesforce\\CRM',
        'System.IterationPath': 'Salesforce\\Sprint 12',
        'Microsoft.VSTS.Common.Priority': 2,
        'Microsoft.VSTS.Scheduling.StoryPoints': 5,
        'System.Description': '<p>The rule must block a past date.</p><p>Assign the permission set manually after deploy.</p>',
        'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>Past date rejected</li><li>Today accepted</li></ul>',
      },
      relations: [
        { rel: 'System.LinkTypes.Hierarchy-Reverse', url: 'https://dev.azure.com/acme/_apis/wit/workItems/4000', attributes: { name: 'Parent' } },
        { rel: 'System.LinkTypes.Hierarchy-Forward', url: 'https://dev.azure.com/acme/_apis/wit/workItems/4568', attributes: { name: 'Child' } },
        { rel: 'AttachedFile', url: 'https://dev.azure.com/acme/_apis/wit/attachments/abc', attributes: { name: 'wireframe.png', resourceSize: 1234 } },
      ],
    };

    const comments = {
      comments: [{ createdBy: { displayName: 'Alice Martin' }, createdDate: '2026-08-02T10:00:00Z', text: '<p>Reproduced on UAT.</p>' }],
    };

    function stubbedProvider(): AzureBoardsProvider {
      const provider = new AzureBoardsProvider({});
      (provider as any).azureApi = {
        getWorkItemTrackingApi: async () => ({
          getWorkItem: async () => workItem,
          getComments: async () => comments,
        }),
      };
      return provider;
    }

    it('maps every header field, converting the HTML to text', withEnv(AZURE_ENV, async () => {
      const details = await stubbedProvider().getTicketDetails('AB-4567', { downloadAttachments: false });
      expect(details).to.not.equal(null);
      expect(details!.id).to.equal('AB-4567');
      expect(details!.provider).to.equal('AZURE');
      expect(details!.subject).to.equal('Block a past close date');
      expect(details!.type).to.equal('User Story');
      expect(details!.status).to.equal('Active');
      expect(details!.priority).to.equal('2');
      expect(details!.storyPoints).to.equal('5');
      expect(details!.sprint).to.equal('Salesforce\\Sprint 12');
      expect(details!.assignee).to.equal('Alice Martin');
      // A "Display Name <mail>" identity string keeps only the name
      expect(details!.reporter).to.equal('Bob Durand');
      expect(details!.labels).to.deep.equal(['salesforce', 'opportunity']);
      expect(details!.description).to.equal('The rule must block a past date.\n\nAssign the permission set manually after deploy.');
      expect(details!.acceptanceCriteria).to.contain('Past date rejected');
      expect(details!.url).to.equal('https://dev.azure.com/acme/Salesforce/_workitems/edit/4567');
      expect(details!.extra.areaPath).to.equal('Salesforce\\CRM');
    }));

    it('splits relations into parent, subtasks and attachments', withEnv(AZURE_ENV, async () => {
      const details = await stubbedProvider().getTicketDetails('AB-4567', { downloadAttachments: false });
      expect(details!.parent).to.equal('AB-4000');
      expect(details!.links.map((link) => link.relation)).to.deep.equal(['parent']);
      expect(details!.subtasks.map((subtask) => subtask.id)).to.deep.equal(['AB-4568']);
      expect(details!.attachments).to.have.lengthOf(1);
      expect(details!.attachments[0].filename).to.equal('wireframe.png');
      expect(details!.attachments[0].kind).to.equal('image');
      // downloadAttachments: false leaves the metadata but downloads nothing
      expect(details!.attachments[0].localPath).to.equal(null);
    }));

    it('maps the comments and flags the manual action', withEnv(AZURE_ENV, async () => {
      const details = await stubbedProvider().getTicketDetails('AB-4567', { downloadAttachments: false });
      expect(details!.comments).to.have.lengthOf(1);
      expect(details!.comments[0].author).to.equal('Alice Martin');
      expect(details!.comments[0].body).to.equal('Reproduced on UAT.');
      expect(details!.manualActions.join(' ')).to.contain('permission set');
    }));

    it('accepts a bare id and a work item URL', withEnv(AZURE_ENV, async () => {
      for (const id of ['4567', 'AB-4567', 'https://dev.azure.com/acme/Salesforce/_workitems/edit/4567']) {
        const details = await stubbedProvider().getTicketDetails(id, { downloadAttachments: false });
        expect(details!.id, id).to.equal('AB-4567');
      }
    }));
  });

  describe('ServiceNowProvider.getTicketDetails', () => {
    afterEach(() => setFetchForTests(null));

    /** Answers the three Table API calls the provider makes, in whatever order they come */
    function stubServiceNow(record: any, journals: any[], attachments: any[] = []): void {
      setFetchForTests(async (url: string) => {
        const body = url.includes('sys_journal_field')
          ? { result: journals }
          : url.includes('/api/now/attachment')
            ? { result: attachments }
            : { result: [record] };
        return {
          ok: true,
          status: 200,
          headers: new Map(),
          text: async () => JSON.stringify(body),
        } as any;
      });
    }

    const record = {
      sys_id: { display_value: 'abc123' },
      short_description: { display_value: 'Account merge loses the owner' },
      description: { display_value: '<p>The owner is reset.</p>' },
      state: { display_value: 'In Progress' },
      priority: { display_value: '1 - Critical' },
      assigned_to: { display_value: 'Alice Martin' },
      opened_by: { display_value: 'Bob Durand' },
      category: { display_value: 'Software' },
      close_notes: { display_value: 'Closed, demand DMND0003387 created.' },
    };

    it('maps the record and reads the journal entries', withEnv(SERVICENOW_ENV, async () => {
      stubServiceNow(record, [
        {
          sys_created_by: { display_value: 'Alice Martin' },
          sys_created_on: { display_value: '2026-08-02 10:00:00' },
          element: { display_value: 'work_notes' },
          value: { display_value: 'Assign the permission set manually.' },
        },
      ]);
      const details = await new ServiceNowProvider({}).getTicketDetails('INC0012345', { downloadAttachments: false });
      expect(details!.provider).to.equal('SERVICENOW');
      expect(details!.type).to.equal('incident');
      expect(details!.subject).to.equal('Account merge loses the owner');
      expect(details!.description).to.equal('The owner is reset.');
      expect(details!.extra.category).to.equal('Software');
      expect(details!.comments).to.have.lengthOf(1);
      expect(details!.comments[0].author).to.equal('Alice Martin');
      expect(details!.comments[0].body).to.equal('Assign the permission set manually.\n\n[work_notes]');
      expect(details!.manualActions.join(' ')).to.contain('permission set');
    }));

    it('falls back to the record journal fields when sys_journal_field is ACL-restricted', withEnv(SERVICENOW_ENV, async () => {
      // A denied read of sys_journal_field comes back as an empty result, not as a 403
      stubServiceNow(record, []);
      const details = await new ServiceNowProvider({}).getTicketDetails('INC0012345', { downloadAttachments: false });
      expect(details!.comments).to.have.lengthOf(1);
      expect(details!.comments[0].body).to.equal('[close_notes] Closed, demand DMND0003387 created.');
      expect(details!.comments[0].author).to.equal('');
    }));

    it('returns no comment when the record carries none either', withEnv(SERVICENOW_ENV, async () => {
      const bare = { ...record, close_notes: { display_value: '' } };
      stubServiceNow(bare, []);
      const details = await new ServiceNowProvider({}).getTicketDetails('INC0012345', { downloadAttachments: false });
      expect(details!.comments).to.deep.equal([]);
    }));

    it('classifies the attachments it lists', withEnv(SERVICENOW_ENV, async () => {
      stubServiceNow(record, [], [
        { sys_id: 'a1', file_name: 'shot.png', content_type: 'image/png', size_bytes: '10', download_link: 'https://acme.service-now.com/api/now/attachment/a1/file' },
        { sys_id: 'a2', file_name: 'spec.pdf', content_type: 'application/pdf', size_bytes: '20', download_link: 'https://acme.service-now.com/api/now/attachment/a2/file' },
      ]);
      const details = await new ServiceNowProvider({}).getTicketDetails('INC0012345', { downloadAttachments: false });
      expect(details!.attachments.map((attachment) => attachment.kind)).to.deep.equal(['image', 'document']);
    }));

    it('returns null for a prefix that maps to no table', withEnv(SERVICENOW_ENV, async () => {
      const details = await new ServiceNowProvider({}).getTicketDetails('ZZZ0001234', { downloadAttachments: false });
      expect(details).to.equal(null);
    }));
  });

describe('unified provider surface', () => {
  it('declares every connector the same way', () => {
    expect(allTicketProviders.length).to.be.greaterThan(0);
    for (const provider of allTicketProviders) {
      const label = provider.providerLabel;
      expect(provider.providerKey, `${label} providerKey`).to.be.a('string').and.to.have.length.greaterThan(0);
      expect(provider.providerLabel, `${label} providerLabel`).to.be.a('string').and.to.have.length.greaterThan(0);
      expect(provider.supportsTicketDetails, `${label} supportsTicketDetails`).to.be.a('boolean');
      for (const staticMethod of ['isAvailable', 'matchesTicketId', 'getTicketsFromString']) {
        expect((provider as any)[staticMethod], `${label}.${staticMethod}`).to.be.a('function');
      }
    }
    // Two connectors sharing a key would make --provider ambiguous
    const keys = allTicketProviders.map((provider) => provider.providerKey);
    expect(keys).to.have.lengthOf(new Set(keys).size);
  });

  it('exposes as deep-fetch capable only the connectors that have an API', () => {
    expect(ticketDetailsProviderKeys()).to.deep.equal(['jira', 'azure', 'servicenow', 'aha']);
    expect(GenericTicketingProvider.supportsTicketDetails).to.equal(false);
  });

  it('matches an identifier against the project regex of the generic connector', () => {
    expect(GenericTicketingProvider.matchesTicketId('R123-456', { genericTicketingProviderRegex: '([R|I][0-9]+-[0-9]+)' })).to.equal(true);
    expect(GenericTicketingProvider.matchesTicketId('ACME-123', { genericTicketingProviderRegex: '([R|I][0-9]+-[0-9]+)' })).to.equal(false);
    // No regex configured, and a malformed one, must never claim an identifier
    expect(GenericTicketingProvider.matchesTicketId('R123-456', {})).to.equal(false);
    expect(GenericTicketingProvider.matchesTicketId('R123-456', { genericTicketingProviderRegex: '([' })).to.equal(false);
  });
});

describe('ServiceNowProvider.getTicketsFromString', () => {
  const text = [
    'INC0012345 fix the account merge',
    'branch feature/CHG0030307-owner-reset',
    'see https://acme.service-now.com/incident.do?sysparm_query=number=INC0012345',
    'and DMND0001231',
  ].join('\n');

  it('collects nothing when the connector is not configured', withEnv(SERVICENOW_ENV, async () => {
    for (const name of ['SERVICENOW_URL', 'SERVICENOW_USERNAME', 'SERVICENOW_PASSWORD']) {
      delete process.env[name];
    }
    expect(await ServiceNowProvider.getTicketsFromString('INC0012345 done', { config: {} })).to.deep.equal([]);
  }));

  it('links the record numbers with the serviceNowUrl of the project, without credentials', withEnv(SERVICENOW_ENV, async () => {
    for (const name of ['SERVICENOW_URL', 'SERVICENOW_USERNAME', 'SERVICENOW_PASSWORD']) {
      delete process.env[name];
    }
    const config = { serviceNowUrl: 'acme.service-now.com/' };
    const tickets = await ServiceNowProvider.getTicketsFromString('INC0012345 done', { config });
    expect(tickets).to.deep.equal([
      { provider: 'SERVICENOW', id: 'INC0012345', url: 'https://acme.service-now.com/incident.do?sysparm_query=number=INC0012345' },
    ]);
    // Reading, commenting and tagging still need the credentials
    expect(ServiceNowProvider.isAvailable(config)).to.equal(false);
    expect(new ServiceNowProvider(config).isActive).to.equal(false);
  }));

  it('prefers SERVICENOW_URL over the serviceNowUrl of the project', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_URL: 'https://override.service-now.com' },
    async () => {
      const config = { serviceNowUrl: 'acme.service-now.com' };
      expect(ServiceNowProvider.getInstanceUrl(config)).to.equal('https://override.service-now.com');
      expect(ServiceNowProvider.isAvailable(config)).to.equal(true);
    }
  ));

  it('is available with the serviceNowUrl of the project and the credentials', withEnv(SERVICENOW_ENV, async () => {
    delete process.env.SERVICENOW_URL;
    const config = { serviceNowUrl: 'https://acme.service-now.com' };
    expect(ServiceNowProvider.isAvailable({})).to.equal(false);
    expect(ServiceNowProvider.isAvailable(config)).to.equal(true);
    expect(new ServiceNowProvider(config).isActive).to.equal(true);
  }));

  it('still warns that the credentials are missing when only serviceNowUrl is set', withEnv(SERVICENOW_ENV, async () => {
    for (const name of ['SERVICENOW_URL', 'SERVICENOW_USERNAME', 'SERVICENOW_PASSWORD']) {
      delete process.env[name];
    }
    const log = missingTicketProviderLog({ ticketingProvider: 'SERVICENOW', serviceNowUrl: 'acme.service-now.com' });
    expect(log?.level).to.equal('warning');
    expect(log?.text).to.contain('SERVICENOW_USERNAME');
  }));

  it('leaves the prefixes that are ordinary words alone', withEnv(SERVICENOW_ENV, async () => {
    // What is collected here is written to at the next deployment, so TASK / REQ / STORY / KB are
    // not scanned by default: a coincidence must never turn into a work note on a real record
    const tickets = await ServiceNowProvider.getTicketsFromString('TASK1234 REQ0004567 STORY0001234 KB0001234', { config: {} });
    expect(tickets).to.deep.equal([]);
    // The full mapping still routes them when the user types one explicitly
    expect(ServiceNowProvider.matchesTicketId('TASK0001234')).to.equal(true);
    expect(ServiceNowProvider.tableOfTicketId('TASK0001234')).to.equal('task');
  }));

  it('scans a prefix the project declared, ordinary word or not', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_TABLE_PREFIXES: 'TASK:task' },
    async () => {
      const tickets = await ServiceNowProvider.getTicketsFromString('TASK0001234 done', { config: {} });
      expect(tickets.map((ticket) => ticket.id)).to.deep.equal(['TASK0001234']);
    }
  ));

  it('collects nothing, and does not throw, on a malformed project regex', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_TICKET_REGEX: '([' },
    async () => {
      expect(await ServiceNowProvider.getTicketsFromString('INC0012345', { config: {} })).to.deep.equal([]);
    }
  ));

  it('survives a prefix holding a regex metacharacter', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_TABLE_PREFIXES: 'A(B:x_acme_table' },
    async () => {
      // Routing runs this for every connector: a throw here would break JIRA and Azure Boards too
      expect(ServiceNowProvider.matchesTicketId('INC0012345')).to.equal(true);
      expect(await ServiceNowProvider.getTicketsFromString('INC0012345', { config: {} })).to.have.lengthOf(1);
    }
  ));

  it('collects the record numbers of a commit, a branch and a URL, without duplicates', withEnv(SERVICENOW_ENV, async () => {
    const tickets = await ServiceNowProvider.getTicketsFromString(text, { config: {} });
    expect(tickets.map((ticket) => ticket.id)).to.deep.equal(['CHG0030307', 'DMND0001231', 'INC0012345']);
    expect(tickets.every((ticket) => ticket.provider === 'SERVICENOW')).to.equal(true);
    expect(tickets[2].url).to.equal('https://acme.service-now.com/incident.do?sysparm_query=number=INC0012345');
    expect(tickets[0].url).to.equal('https://acme.service-now.com/change_request.do?sysparm_query=number=CHG0030307');
  }));

  it('turns off tagging from the pipeline even when the config file turns it on', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_ADD_DEPLOYMENT_TAG: 'false' },
    async () => {
      const calls: any[] = [];
      setFetchForTests(async (url: string, init: any) => {
        calls.push({ url, method: init?.method || 'GET' });
        return { ok: true, status: 200, headers: new Map(), text: async () => JSON.stringify({ result: [] }) } as any;
      });
      try {
        const tickets: Ticket[] = [{ provider: 'SERVICENOW', id: 'INC0012345', url: '', foundOnServer: true, providerRecordId: 'abc123' }];
        await new ServiceNowProvider({}).postDeploymentComments(tickets, 'https://acme.my.salesforce.com', null);
        expect(calls.some((call) => call.url.includes('/api/now/table/label'))).to.equal(false);
      } finally {
        setFetchForTests(null);
      }
    }
  ));

  it('narrows the detection down to the project regex', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_TICKET_REGEX: '(INC[0-9]{7})' },
    async () => {
      const tickets = await ServiceNowProvider.getTicketsFromString(text, { config: {} });
      expect(tickets.map((ticket) => ticket.id)).to.deep.equal(['INC0012345']);
    }
  ));

  it('reads the tables of a scoped application from the prefix mapping', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_TABLE_PREFIXES: 'DEFECT:x_acme_defect' },
    async () => {
      const tickets = await ServiceNowProvider.getTicketsFromString('DEFECT0000042 regression', { config: {} });
      expect(tickets.map((ticket) => ticket.id)).to.deep.equal(['DEFECT0000042']);
      expect(tickets[0].url).to.equal('https://acme.service-now.com/x_acme_defect.do?sysparm_query=number=DEFECT0000042');
      expect(ServiceNowProvider.matchesTicketId('DEFECT0000042')).to.equal(true);
    }
  ));

  it('skips a number whose prefix maps to no table', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_TICKET_REGEX: '\\b([A-Z]+[0-9]{4,})\\b' },
    async () => {
      const tickets = await ServiceNowProvider.getTicketsFromString('ZZZ0001234 and INC0012345', { config: {} });
      expect(tickets.map((ticket) => ticket.id)).to.deep.equal(['INC0012345']);
    }
  ));
});

describe('ServiceNowProvider deployment comments', () => {
  afterEach(() => setFetchForTests(null));

  type RecordedCall = { url: string; method: string; body: any };

  /** Records every call, and answers the reads the provider makes along the way */
  function recordServiceNow(record: any | null, existingLabelSysId = ''): RecordedCall[] {
    const calls: RecordedCall[] = [];
    setFetchForTests(async (url: string, init: any) => {
      const method = init?.method || 'GET';
      calls.push({ url, method, body: init?.body ? JSON.parse(init.body) : null });
      let body: any = { result: [] };
      if (url.includes('/api/now/table/label_entry')) {
        body = method === 'GET' ? { result: [] } : { result: { sys_id: 'entry1', label: { value: 'label1' }, table_key: { value: 'sys1' } } };
      } else if (url.includes('/api/now/table/label')) {
        body = method === 'GET'
          ? { result: existingLabelSysId ? [{ sys_id: existingLabelSysId }] : [] }
          : { result: { sys_id: 'label1' } };
      } else if (method === 'PATCH') {
        body = { result: record };
      } else if (url.includes('/api/now/table/')) {
        body = { result: record ? [record] : [] };
      }
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        text: async () => JSON.stringify(body),
      } as any;
    });
    return calls;
  }

  const record = {
    sys_id: { value: 'abc123', display_value: 'abc123' },
    short_description: { display_value: 'Account merge loses the owner' },
    state: { value: '2', display_value: 'In Progress' },
    assigned_to: { value: 'user1', display_value: 'Alice Martin' },
    opened_by: { value: 'user2', display_value: 'Bob Durand' },
  };

  const pullRequestInfo: any = {
    webUrl: 'https://github.com/acme/sfdx-project/pull/812',
    title: 'Block a past close date',
    authorName: 'Alice Martin',
  };

  it('fills the subject, the state and the sys_id of every collected ticket', withEnv(SERVICENOW_ENV, async () => {
    recordServiceNow(record);
    const tickets: Ticket[] = [{ provider: 'SERVICENOW', id: 'INC0012345', url: '' }];
    await new ServiceNowProvider({}).collectTicketsInfo(tickets);
    expect(tickets[0].foundOnServer).to.equal(true);
    expect(tickets[0].subject).to.equal('Account merge loses the owner');
    expect(tickets[0].status).to.equal('2');
    expect(tickets[0].statusLabel).to.equal('In Progress');
    expect(tickets[0].assigneeLabel).to.equal('Alice Martin');
    expect(tickets[0].reporterLabel).to.equal('Bob Durand');
    // The sys_id is kept, so posting the deployment note needs no second lookup
    expect(tickets[0].providerRecordId).to.equal('abc123');
    expect(tickets[0].url).to.equal('https://acme.service-now.com/incident.do?sys_id=abc123');
  }));

  it('leaves a ticket no record answers for untouched', withEnv(SERVICENOW_ENV, async () => {
    recordServiceNow(null);
    const tickets: Ticket[] = [{ provider: 'SERVICENOW', id: 'INC0099999', url: 'kept' }];
    await new ServiceNowProvider({}).collectTicketsInfo(tickets);
    expect(tickets[0].foundOnServer).to.equal(undefined);
    expect(tickets[0].url).to.equal('kept');
  }));

  it('writes the deployment note in the work notes of the record', withEnv(SERVICENOW_ENV, async () => {
    const calls = recordServiceNow(record);
    const tickets: Ticket[] = [
      { provider: 'SERVICENOW', id: 'INC0012345', url: '', foundOnServer: true, providerRecordId: 'abc123' },
      // Another provider's ticket, and a ServiceNow one that was never found: neither is written to
      { provider: 'JIRA', id: 'ACME-1', url: '', foundOnServer: true },
      { provider: 'SERVICENOW', id: 'INC0099999', url: '' },
    ];
    await new ServiceNowProvider({}).postDeploymentComments(tickets, 'https://acme--uat.sandbox.my.salesforce.com', pullRequestInfo);
    const writes = calls.filter((call) => call.method === 'PATCH');
    expect(writes).to.have.lengthOf(1);
    expect(writes[0].url).to.equal('https://acme.service-now.com/api/now/table/incident/abc123');
    expect(Object.keys(writes[0].body)).to.deep.equal(['work_notes']);
    // Plain text of the deployment markdown every connector shares: the links are spelled out
    expect(writes[0].body.work_notes).to.contain('Deployed by sfdx-hardis (https://sfdx-hardis.cloudity.com/) in acme--uat.sandbox (https://acme--uat.sandbox.my.salesforce.com)');
    expect(writes[0].body.work_notes).to.contain('Related PR: Block a past close date (https://github.com/acme/sfdx-project/pull/812), by Alice Martin');
    expect(writes[0].body.work_notes).to.not.match(/[*[\]]/);
    // Tagging is opt-in: nothing was written to the label tables
    expect(calls.some((call) => call.url.includes('/api/now/table/label'))).to.equal(false);
  }));

  it('resolves the sys_id itself when the ticket was not collected first', withEnv(SERVICENOW_ENV, async () => {
    const calls = recordServiceNow(record);
    const tickets: Ticket[] = [{ provider: 'SERVICENOW', id: 'INC0012345', url: '', foundOnServer: true }];
    await new ServiceNowProvider({}).postDeploymentComments(tickets, 'https://acme.my.salesforce.com', null);
    expect(calls.filter((call) => call.method === 'PATCH')[0].url).to.contain('/incident/abc123');
  }));

  it('writes in the journal field the project asked for', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_COMMENT_FIELD: 'comments' },
    async () => {
      const calls = recordServiceNow(record);
      const tickets: Ticket[] = [{ provider: 'SERVICENOW', id: 'INC0012345', url: '', foundOnServer: true, providerRecordId: 'abc123' }];
      await new ServiceNowProvider({}).postDeploymentComments(tickets, 'https://acme.my.salesforce.com', null);
      expect(Object.keys(calls.filter((call) => call.method === 'PATCH')[0].body)).to.deep.equal(['comments']);
    }
  ));

  it('creates the label and tags the record when tagging is enabled', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_ADD_DEPLOYMENT_TAG: 'true', DEPLOYED_TAG_TEMPLATE: 'DEPLOYED_TO_{BRANCH}' },
    async () => {
      const calls = recordServiceNow(record);
      const tickets: Ticket[] = [{ provider: 'SERVICENOW', id: 'INC0012345', url: '', foundOnServer: true, providerRecordId: 'abc123' }];
      await new ServiceNowProvider({}).postDeploymentComments(tickets, 'https://acme.my.salesforce.com', null);
      const labelCreation = calls.find((call) => call.method === 'POST' && call.url.endsWith('/api/now/table/label'));
      expect(labelCreation, 'the label is created on first use').to.not.equal(undefined);
      expect(labelCreation!.body.name).to.contain('DEPLOYED_TO_');
      const entry = calls.find((call) => call.method === 'POST' && call.url.endsWith('/api/now/table/label_entry'));
      expect(entry, 'the record is linked to the label').to.not.equal(undefined);
      expect(entry!.body.label).to.equal('label1');
      expect(entry!.body.table).to.equal('incident');
      expect(entry!.body.table_key).to.equal('abc123');
    }
  ));

  it('reuses an existing label rather than creating a second one', withEnv(
    { ...SERVICENOW_ENV, SERVICENOW_ADD_DEPLOYMENT_TAG: 'true' },
    async () => {
      const calls = recordServiceNow(record, 'existingLabel');
      const tickets: Ticket[] = [{ provider: 'SERVICENOW', id: 'INC0012345', url: '', foundOnServer: true, providerRecordId: 'abc123' }];
      await new ServiceNowProvider({}).postDeploymentComments(tickets, 'https://acme.my.salesforce.com', null);
      expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/api/now/table/label'))).to.equal(false);
      const entry = calls.find((call) => call.method === 'POST' && call.url.endsWith('/api/now/table/label_entry'));
      expect(entry!.body.label).to.equal('existingLabel');
    }
  ));
});
});

describe('GenericTicketingProvider.getTicketsFromString', () => {
  const config = {
    genericTicketingProviderRegex: '(US-[0-9]{3})',
    genericTicketingProviderUrlBuilder: 'https://example.invalid/backlog/#{REF}',
  };

  it('reads the regex and the URL builder from the project configuration', async () => {
    const tickets = await GenericTicketingProvider.getTicketsFromString('features/US-014-panels-required', { config });
    expect(tickets.map((ticket) => ticket.url)).to.deep.equal(['https://example.invalid/backlog/#US-014']);
  });

  it('lets the provider with a real URL win over a JIRA placeholder for the same identifier', async () => {
    const { TicketProvider } = await import('../../../src/common/ticketProvider/index.js');
    const tickets = await TicketProvider.getProvidersTicketsFromString('US-014 Panels Required', { config });
    const forUs014 = tickets.filter((ticket) => ticket.id === 'US-014');
    expect(forUs014.map((ticket) => ticket.provider)).to.deep.equal(['GENERIC']);
  });

  it('lists no JIRA placeholder when the project declares another ticketing system', async () => {
    const { TicketProvider } = await import('../../../src/common/ticketProvider/index.js');
    const tickets = await TicketProvider.getProvidersTicketsFromString('Release 2026-09: US-018 and US-019', { config });
    expect(tickets.map((ticket) => ticket.id)).to.deep.equal(['US-018', 'US-019']);
  });

  it('accepts the {ticketId} placeholder as well as {REF}', () => {
    expect(GenericTicketingProvider.buildUrl('https://x.invalid/t/{ticketId}', 'US-014')).to.equal('https://x.invalid/t/US-014');
    expect(GenericTicketingProvider.buildUrl('https://x.invalid/t/{REF}/', 'US-014')).to.equal('https://x.invalid/t/US-014/');
  });

  it('keeps the JIRA placeholder when no ticketing system is declared', async () => {
    const { TicketProvider } = await import('../../../src/common/ticketProvider/index.js');
    const tickets = await TicketProvider.getProvidersTicketsFromString('Release PROJ-123', { config: {} });
    expect(tickets.map((ticket) => ticket.id)).to.include('PROJ-123');
  });
});

describe('GenericTicketingProvider.collectTicketsInfo', () => {
  const envBefore = { ...process.env };
  afterEach(() => {
    setFetchForTests(null);
    restoreProcessEnv(envBefore);
  });

  const ticket = (id: string): Ticket => ({ provider: 'GENERIC', id, url: `https://x.invalid/backlog/${id}/` });
  const jsonResponse = (status: number, body: any) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('leaves the tickets as bare links when no details URL is declared', async () => {
    delete process.env.GENERIC_TICKETING_PROVIDER_DETAILS_URL_BUILDER;
    let called = false;
    setFetchForTests(async () => {
      called = true;
      return jsonResponse(200, {});
    });
    const tickets = [ticket('US-014')];
    await new GenericTicketingProvider({}).collectTicketsInfo(tickets);
    expect(called).to.equal(false);
    expect(tickets[0].foundOnServer).to.equal(undefined);
  });

  it('reads the subject and the status of each ticket, and sends the token', async () => {
    process.env.GENERIC_TICKETING_PROVIDER_DETAILS_URL_BUILDER = 'https://x.invalid/backlog/{REF}.json';
    process.env.GENERIC_TICKETING_PROVIDER_TOKEN = 'secret';
    const seen: { url: string; auth: string }[] = [];
    setFetchForTests(async (url: string, init: any) => {
      seen.push({ url, auth: init.headers.Authorization });
      if (url.endsWith('US-014.json')) {
        return jsonResponse(200, { subject: 'Show the crew  how many panels', status: 'Level 1' });
      }
      return jsonResponse(200, { title: 'Crew size becomes mandatory' });
    });
    const tickets = [ticket('US-014'), ticket('US-024'), { provider: 'JIRA', id: 'PROJ-1', url: 'https://jira.invalid/PROJ-1' } as Ticket];
    await new GenericTicketingProvider({}).collectTicketsInfo(tickets);
    expect(seen.map((call) => call.url).sort()).to.deep.equal(['https://x.invalid/backlog/US-014.json', 'https://x.invalid/backlog/US-024.json']);
    expect(seen.every((call) => call.auth === 'Bearer secret')).to.equal(true);
    expect(tickets[0]).to.include({ foundOnServer: true, subject: 'Show the crew how many panels', status: 'Level 1', statusLabel: 'Level 1' });
    expect(tickets[1]).to.include({ foundOnServer: true, subject: 'Crew size becomes mandatory' });
    expect(tickets[1].statusLabel).to.equal(undefined);
    expect(tickets[2].foundOnServer).to.equal(undefined);
  });

  it('keeps a ticket that cannot be read as a bare link and records why', async () => {
    const { getTicketCollectionIssues, clearTicketCollectionIssues } = await import('../../../src/common/ticketProvider/ticketProviderRoot.js');
    clearTicketCollectionIssues();
    process.env.GENERIC_TICKETING_PROVIDER_DETAILS_URL_BUILDER = 'https://x.invalid/backlog/{REF}.json';
    setFetchForTests(async (url: string) => (url.includes('US-014') ? jsonResponse(404, 'Not found') : jsonResponse(200, '<html>no json</html>')));
    const tickets = [ticket('US-014'), ticket('US-016')];
    await new GenericTicketingProvider({}).collectTicketsInfo(tickets);
    expect(tickets.every((one) => !one.foundOnServer)).to.equal(true);
    expect(getTicketCollectionIssues()).to.have.length(1);
    expect(getTicketCollectionIssues()[0]).to.contain('2 of 2');
  });
});

describe('missingTicketProviderLog', () => {
  const envBefore = { ...process.env };
  // The variables that make a connector available, so that the machine running the tests decides nothing
  beforeEach(() => {
    for (const key of Object.keys(process.env)) {
      if (/^(JIRA_|SYSTEM_COLLECTIONURI|SERVICENOW_|AHA_|GENERIC_TICKETING_PROVIDER_)/.test(key)) {
        delete process.env[key];
      }
    }
  });
  afterEach(() => restoreProcessEnv(envBefore));

  it('warns with what to set when the declared ticketing system has no credentials', () => {
    const result = missingTicketProviderLog({ ticketingProvider: 'JIRA', jiraHost: 'https://acme.atlassian.net' });
    expect(result?.level).to.equal('warning');
    expect(result?.text).to.contain('JIRA').and.to.contain(JiraProvider.getConnectionHelp());
  });

  it('warns about the declared ticketing system even when another connector is available', () => {
    Object.assign(process.env, SERVICENOW_ENV);
    expect(missingTicketProviderLog({ ticketingProvider: 'JIRA' })?.level).to.equal('warning');
  });

  it('reports no ticketing system as a plain log line, not an error', () => {
    expect(missingTicketProviderLog({})).to.deep.equal({ level: 'log', text: t('ticketProviderNotConfigured') });
  });

  it('says nothing when the declared ticketing system has its credentials', () => {
    process.env.JIRA_PAT = 'token';
    expect(missingTicketProviderLog({ ticketingProvider: 'JIRA', jiraHost: 'https://acme.atlassian.net' })).to.equal(null);
  });

  it('says nothing when no ticketing system is declared and a connector is available', () => {
    expect(missingTicketProviderLog({ genericTicketingProviderRegex: '(US-[0-9]+)', genericTicketingProviderUrlBuilder: 'https://x.invalid/{REF}' })).to.equal(null);
  });
});
