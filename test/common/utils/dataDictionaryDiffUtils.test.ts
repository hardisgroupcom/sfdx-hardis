/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import {
  buildChangeLogSummary,
  diffDataDictionaries,
  keepCustomizedObjects,
} from '../../../src/common/utils/dataDictionaryDiffUtils.js';
import { ObjectDataDictionary } from '../../../src/common/utils/dataDictionaryUtils.js';

function field(apiName: string, overrides: Record<string, string> = {}): Record<string, string> {
  return {
    'API Name': apiName,
    'Label': apiName.replace('__c', ''),
    'Type': 'Text',
    'Required': 'No',
    'Unique': 'No',
    'External ID': 'No',
    'Length/Precision': '80',
    'Reference To': '',
    'Picklist Values': '',
    'Default Value': '',
    'Formula': '',
    'Help Text': '',
    'Description': '',
    'Custom': 'Yes',
    ...overrides,
  };
}

function dictionary(apiName: string, fields: Record<string, string>[]): ObjectDataDictionary {
  return { apiName, label: apiName, custom: true, keyPrefix: '', fields };
}

describe('dataDictionaryDiffUtils.diffDataDictionaries', () => {
  it('reports no change between two identical dictionaries', () => {
    const dicts = [dictionary('Contract__c', [field('Amount__c')])];
    expect(diffDataDictionaries(dicts, dicts, 'v1.0.0', 'v1.1.0')).to.deep.equal([]);
  });

  it('reports an added field once, with the compared refs', () => {
    const base = [dictionary('Contract__c', [field('Amount__c')])];
    const head = [dictionary('Contract__c', [field('Amount__c'), field('Status__c')])];
    const rows = diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0');
    expect(rows).to.have.lengthOf(1);
    expect(rows[0]['Change']).to.equal('ADDED');
    expect(rows[0]['Object']).to.equal('Contract__c');
    expect(rows[0]['API Name']).to.equal('Status__c');
    expect(rows[0]['Base Ref']).to.equal('v1.0.0');
    expect(rows[0]['Head Ref']).to.equal('v1.1.0');
  });

  it('reports a removed field once', () => {
    const base = [dictionary('Contract__c', [field('Amount__c'), field('Old__c')])];
    const head = [dictionary('Contract__c', [field('Amount__c')])];
    const rows = diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0');
    expect(rows).to.have.lengthOf(1);
    expect(rows[0]['Change']).to.equal('REMOVED');
    expect(rows[0]['API Name']).to.equal('Old__c');
  });

  it('reports one row per changed attribute of a modified field', () => {
    const base = [dictionary('Contract__c', [field('Amount__c', { 'Label': 'Amount', 'Required': 'No' })])];
    const head = [
      dictionary('Contract__c', [field('Amount__c', { 'Label': 'Total amount', 'Required': 'Yes', 'Description': 'Added' })]),
    ];
    const rows = diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0');
    expect(rows).to.have.lengthOf(3);
    expect(rows.every((row) => row['Change'] === 'MODIFIED')).to.be.true;
    expect(rows.map((row) => row['Attribute'])).to.deep.equal(['Label', 'Required', 'Description']);
    const labelRow = rows.find((row) => row['Attribute'] === 'Label');
    expect(labelRow?.['Old Value']).to.equal('Amount');
    expect(labelRow?.['New Value']).to.equal('Total amount');
  });

  it('reports a renamed field as a removal and an addition', () => {
    const base = [dictionary('Contract__c', [field('Old__c')])];
    const head = [dictionary('Contract__c', [field('New__c')])];
    const rows = diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0');
    expect(rows.map((row) => `${row['Change']} ${row['API Name']}`).sort()).to.deep.equal(['ADDED New__c', 'REMOVED Old__c']);
  });

  it('reports every field of a new object as added', () => {
    const base = [dictionary('Contract__c', [field('Amount__c')])];
    const head = [dictionary('Contract__c', [field('Amount__c')]), dictionary('Line__c', [field('Qty__c'), field('Price__c')])];
    const rows = diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0');
    expect(rows).to.have.lengthOf(2);
    expect(rows.every((row) => row['Change'] === 'ADDED' && row['Object'] === 'Line__c')).to.be.true;
  });

  it('sorts the rows by object then field, so two runs produce the same sheet', () => {
    const base = [dictionary('Zz__c', [field('A__c')]), dictionary('Aa__c', [field('B__c')])];
    const head = [dictionary('Zz__c', []), dictionary('Aa__c', [])];
    const rows = diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0');
    expect(rows.map((row) => `${row['Object']}.${row['API Name']}`)).to.deep.equal(['Aa__c.B__c', 'Zz__c.A__c']);
  });
});

describe('dataDictionaryDiffUtils.keepCustomizedObjects', () => {
  function standardObject(apiName: string, fields: Record<string, string>[]): ObjectDataDictionary {
    return { apiName, label: apiName, custom: false, keyPrefix: '', fields };
  }
  const standardFields = [field('Name', { 'Custom': 'No' }), field('Industry', { 'Custom': 'No' })];

  it('drops an object customized on neither side, so its fields are never reported as removed', () => {
    const base = [standardObject('Account', standardFields), dictionary('Contract__c', [field('Amount__c')])];
    const head = [standardObject('Account', standardFields), dictionary('Contract__c', [field('Amount__c')])];
    const kept = keepCustomizedObjects(base, head);
    expect(kept.baseDicts.map((dict) => dict.apiName)).to.deep.equal(['Contract__c']);
    expect(kept.headDicts.map((dict) => dict.apiName)).to.deep.equal(['Contract__c']);
    expect(diffDataDictionaries(kept.baseDicts, kept.headDicts, 'v1.0.0', 'v1.1.0')).to.deep.equal([]);
  });

  it('reports only the first custom field of a standard object, not its whole field list', () => {
    const base = [standardObject('Account', standardFields)];
    const head = [standardObject('Account', [...standardFields, field('Tier__c')])];
    const kept = keepCustomizedObjects(base, head);
    const rows = diffDataDictionaries(kept.baseDicts, kept.headDicts, 'v1.0.0', 'v1.1.0');
    expect(rows.map((row) => `${row['Change']} ${row['Object']}.${row['API Name']}`)).to.deep.equal(['ADDED Account.Tier__c']);
  });

  it('still reports the last custom field removed from a standard object', () => {
    const base = [standardObject('Account', [...standardFields, field('Tier__c')])];
    const head = [standardObject('Account', standardFields)];
    const kept = keepCustomizedObjects(base, head);
    const rows = diffDataDictionaries(kept.baseDicts, kept.headDicts, 'v1.0.0', 'v1.1.0');
    expect(rows.map((row) => `${row['Change']} ${row['Object']}.${row['API Name']}`)).to.deep.equal(['REMOVED Account.Tier__c']);
  });
});

describe('dataDictionaryDiffUtils.buildChangeLogSummary', () => {
  it('returns nothing when there is no change', () => {
    expect(buildChangeLogSummary([])).to.deep.equal([]);
  });

  it('counts a field changed on several attributes as one modified field', () => {
    const base = [dictionary('Contract__c', [field('Amount__c', { 'Label': 'A' })])];
    const head = [dictionary('Contract__c', [field('Amount__c', { 'Label': 'B', 'Required': 'Yes' })])];
    const summary = buildChangeLogSummary(diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0'));
    expect(summary).to.have.lengthOf(2);
    expect(summary[0]).to.deep.equal({ 'Object': 'Contract__c', 'Added': '0', 'Modified': '1', 'Removed': '0' });
  });

  it('totals the counts of every object in a last row', () => {
    const base = [dictionary('Contract__c', [field('Old__c')]), dictionary('Line__c', [field('Qty__c')])];
    const head = [dictionary('Contract__c', [field('New__c')]), dictionary('Line__c', [field('Qty__c'), field('Price__c')])];
    const summary = buildChangeLogSummary(diffDataDictionaries(base, head, 'v1.0.0', 'v1.1.0'));
    expect(summary).to.have.lengthOf(3);
    expect(summary[summary.length - 1]).to.deep.equal({
      'Object': 'TOTAL',
      'Added': '2',
      'Modified': '0',
      'Removed': '1',
    });
  });
});
