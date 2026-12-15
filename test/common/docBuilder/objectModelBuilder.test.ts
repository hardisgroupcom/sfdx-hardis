import { strict as assert } from 'assert';
import fs from '../../../src/common/utils/fsUtils.js';
import * as os from 'os';
import * as path from 'path';
import { ObjectModelBuilder } from '../../../src/common/docBuilder/objectModelBuilder.js';

/**
 * A monitoring backup regenerates the object pages every night. glob lists the field and object files
 * in no fixed order, and the diagram followed it: the same model came out with its nodes, links and
 * linkStyle positions in another order, a change to commit and notify though nothing had changed.
 */
describe('object model diagram', () => {
  let dir: string;
  let previous: string;

  before(() => {
    previous = process.cwd();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'object-model-'));
    const objects = path.join(dir, 'force-app', 'main', 'default', 'objects');
    // Several objects and fields, so that glob's own order differs from the sorted one
    for (const objectName of ['Zeta__c', 'Beta__c', 'Alpha__c']) {
      fs.mkdirSync(path.join(objects, objectName, 'fields'), { recursive: true });
      fs.writeFileSync(
        path.join(objects, objectName, `${objectName}.object-meta.xml`),
        `<CustomObject><label>${objectName}</label></CustomObject>`
      );
      for (const fieldName of ['Zf__c', 'Mf__c', 'Af__c']) {
        fs.writeFileSync(
          path.join(objects, objectName, 'fields', `${fieldName}.field-meta.xml`),
          `<CustomField><type>Lookup</type><referenceTo>Account</referenceTo></CustomField>`
        );
      }
    }
    process.chdir(dir);
  });

  after(() => {
    process.chdir(previous);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('lists the objects and the links in the order of their file paths', async () => {
    const lines = (await new ObjectModelBuilder().buildObjectsMermaidSchema()).split('\n');
    assert.deepEqual(
      lines.filter((line) => line.includes('-->')),
      ['Alpha__c', 'Beta__c', 'Zeta__c'].flatMap((objectName) =>
        ['Af__c', 'Mf__c', 'Zf__c'].map((fieldName) => `${objectName} -->|${fieldName}| Account`)
      )
    );
    assert.deepEqual(
      lines.filter((line) => line.includes(':::')).map((line) => line.split('[')[0]),
      ['Alpha__c', 'Beta__c', 'Zeta__c', 'Account']
    );
  });
});
