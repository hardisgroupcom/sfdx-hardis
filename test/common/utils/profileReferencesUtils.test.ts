import { expect } from 'chai';
import * as os from 'os';
import * as path from 'path';
import fs from '../../../src/common/utils/fsUtils.js';
import {
  extractProfileReferences,
  findProfileReferenceIssues,
  getProfileName,
  readLocalComponentKeys,
  readOrgReferences,
  summarizeProfileReferences,
} from '../../../src/common/utils/profileReferencesUtils.js';
import { parseXmlString } from '../../../src/common/utils/xmlUtils.js';

interface FakeOrg {
  // fullNames by metadata type. A type that is not here can not be listed (INVALID_TYPE)
  listed?: Record<string, string[]>;
  objects?: string[];
  // Fields by object, for FieldDefinition
  fields?: Record<string, string[]>;
  // Fields by object, for the describe used when FieldDefinition gives nothing
  described?: Record<string, string[]>;
  userPermissions?: string[];
  // Records by queried object: ApexClass, Layout, RecordType...
  records?: Record<string, any[]>;
  failEntityDefinition?: boolean;
  // Queried object whose query fails
  failQuery?: string;
  // Admin Profile of the org, as the Metadata API reads it. null: it can not be read
  adminProfile?: any;
}

function fakeConnection(org: FakeOrg): { conn: any; queries: string[] } {
  const queries: string[] = [];
  const recordsOf = (soql: string) => ({ done: true, records: org.records?.[soql.match(/FROM (\w+)/)?.[1] || ''] || [] });
  const failWhenAsked = (soql: string) => {
    if (org.failQuery && soql.includes(`FROM ${org.failQuery}`)) {
      throw new Error('UNKNOWN_EXCEPTION');
    }
  };
  const conn = {
    instanceUrl: 'https://example.my.salesforce.com',
    getApiVersion: () => '65.0',
    // No org Id: nothing is written in the org cache
    getAuthInfoFields: () => ({}),
    metadata: {
      read: async () => {
        queries.push('read Profile');
        if (org.adminProfile === null) {
          throw new Error('INSUFFICIENT_ACCESS');
        }
        return org.adminProfile || { fullName: 'Admin', userPermissions: { name: 'ViewSetup', enabled: 'true' } };
      },
      list: async ([{ type }]: { type: string }[]) => {
        const names = org.listed?.[type];
        if (!names) {
          throw new Error(`INVALID_TYPE: ${type}`);
        }
        return names.map((fullName) => ({ fullName, id: '' }));
      },
    },
    query: async (soql: string) => {
      queries.push(soql);
      failWhenAsked(soql);
      return recordsOf(soql);
    },
    request: async ({ url }: { url: string }) => {
      const soql = decodeURIComponent(url.split('?q=')[1]);
      queries.push(soql);
      if (soql.includes('FROM EntityDefinition')) {
        if (org.failEntityDefinition) {
          throw new Error('UNKNOWN_EXCEPTION');
        }
        const asked = [...soql.matchAll(/'([^']+)'/g)].map((match) => match[1].toLowerCase());
        const found = (org.objects || []).filter((name) => asked.includes(name.toLowerCase()));
        return { done: true, records: found.map((QualifiedApiName) => ({ QualifiedApiName })) };
      }
      if (soql.includes('FROM FieldDefinition')) {
        const object = soql.match(/'([^']+)'/)?.[1] || '';
        return { done: true, records: (org.fields?.[object] || []).map((QualifiedApiName) => ({ QualifiedApiName })) };
      }
      failWhenAsked(soql);
      return recordsOf(soql);
    },
    describe: async (object: string) => {
      if (!org.described?.[object]) {
        throw new Error('NOT_FOUND');
      }
      return { fields: org.described[object].map((name) => ({ name })) };
    },
    sobject: () => ({
      describe: async () => ({ fields: (org.userPermissions || []).map((name) => ({ name: `Permissions${name}` })) }),
    }),
  };
  return { conn, queries };
}

function references(body: string) {
  return extractProfileReferences('Admin', parseXmlString(`<Profile xmlns="http://soap.sforce.com/2006/04/metadata">${body}</Profile>`));
}

const field = (name: string) => `<fieldPermissions><editable>true</editable><field>${name}</field><readable>true</readable></fieldPermissions>`;

async function compare(body: string, org: FakeOrg, localKeys: string[] = []) {
  const { conn, queries } = fakeConnection(org);
  const refs = references(body);
  const orgReferences = await readOrgReferences(conn, refs, null);
  const issues = findProfileReferenceIssues(refs, orgReferences, new Set(localKeys));
  return { refs, issues, queries, statuses: Object.fromEntries(issues.map((issue) => [issue.item, issue.status])) };
}

describe('profileReferencesUtils', () => {
  describe('extractProfileReferences', () => {
    it('reads each component once per section, without the standard tabs', () => {
      const refs = references(`
        <classAccesses><apexClass>Billing</apexClass><enabled>true</enabled></classAccesses>
        <classAccesses><apexClass>Billing</apexClass><enabled>true</enabled></classAccesses>
        <layoutAssignments><layout>Account-Account Layout</layout></layoutAssignments>
        <layoutAssignments><layout>Account-Account Layout</layout><recordType>Account.Partner</recordType></layoutAssignments>
        <tabVisibilities><tab>standard-Account</tab><visibility>DefaultOn</visibility></tabVisibilities>
        <tabVisibilities><tab>Invoice__c</tab><visibility>DefaultOn</visibility></tabVisibilities>
        <userLicense>Salesforce</userLicense>`);
      expect(refs.map((ref) => `${ref.section}=${ref.item}`)).to.deep.equal([
        'classAccesses=Billing',
        'layoutAssignments (layout)=Account-Account Layout',
        'layoutAssignments (recordType)=Account.Partner',
        'tabVisibilities=Invoice__c',
      ]);
    });

    it('gives nothing for an empty Profile', () => {
      expect(references('')).to.deep.equal([]);
    });
  });

  it('decodes the name of a Profile from its file', () => {
    expect(getProfileName('force-app/main/default/profiles/Sales %28EMEA%29.profile-meta.xml')).to.equal('Sales (EMEA)');
  });

  describe('comparison with the org', () => {
    it('reports what neither the org nor the local sources have, whatever the case of the names', async () => {
      const { statuses } = await compare(
        `<classAccesses><apexClass>billing</apexClass></classAccesses>
        <classAccesses><apexClass>ns__Managed</apexClass></classAccesses>
        <classAccesses><apexClass>InProject</apexClass></classAccesses>
        <userPermissions><enabled>true</enabled><name>ApiEnabled</name></userPermissions>
        <userPermissions><enabled>true</enabled><name>NoSuchPermission</name></userPermissions>
        <objectPermissions><object>Invoice__c</object></objectPermissions>
        <objectPermissions><object>Gone__c</object></objectPermissions>`,
        { records: { ApexClass: [{ Name: 'Billing' }] }, objects: ['Invoice__c'], userPermissions: ['ApiEnabled'] },
        ['ApexClass:InProject'.toLowerCase()]
      );
      expect(statuses).to.deep.equal({
        ns__Managed: 'missing',
        InProject: 'only-in-local-sources',
        NoSuchPermission: 'missing',
        Gone__c: 'missing',
      });
    });

    it('finds the components of managed packages the metadata list can miss', async () => {
      const { statuses } = await compare(
        `<classAccesses><apexClass>ns__Api</apexClass></classAccesses>
        <pageAccesses><apexPage>ns__Setup</apexPage></pageAccesses>
        <customPermissions><name>ns__Admin</name></customPermissions>
        <recordTypeVisibilities><recordType>Account.ns__Partner</recordType></recordTypeVisibilities>`,
        {
          listed: { RecordType: [] },
          records: {
            ApexClass: [{ Name: 'Api', NamespacePrefix: 'ns' }],
            ApexPage: [{ Name: 'Setup', NamespacePrefix: 'ns' }],
            CustomPermission: [{ DeveloperName: 'Admin', NamespacePrefix: 'ns' }],
            RecordType: [{ SobjectType: 'Account', DeveloperName: 'Partner', NamespacePrefix: 'ns' }],
          },
        }
      );
      expect(statuses).to.deep.equal({});
    });

    it('finds a field in FieldDefinition or in the describe of its object', async () => {
      const { statuses, queries } = await compare(
        ['Account.Industry', 'Account.Described', 'Account.Gone__c', 'NoObject__c.Any__c'].map(field).join(''),
        { objects: ['Account'], fields: { Account: ['Industry'] }, described: { Account: ['Described'] } }
      );
      expect(statuses).to.deep.equal({ 'Account.Gone__c': 'missing', 'NoObject__c.Any__c': 'missing' });
      // The fields of an object that does not exist are not queried
      expect(queries.filter((query) => query.includes('FROM FieldDefinition'))).to.have.length(1);
    });

    it('does not take a field for missing when only the describe answered', async () => {
      const { statuses } = await compare(['Odd.Known', 'Odd.Hidden__c'].map(field).join(''), {
        objects: ['Odd'],
        described: { Odd: ['Known'] },
      });
      expect(statuses).to.deep.equal({ 'Odd.Hidden__c': 'not-verified' });
    });

    it('compares layouts with encoded names and with the ones of managed packages', async () => {
      const { statuses } = await compare(
        `<layoutAssignments><layout>Account-Sales (EMEA) Layout</layout></layoutAssignments>
        <layoutAssignments><layout>ns__Obj__c-ns__Main Layout</layout></layoutAssignments>
        <layoutAssignments><layout>Account-Gone %26 Lost</layout></layoutAssignments>`,
        {
          listed: { Layout: ['Account-Sales %28EMEA%29 Layout'] },
          records: { Layout: [{ Name: 'Main Layout', NamespacePrefix: 'ns', EntityDefinition: { QualifiedApiName: 'ns__Obj__c' } }] },
        }
      );
      expect(statuses).to.deep.equal({ 'Account-Gone %26 Lost': 'missing' });
    });

    it('never reports as missing what the org could not tell', async () => {
      const { statuses } = await compare(
        `<servicePresenceStatusAccesses><servicePresenceStatus>Busy</servicePresenceStatus></servicePresenceStatusAccesses>
        <userPermissions><enabled>true</enabled><name>ApiEnabled</name></userPermissions>
        ${field('Unreadable.Some__c')}`,
        { objects: ['Unreadable'] }
      );
      expect(statuses).to.deep.equal({ Busy: 'not-verified', ApiEnabled: 'not-verified', 'Unreadable.Some__c': 'not-verified' });
    });

    it('does not take an object for missing when the objects could not be read', async () => {
      const { statuses } = await compare(`<objectPermissions><object>Account</object></objectPermissions>${field('Account.Industry')}`, {
        fields: { Account: ['Industry'] },
        failEntityDefinition: true,
      });
      expect(statuses).to.deep.equal({ Account: 'not-verified' });
    });

    it('finds in the Admin Profile of the org the names that no query returns', async () => {
      const { statuses } = await compare(
        `${field('Case.ClosedOnCreate')}${field('Case.Gone')}
        <objectPermissions><object>DataPipelineNode</object></objectPermissions>
        <userPermissions><enabled>true</enabled><name>ViewFlowUsage</name></userPermissions>`,
        {
          objects: ['Case'],
          fields: { Case: ['IsClosedOnCreate'] },
          userPermissions: ['ApiEnabled'],
          // One value is not an array, several are
          adminProfile: {
            fieldPermissions: [{ field: 'Case.ClosedOnCreate' }, { field: 'Case.IsClosedOnCreate' }],
            objectPermissions: { object: 'DataPipelineNode' },
            userPermissions: { name: 'ViewFlowUsage' },
          },
        }
      );
      expect(statuses).to.deep.equal({ 'Case.Gone': 'missing' });
    });

    it('does not take a standard name for missing when the Admin Profile can not be read', async () => {
      const { statuses } = await compare(`${field('Case.ClosedOnCreate')}${field('Case.Gone__c')}`, {
        objects: ['Case'],
        fields: { Case: ['IsClosedOnCreate'] },
        adminProfile: null,
      });
      expect(statuses).to.deep.equal({ 'Case.ClosedOnCreate': 'not-verified', 'Case.Gone__c': 'missing' });
    });

    it('does not read the Admin Profile when everything was found', async () => {
      const { queries } = await compare(field('Case.Subject'), { objects: ['Case'], fields: { Case: ['Subject'] } });
      expect(queries).to.not.include('read Profile');
    });

    it('does not count on the local files of standard and managed components', async () => {
      const { statuses } = await compare(
        `<objectPermissions><object>Quote</object></objectPermissions>
        <objectPermissions><object>SBQQ__Quote__c</object></objectPermissions>
        <objectPermissions><object>Invoice__c</object></objectPermissions>
        ${['Account.SBQQ__Tax__c', 'Account.AccountSource', 'Account.Tier__c', 'Quote.Tier__c', 'SBQQ__Quote__c.Tier__c', 'Invoice__c.OwnerId', 'Sales__dlm.Tier__c'].map(field).join('')}
        <layoutAssignments><layout>Quote-Our Layout</layout></layoutAssignments>
        <layoutAssignments><layout>Account-Our Layout</layout></layoutAssignments>
        <layoutAssignments><layout>CaseClose-Our Layout</layout></layoutAssignments>
        <recordTypeVisibilities><recordType>Quote.Renewal</recordType></recordTypeVisibilities>
        <recordTypeVisibilities><recordType>PersonAccount.Patient</recordType></recordTypeVisibilities>`,
        {
          objects: ['Account'],
          fields: { Account: ['Name'] },
          listed: { Layout: ['Account-Account Layout', 'CaseClose-Close Case Layout'], RecordType: [] },
        },
        [
          ...['Quote', 'SBQQ__Quote__c', 'Invoice__c'].map((name) => `CustomObject:${name}`),
          ...['Account.SBQQ__Tax__c', 'Account.AccountSource', 'Account.Tier__c', 'Quote.Tier__c', 'SBQQ__Quote__c.Tier__c', 'Invoice__c.OwnerId', 'Sales__dlm.Tier__c'].map(
            (name) => `CustomField:${name}`
          ),
          ...['Quote-Our Layout', 'Account-Our Layout', 'CaseClose-Our Layout'].map((name) => `Layout:${name}`),
          ...['Quote.Renewal', 'PersonAccount.Patient'].map((name) => `RecordType:${name}`),
        ].map((key) => key.toLowerCase())
      );
      expect(statuses).to.deep.equal({
        Quote: 'missing',
        SBQQ__Quote__c: 'missing',
        Invoice__c: 'only-in-local-sources',
        'Account.SBQQ__Tax__c': 'missing',
        'Account.AccountSource': 'missing',
        'Account.Tier__c': 'only-in-local-sources',
        'Quote.Tier__c': 'missing',
        'SBQQ__Quote__c.Tier__c': 'missing',
        'Invoice__c.OwnerId': 'only-in-local-sources',
        'Sales__dlm.Tier__c': 'only-in-local-sources',
        'Quote-Our Layout': 'missing',
        'Account-Our Layout': 'only-in-local-sources',
        'CaseClose-Our Layout': 'only-in-local-sources',
        'Quote.Renewal': 'missing',
        'PersonAccount.Patient': 'only-in-local-sources',
      });
    });

    it('finds in the local sources the fields of activities and of person accounts', async () => {
      const { statuses } = await compare(
        ['Task.Outcome__c', 'Event.Outcome__c', 'Task.Gone__c', 'Account.Hobby__pc'].map(field).join(''),
        { objects: ['Task', 'Event', 'Account'], fields: { Task: ['Subject'], Event: ['Subject'], Account: ['Name'] } },
        ['customfield:activity.outcome__c', 'customfield:contact.hobby__c']
      );
      expect(statuses).to.deep.equal({
        'Task.Outcome__c': 'only-in-local-sources',
        'Event.Outcome__c': 'only-in-local-sources',
        'Task.Gone__c': 'missing',
        'Account.Hobby__pc': 'only-in-local-sources',
      });
    });

    it('finds the agents of API 68.0 in the org and in the local sources', async () => {
      const agents = ['Classic_Bot', 'Org_Agent', 'New_Agent', 'Gone_Agent'];
      const body = agents.map((name) => `<agentAccesses><agentName>${name}</agentName><enabled>true</enabled></agentAccesses>`).join('');
      const localKeys = ['aiauthoringbundle:new_agent'];
      const recent = await compare(body, { listed: { Bot: ['Classic_Bot'], AiAgentDefinition: ['Org_Agent'] } }, localKeys);
      expect(recent.statuses).to.deep.equal({ New_Agent: 'only-in-local-sources', Gone_Agent: 'missing' });
      // Below API 68.0, the org only knows the Bot type
      const older = await compare(body, { listed: { Bot: ['Classic_Bot', 'Org_Agent'] } }, localKeys);
      expect(older.statuses).to.deep.equal(recent.statuses);
    });

    it('keeps the listed names when the query that completes them fails', async () => {
      const { statuses } = await compare(
        `<layoutAssignments><layout>Account-Account Layout</layout></layoutAssignments>
        <layoutAssignments><layout>Account-Other Layout</layout></layoutAssignments>
        <recordTypeVisibilities><recordType>Account.Partner</recordType></recordTypeVisibilities>`,
        { listed: { Layout: ['Account-Account Layout'], RecordType: ['Account.Partner'] }, failQuery: 'Layout' }
      );
      expect(statuses).to.deep.equal({ 'Account-Other Layout': 'not-verified' });
    });

    it('counts the references of each section', async () => {
      const { refs, issues } = await compare(
        `<classAccesses><apexClass>A</apexClass></classAccesses>
        <classAccesses><apexClass>B</apexClass></classAccesses>
        <classAccesses><apexClass>C</apexClass></classAccesses>`,
        { records: { ApexClass: [{ Name: 'A' }] } },
        ['ApexClass:C'.toLowerCase()]
      );
      expect(summarizeProfileReferences(refs, issues)).to.deep.equal([
        { section: 'classAccesses', total: 3, missing: 1, onlyInLocalSources: 1, notVerified: 0 },
      ]);
    });
  });

  it('lists the components of the package directories', async () => {
    const projectDir = path.join(os.tmpdir(), `sfdx-hardis-profile-references-${Date.now()}`);
    const files = {
      'sfdx-project.json': '{ "packageDirectories": [{ "path": "src-a" }] }',
      'src-a/main/default/classes/Billing.cls': 'public class Billing {}',
      'src-a/main/default/classes/Billing.cls-meta.xml': '<ApexClass/>',
      'src-a/main/default/objects/Account/fields/Tier__c.field-meta.xml': '<CustomField/>',
      'src-a/main/default/objects/Account/recordTypes/Partner.recordType-meta.xml': '<RecordType/>',
      'src-a/main/default/layouts/Account-Sales %28EMEA%29.layout-meta.xml': '<Layout/>',
      'src-a/main/default/aiAuthoringBundles/Helios_Agent/Helios_Agent.agent': 'system:',
      'src-a/main/default/aiAuthoringBundles/Helios_Agent/Helios_Agent.bundle-meta.xml': '<AiAuthoringBundle/>',
      'src-a/main/default/aiAgents/Crew_Agent.aiAgentDefinition-meta.xml': '<AiAgentDefinition/>',
      'other/classes/NotInPackage.cls': 'public class NotInPackage {}',
      'other/classes/NotInPackage.cls-meta.xml': '<ApexClass/>',
    };
    try {
      for (const [file, content] of Object.entries(files)) {
        await fs.ensureDir(path.dirname(path.join(projectDir, file)));
        await fs.writeFile(path.join(projectDir, file), content, 'utf8');
      }
      const keys = await readLocalComponentKeys(projectDir);
      expect(keys).to.include.keys('ApexClass:Billing'.toLowerCase(), 'customfield:account.tier__c', 'RecordType:Account.Partner'.toLowerCase(), 'layout:account-sales (emea)', 'aiauthoringbundle:helios_agent', 'aiagentdefinition:crew_agent');
      expect(keys.has('ApexClass:NotInPackage'.toLowerCase())).to.equal(false);
    } finally {
      await fs.remove(projectDir);
    }
  });
});
