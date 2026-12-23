/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { BACKUP_NOT_LISTED_ITEMS_FILE, checkTypesNotListed, FindTypesNotListedOptions } from '../../../src/common/monitoring/monitoringBackupMissingTypes.js';
import { parsePackageXmlFile } from '../../../src/common/utils/xmlUtils.js';

const commandThis = { ux: { log: () => { } } };

const PREVIOUS = {
  ApexClass: ['MyClass'],
  Flow: ['MyFlow', 'OtherFlow'],
  Report: ['MyFolder/MyReport'],
};

// An org that holds these items. Like the real one, it lists nothing for the types stored in folders.
function buildOptions(org: Record<string, string[]>, overrides: Partial<FindTypesNotListedOptions> = {}): FindTypesNotListedOptions {
  return {
    previousManifest: PREVIOUS,
    currentManifest: { ApexClass: ['MyClass'] },
    ignoredTypes: [],
    skipItems: {},
    skipNamespaces: [],
    listMetadata: async (type) => (type === 'Report' ? [] : (org[type] || []).map((fullName) => ({ fullName }))),
    readMetadata: async (type, names) => names.map((name) => ((org[type] || []).includes(name) ? { fullName: name } : {})),
    commandThis,
    ...overrides,
  };
}

describe('monitoringBackupMissingTypes', () => {
  let projectDir: string;
  let previousCwd: string;

  // The full mocha run resets the cwd between tests: change it in beforeEach
  beforeEach(() => {
    previousCwd = process.cwd();
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-missing-types-'));
    fs.mkdirSync(path.join(projectDir, 'manifest'));
    process.chdir(projectDir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('reports the types that the org still has, and writes their items', async () => {
    const res = await checkTypesNotListed(buildOptions(PREVIOUS));
    expect(res).to.deep.equal({ Flow: PREVIOUS.Flow, Report: PREVIOUS.Report });
    expect(await parsePackageXmlFile(BACKUP_NOT_LISTED_ITEMS_FILE)).to.deep.equal(res);
  });

  it('reports nothing for a type that the users emptied', async () => {
    expect(await checkTypesNotListed(buildOptions({ ApexClass: ['MyClass'] }))).to.deep.equal({});
    expect(fs.existsSync(BACKUP_NOT_LISTED_ITEMS_FILE)).to.be.false;
  });

  it('reports nothing for a type of which the org only lists items unknown to the last backup', async () => {
    expect(await checkTypesNotListed(buildOptions({ Flow: ['ignored_by_the_cli'] }))).to.deep.equal({});
  });

  it('reports nothing and asks nothing at the first backup', async () => {
    const fail = async () => {
      throw new Error('the org must not be asked');
    };
    const res = await checkTypesNotListed(buildOptions(PREVIOUS, { previousManifest: null, listMetadata: fail, readMetadata: fail }));
    expect(res).to.deep.equal({});
  });

  it('keeps reporting a type left out again, then stops once it is listed or emptied', async () => {
    await checkTypesNotListed(buildOptions(PREVIOUS));
    // The next backup compares with the incomplete list of this one
    const nextNight = { previousManifest: { ApexClass: ['MyClass'] } };
    expect(Object.keys(await checkTypesNotListed(buildOptions(PREVIOUS, nextNight)))).to.deep.equal(['Flow', 'Report']);
    const flowListed = { ...nextNight, currentManifest: { ApexClass: ['MyClass'], Flow: PREVIOUS.Flow } };
    expect(await checkTypesNotListed(buildOptions({ Flow: PREVIOUS.Flow }, flowListed))).to.deep.equal({});
    expect(fs.existsSync(BACKUP_NOT_LISTED_ITEMS_FILE)).to.be.false;
  });

  it('ignores what the backup does not retrieve', async () => {
    const previousManifest = {
      CustomLabels: ['CustomLabels'],
      Flow: ['MyFlow'],
      Layout: ['pkg__Obj__c-Layout'],
      Report: ['Private/A', 'Shared/B'],
    };
    const res = await checkTypesNotListed(
      buildOptions(previousManifest, {
        previousManifest,
        ignoredTypes: ['CustomLabels'],
        skipItems: { Flow: ['*'], Report: ['Private/*'] },
        skipNamespaces: ['pkg'],
      })
    );
    expect(res).to.deep.equal({ Report: ['Shared/B'] });
  });

  it('matches names whatever their encoding', async () => {
    const res = await checkTypesNotListed(
      buildOptions({ Layout: ['Account-Account (Marketing) Layout'] }, { previousManifest: { Layout: ['Account-Account %28Marketing%29 Layout'] } })
    );
    expect(Object.keys(res)).to.deep.equal(['Layout']);
  });

  it('does not report a type that the org can not be asked about, and never throws', async () => {
    const refuse = async () => {
      throw new Error('INVALID_TYPE');
    };
    expect(await checkTypesNotListed(buildOptions(PREVIOUS, { listMetadata: refuse, readMetadata: refuse }))).to.deep.equal({});
    fs.writeFileSync(BACKUP_NOT_LISTED_ITEMS_FILE, 'not xml <');
    expect(await checkTypesNotListed(buildOptions(PREVIOUS))).to.deep.equal({});
  });
});
