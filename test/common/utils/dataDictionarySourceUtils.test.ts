/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import os from 'os';
import path from 'path';
import fs from '../../../src/common/utils/fsUtils.js';
import {
  collectSourceDataDictionary,
  listObjectsDirectories,
  listSourceObjectNames,
} from '../../../src/common/utils/dataDictionarySourceUtils.js';

const OBJECTS_BASE = path.join('force-app', 'main', 'default', 'objects');

async function writeFile(root: string, relativePath: string, content: string): Promise<void> {
  const fullPath = path.join(root, relativePath);
  await fs.ensureDir(path.dirname(fullPath));
  await fs.writeFile(fullPath, content, 'utf8');
}

async function writeProject(root: string): Promise<void> {
  await writeFile(root, 'sfdx-project.json', JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }] }));
}

async function writeField(root: string, objectName: string, fieldName: string, body: string): Promise<void> {
  await writeFile(
    root,
    path.join(OBJECTS_BASE, objectName, 'fields', `${fieldName}.field-meta.xml`),
    `<?xml version="1.0" encoding="UTF-8"?>
<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>${fieldName}</fullName>
${body}
</CustomField>`
  );
}

function fieldOf(result: any, objectName: string, fieldApiName: string): Record<string, string> {
  const dict = result.objectDicts.find((entry: any) => entry.apiName === objectName);
  expect(dict, `object ${objectName} should be documented`).to.not.be.undefined;
  const field = dict.fields.find((entry: Record<string, string>) => entry['API Name'] === fieldApiName);
  expect(field, `field ${fieldApiName} should be documented`).to.not.be.undefined;
  return field;
}

describe('dataDictionarySourceUtils', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'data-dictionary-source-'));
    await writeProject(tmpDir);
  });

  afterEach(async () => {
    await fs.remove(tmpDir);
  });

  it('reads a text field with its label, length, help text and description', async () => {
    await writeField(
      tmpDir,
      'Contract__c',
      'Reference__c',
      `    <label>Reference</label>
    <type>Text</type>
    <length>80</length>
    <required>true</required>
    <unique>true</unique>
    <externalId>true</externalId>
    <inlineHelpText>The contract reference</inlineHelpText>
    <description>Unique reference of the contract</description>`
    );
    const result = await collectSourceDataDictionary({ projectRoot: tmpDir }, null);
    const field = fieldOf(result, 'Contract__c', 'Reference__c');
    expect(field['Label']).to.equal('Reference');
    expect(field['Type']).to.equal('Text');
    expect(field['Length/Precision']).to.equal('80');
    expect(field['Required']).to.equal('Yes');
    expect(field['Unique']).to.equal('Yes');
    expect(field['External ID']).to.equal('Yes');
    expect(field['Help Text']).to.equal('The contract reference');
    expect(field['Description']).to.equal('Unique reference of the contract');
    expect(field['Custom']).to.equal('Yes');
    expect(result.warnings).to.deep.equal([]);
  });

  it('reads a lookup with its target object and relationship name', async () => {
    await writeField(
      tmpDir,
      'Contract__c',
      'Account__c',
      `    <label>Account</label>
    <type>Lookup</type>
    <referenceTo>Account</referenceTo>
    <relationshipName>Contracts</relationshipName>`
    );
    expect(fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Contract__c', 'Account__c')['Reference To']).to.equal(
      'Account (Contracts)'
    );
  });

  it('marks a master-detail field as required even without a required tag', async () => {
    await writeField(
      tmpDir,
      'Line__c',
      'Contract__c',
      `    <label>Contract</label>
    <type>MasterDetail</type>
    <referenceTo>Contract__c</referenceTo>`
    );
    expect(fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Line__c', 'Contract__c')['Required']).to.equal('Yes');
  });

  it('reads a local picklist and leaves out its inactive values', async () => {
    await writeField(
      tmpDir,
      'Contract__c',
      'Status__c',
      `    <label>Status</label>
    <type>Picklist</type>
    <valueSet>
        <valueSetDefinition>
            <value><fullName>Draft</fullName><label>Draft</label></value>
            <value><fullName>Signed</fullName><label>Signed</label></value>
            <value><fullName>Old</fullName><label>Old</label><isActive>false</isActive></value>
        </valueSetDefinition>
    </valueSet>`
    );
    expect(fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Contract__c', 'Status__c')['Picklist Values']).to.equal(
      'Draft; Signed'
    );
  });

  it('resolves a picklist that points to a global value set', async () => {
    await writeFile(
      tmpDir,
      path.join('force-app', 'main', 'default', 'globalValueSets', 'Countries.globalValueSet-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<GlobalValueSet xmlns="http://soap.sforce.com/2006/04/metadata">
    <customValue><fullName>FR</fullName><label>France</label></customValue>
    <customValue><fullName>BE</fullName><label>Belgium</label></customValue>
</GlobalValueSet>`
    );
    await writeField(
      tmpDir,
      'Contract__c',
      'Country__c',
      `    <label>Country</label>
    <type>Picklist</type>
    <valueSet><valueSetName>Countries</valueSetName></valueSet>`
    );
    expect(fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Contract__c', 'Country__c')['Picklist Values']).to.equal(
      'FR; BE'
    );
  });

  it('says so when a picklist points to a value set the repository does not hold', async () => {
    await writeField(
      tmpDir,
      'Contract__c',
      'Country__c',
      `    <label>Country</label>
    <type>Picklist</type>
    <valueSet><valueSetName>Missing</valueSetName></valueSet>`
    );
    const value = fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Contract__c', 'Country__c')['Picklist Values'];
    expect(value).to.contain('Missing');
  });

  it('formats a number field as precision,scale', async () => {
    await writeField(
      tmpDir,
      'Contract__c',
      'Amount__c',
      `    <label>Amount</label>
    <type>Number</type>
    <precision>18</precision>
    <scale>2</scale>`
    );
    expect(fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Contract__c', 'Amount__c')['Length/Precision']).to.equal(
      '18,2'
    );
  });

  it('tags a formula field and keeps its formula', async () => {
    await writeField(
      tmpDir,
      'Contract__c',
      'Total__c',
      `    <label>Total</label>
    <type>Currency</type>
    <formula>Amount__c * 2</formula>
    <precision>18</precision>
    <scale>2</scale>`
    );
    const field = fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Contract__c', 'Total__c');
    expect(field['Type']).to.equal('Formula(Currency)');
    expect(field['Formula']).to.equal('Amount__c * 2');
  });

  it('tags a roll-up summary with its operation, summarized field and filter', async () => {
    await writeField(
      tmpDir,
      'Contract__c',
      'LinesTotal__c',
      `    <label>Lines total</label>
    <type>Summary</type>
    <summaryOperation>sum</summaryOperation>
    <summarizedField>Line__c.Amount__c</summarizedField>
    <summaryFilterItems>
        <field>Line__c.Active__c</field>
        <operation>equals</operation>
        <value>true</value>
    </summaryFilterItems>`
    );
    const field = fieldOf(await collectSourceDataDictionary({ projectRoot: tmpDir }, null), 'Contract__c', 'LinesTotal__c');
    expect(field['Type']).to.equal('Summary(SUM of Line__c.Amount__c)');
    expect(field['Formula']).to.contain('Line__c.Active__c equals "true"');
  });

  it('adds the Name of a custom object from its nameField, with the auto number format', async () => {
    await writeFile(
      tmpDir,
      path.join(OBJECTS_BASE, 'Contract__c', 'Contract__c.object-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<CustomObject xmlns="http://soap.sforce.com/2006/04/metadata">
    <label>Contract</label>
    <nameField>
        <label>Contract Number</label>
        <type>AutoNumber</type>
        <displayFormat>CTR-{0000}</displayFormat>
    </nameField>
</CustomObject>`
    );
    const result = await collectSourceDataDictionary({ projectRoot: tmpDir }, null);
    const dict = result.objectDicts.find((entry: any) => entry.apiName === 'Contract__c');
    expect(dict?.label).to.equal('Contract');
    expect(dict?.custom).to.equal(true);
    const field = fieldOf(result, 'Contract__c', 'Name');
    expect(field['Type']).to.equal('AutoNumber (CTR-{0000})');
    expect(field['Required']).to.equal('Yes');
  });

  it('reads the validation rules and the record types of an object', async () => {
    await writeField(tmpDir, 'Contract__c', 'Amount__c', `    <label>Amount</label>\n    <type>Number</type>`);
    await writeFile(
      tmpDir,
      path.join(OBJECTS_BASE, 'Contract__c', 'validationRules', 'AmountPositive.validationRule-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<ValidationRule xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>AmountPositive</fullName>
    <active>true</active>
    <errorConditionFormula>Amount__c &lt; 0</errorConditionFormula>
    <errorDisplayField>Amount__c</errorDisplayField>
    <errorMessage>Amount must be positive</errorMessage>
</ValidationRule>`
    );
    await writeFile(
      tmpDir,
      path.join(OBJECTS_BASE, 'Contract__c', 'recordTypes', 'Standard.recordType-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<RecordType xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>Standard</fullName>
    <label>Standard</label>
    <active>true</active>
</RecordType>`
    );
    const result = await collectSourceDataDictionary({ projectRoot: tmpDir }, null);
    expect(result.validationRules).to.have.lengthOf(1);
    expect(result.validationRules[0]['Object']).to.equal('Contract__c');
    expect(result.validationRules[0]['Error Message']).to.equal('Amount must be positive');
    expect(result.validationRules[0]['Active']).to.equal('Yes');
    expect(result.recordTypes).to.have.lengthOf(1);
    expect(result.recordTypes[0]['Developer Name']).to.equal('Standard');
  });

  it('keeps only the objects of the filter', async () => {
    await writeField(tmpDir, 'Contract__c', 'Amount__c', `    <label>Amount</label>\n    <type>Number</type>`);
    await writeField(tmpDir, 'Line__c', 'Amount__c', `    <label>Amount</label>\n    <type>Number</type>`);
    const result = await collectSourceDataDictionary({ projectRoot: tmpDir, objectsFilter: ['Line__c'] }, null);
    expect(result.objectDicts.map((dict: any) => dict.apiName)).to.deep.equal(['Line__c']);
  });

  it('skips an unreadable metadata file with a warning instead of failing', async () => {
    await writeField(tmpDir, 'Contract__c', 'Good__c', `    <label>Good</label>\n    <type>Number</type>`);
    await writeFile(
      tmpDir,
      path.join(OBJECTS_BASE, 'Contract__c', 'fields', 'Broken__c.field-meta.xml'),
      '<CustomField><fullName>Broken__c</fullName>'
    );
    const result = await collectSourceDataDictionary({ projectRoot: tmpDir }, null);
    expect(result.objectDicts[0].fields.map((field: Record<string, string>) => field['API Name'])).to.deep.equal(['Good__c']);
    expect(result.warnings).to.have.lengthOf(1);
    expect(result.warnings[0]).to.contain('Broken__c');
  });

  it('lists the objects folders of every package directory', async () => {
    await writeFile(
      tmpDir,
      'sfdx-project.json',
      JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }, { path: 'extra-app' }] })
    );
    await writeField(tmpDir, 'Contract__c', 'Amount__c', `    <label>Amount</label>\n    <type>Number</type>`);
    await writeFile(
      tmpDir,
      path.join('extra-app', 'main', 'default', 'objects', 'Extra__c', 'fields', 'Code__c.field-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>Code__c</fullName>
    <label>Code</label>
    <type>Text</type>
    <length>10</length>
</CustomField>`
    );
    expect(await listObjectsDirectories(tmpDir)).to.have.lengthOf(2);
    expect(await listSourceObjectNames(tmpDir)).to.deep.equal(['Contract__c', 'Extra__c']);
    const result = await collectSourceDataDictionary({ projectRoot: tmpDir }, null);
    expect(result.objectDicts.map((dict: any) => dict.apiName)).to.deep.equal(['Contract__c', 'Extra__c']);
  });

  it('falls back to force-app and warns when sfdx-project.json cannot be read', async () => {
    await fs.remove(path.join(tmpDir, 'sfdx-project.json'));
    await writeField(tmpDir, 'Contract__c', 'Amount__c', `    <label>Amount</label>\n    <type>Number</type>`);
    const result = await collectSourceDataDictionary({ projectRoot: tmpDir }, null);
    expect(result.objectDicts.map((dict: any) => dict.apiName)).to.deep.equal(['Contract__c']);
    expect(result.warnings.join(' ')).to.contain('sfdx-project.json');
  });
});
