import { expect } from 'chai';
import { execFileSync } from 'child_process';
import * as os from 'os';
import * as path from 'path';
import {
  finalizeDeploymentComponentsReport,
  getDeploymentComponentsReportState,
  resetDeploymentComponentsReport,
} from '../../../src/common/utils/deploymentComponentsReport.js';
import { removeItemsIdenticalInOrg, resolveDeployOnChangeFile } from '../../../src/common/utils/deployOnChangeUtils.js';
import fs from '../../../src/common/utils/fsUtils.js';
import { parsePackageXmlFile } from '../../../src/common/utils/xmlUtils.js';

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS = 'xmlns="http://soap.sforce.com/2006/04/metadata"';
const CLASS_META = `${XML}<ApexClass ${NS}>\n    <apiVersion>62.0</apiVersion>\n    <status>Active</status>\n</ApexClass>\n`;
const LWC_META = `${XML}<LightningComponentBundle ${NS}>\n    <apiVersion>62.0</apiVersion>\n</LightningComponentBundle>\n`;

type Files = Record<string, string | Buffer>;

function apexClass(name: string, body: string): Files {
  return { [`classes/${name}.cls`]: body, [`classes/${name}.cls-meta.xml`]: CLASS_META };
}

function labels(values: Record<string, string>): string {
  const items = Object.entries(values).map(
    ([name, value]) => `    <labels>\n        <fullName>${name}</fullName>\n        <language>en_US</language>\n        <value>${value}</value>\n    </labels>\n`
  );
  return `${XML}<CustomLabels ${NS}>\n${items.join('')}</CustomLabels>\n`;
}

function field(name: string, label: string): string {
  return `${XML}<CustomField ${NS}>\n    <fullName>${name}</fullName>\n    <label>${label}</label>\n</CustomField>\n`;
}

function packageXml(types: Record<string, string[]>): string {
  const blocks = Object.entries(types).map(
    ([type, members]) => `  <types>\n${members.map((member) => `    <members>${member}</members>\n`).join('')}    <name>${type}</name>\n  </types>\n`
  );
  return `${XML}<Package ${NS}>\n${blocks.join('')}  <version>62.0</version>\n</Package>\n`;
}

async function writeFiles(root: string, files: Files): Promise<void> {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    await fs.ensureDir(path.dirname(target));
    await fs.writeFile(target, content);
  }
}

describe('package-deploy-on-change-only.xml', () => {
  const previousDirectory = process.cwd();
  const variables = ['SKIP_PACKAGE_DEPLOY_ON_CHANGE', 'PACKAGE_DEPLOY_ON_CHANGE_ONLY_PATH'];
  let previousValues: (string | undefined)[];
  let projectDir: string;

  beforeEach(async () => {
    projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deploy-on-change-'));
    await writeFiles(projectDir, {
      'sfdx-project.json': JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '62.0' }),
    });
    previousValues = variables.map((name) => process.env[name]);
    variables.forEach((name) => delete process.env[name]);
    process.chdir(projectDir);
    resetDeploymentComponentsReport();
  });

  afterEach(async () => {
    process.chdir(previousDirectory);
    variables.forEach((name, index) => {
      if (previousValues[index] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = previousValues[index];
      }
    });
    resetDeploymentComponentsReport();
    await fs.remove(projectDir);
  });

  /** Run the filtering with a fake org, and return what is left in the package.xml */
  async function run(options: {
    repository: Files;
    org: Files;
    deployed: Record<string, string[]>;
    listed?: Record<string, string[]>;
    deletedBefore?: Record<string, string[]>;
    result?: any;
  }): Promise<{ left: Record<string, string[]>; removed: boolean; commands: string[] }> {
    await writeFiles(path.join(projectDir, 'force-app/main/default'), options.repository);
    await writeFiles(projectDir, {
      'manifest/package.xml': packageXml(options.deployed),
      'manifest/package-deploy-on-change-only.xml': packageXml(options.listed || options.deployed),
    });
    const commands: string[] = [];
    if (options.deletedBefore) {
      await writeFiles(projectDir, { 'manifest/preDestructiveChanges.xml': packageXml(options.deletedBefore) });
    }
    const removed = await removeItemsIdenticalInOrg({
      deployOnChangeFile: path.resolve('manifest/package-deploy-on-change-only.xml'),
      packageXmlFiles: [path.resolve('manifest/package.xml')],
      preDestructiveChanges: options.deletedBefore ? 'manifest/preDestructiveChanges.xml' : undefined,
      targetUsername: 'user@example.com',
      commandThis: null,
      runners: {
        retrieve: async (command, cwd) => {
          commands.push(command);
          await writeFiles(path.join(cwd, 'force-app/main/default'), options.org);
          return options.result || { status: 0, result: { files: [] } };
        },
      },
    });
    const content = await parsePackageXmlFile('manifest/package.xml');
    const left = Object.fromEntries(Object.entries(content).filter(([, members]) => (members as string[]).length > 0)) as Record<string, string[]>;
    return { left, removed, commands };
  }

  const notFound = (type: string, name: string) => ({
    status: 0,
    result: { files: [{ fullName: name, type, state: 'Failed', error: `Entity of type '${type}' named '${name}' cannot be found` }] },
  });

  describe('resolveDeployOnChangeFile()', () => {
    const listed = packageXml({ ApexClass: ['A'] });

    // The branch configuration is read, so the project must be a git repository
    beforeEach(() => {
      execFileSync('git', ['init', '--quiet'], { cwd: projectDir });
    });

    it('returns null when the project has no such file', async () => {
      expect(await resolveDeployOnChangeFile(null)).to.equal(null);
    });

    it('finds the former name, and prefers the current one', async () => {
      await writeFiles(projectDir, { 'manifest/packageDeployOnChange.xml': listed });
      expect(path.basename((await resolveDeployOnChangeFile(null)) || '')).to.equal('packageDeployOnChange.xml');
      await writeFiles(projectDir, { 'manifest/package-deploy-on-change-only.xml': listed });
      expect(path.basename((await resolveDeployOnChangeFile(null)) || '')).to.equal('package-deploy-on-change-only.xml');
    });

    it('uses the file of the variable, and refuses one that does not exist', async () => {
      await writeFiles(projectDir, { 'manifest/custom.xml': listed });
      process.env.PACKAGE_DEPLOY_ON_CHANGE_ONLY_PATH = 'manifest/custom.xml';
      expect(await resolveDeployOnChangeFile(null)).to.equal('manifest/custom.xml');
      process.env.PACKAGE_DEPLOY_ON_CHANGE_ONLY_PATH = 'manifest/none.xml';
      const error = await resolveDeployOnChangeFile(null).catch((e) => e);
      expect(error).to.be.instanceOf(Error);
      expect(error.message).to.contain('manifest/none.xml');
    });

    it('refuses a file that lists Profiles, unless the file is skipped', async () => {
      await writeFiles(projectDir, { 'manifest/package-deploy-on-change-only.xml': packageXml({ ApexClass: ['A'], Profile: ['*'] }) });
      const error = await resolveDeployOnChangeFile(null).catch((e) => e);
      expect(error).to.be.instanceOf(Error);
      expect(error.message).to.contain('package-deploy-on-change-only.xml');
      process.env.SKIP_PACKAGE_DEPLOY_ON_CHANGE = 'true';
      expect(await resolveDeployOnChangeFile(null)).to.equal(null);
    });
  });

  describe('removeItemsIdenticalInOrg()', () => {
    it('removes the identical items, keeps the different and the new ones', async () => {
      const result = await run({
        repository: { ...apexClass('Same', 'class Same {}\n'), ...apexClass('Changed', 'class Changed { Integer a; }\n'), ...apexClass('Fresh', 'class Fresh {}\n') },
        org: { ...apexClass('Same', 'class Same {}\r\n'), ...apexClass('Changed', 'class Changed {}\n') },
        deployed: { ApexClass: ['Same', 'Changed', 'Fresh'] },
        result: notFound('ApexClass', 'Fresh'),
      });
      expect(result.removed).to.equal(true);
      expect(result.left).to.deep.equal({ ApexClass: ['Changed', 'Fresh'] });
      expect(result.commands).to.have.length(1);
      expect(result.commands[0]).to.contain('-o user@example.com');
    });

    it('does not contact the org when no listed item is deployed', async () => {
      const result = await run({
        repository: apexClass('A', 'class A {}\n'),
        org: {},
        deployed: { ApexClass: ['A'] },
        listed: { ApexClass: ['Other_*'], Flow: ['*'] },
      });
      expect(result).to.deep.equal({ left: { ApexClass: ['A'] }, removed: false, commands: [] });
    });

    it('compares only the listed items, with wildcards', async () => {
      const files = { ...apexClass('Prod_A', 'class Prod_A {}\n'), ...apexClass('Other', 'class Other {}\n') };
      const result = await run({ repository: files, org: files, deployed: { ApexClass: ['Prod_A', 'Other'] }, listed: { ApexClass: ['Prod_*'] } });
      expect(result.left).to.deep.equal({ ApexClass: ['Other'] });
    });

    it('ignores the indentation and the order of different XML elements', async () => {
      const reordered = `${XML}<ApexClass ${NS}><status>Active</status>\r\n<apiVersion>62.0</apiVersion></ApexClass>`;
      const result = await run({
        repository: apexClass('A', 'class A {}\n'),
        org: { 'classes/A.cls': 'class A {}\n', 'classes/A.cls-meta.xml': reordered },
        deployed: { ApexClass: ['A'] },
      });
      expect(result.left).to.deep.equal({});
    });

    it('deploys a higher API version, not a lower one, and ignores the XML header', async () => {
      const meta = (version: string, status: string) =>
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<ApexClass ${NS}>\n    <apiVersion>${version}</apiVersion>\n    <status>${status}</status>\n</ApexClass>\n`;
      const org = (version: string, status = 'Active') => ({ 'classes/A.cls': 'class A {}\n', 'classes/A.cls-meta.xml': meta(version, status) });
      const deployed = { ApexClass: ['A'] };
      // The class of the repository is in version 62.0
      const repository = apexClass('A', 'class A {}\n');
      expect((await run({ repository, org: org('62.0'), deployed })).left).to.deep.equal({});
      expect((await run({ repository, org: org('64.0'), deployed })).left).to.deep.equal({});
      expect((await run({ repository, org: org('58.0'), deployed })).left).to.deep.equal(deployed);
      expect((await run({ repository, org: org('64.0', 'Inactive'), deployed })).left).to.deep.equal(deployed);
    });

    it('does not deploy an activated User Access Policy again, unless its content changed', async () => {
      const policy = (label: string, status: string, empty = '') =>
        `${XML}<UserAccessPolicy ${NS} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n${empty}    <masterLabel>${label}</masterLabel>\n    <status>${status}</status>\n</UserAccessPolicy>\n`;
      const file = 'useraccesspolicies/Sales.useraccesspolicy-meta.xml';
      const org = { [file]: policy('Sales', 'Active', '    <booleanFilter xsi:nil="true"/>\n') };
      const deployed = { UserAccessPolicy: ['Sales'] };
      expect((await run({ repository: { [file]: policy('Sales', 'Design') }, org, deployed })).left).to.deep.equal({});
      expect((await run({ repository: { [file]: policy('Sales team', 'Design') }, org, deployed })).left).to.deep.equal(deployed);
    });

    it('sees a value where only a space changed, and ignores the XML comments', async () => {
      const file = 'flows/Join.flow-meta.xml';
      const flow = (separator: string, comment = '') =>
        `${XML}${comment}<Flow ${NS}>\n    ${comment}<constants>\n        <name>Separator</name>\n        <value>\n            <stringValue>${separator}</stringValue>\n        </value>\n    </constants>\n    <label>Join</label>\n</Flow>\n`;
      const deployed = { Flow: ['Join'] };
      expect((await run({ repository: { [file]: flow(' ') }, org: { [file]: flow('') }, deployed })).left).to.deep.equal(deployed);
      expect((await run({ repository: { [file]: flow(' ', '<!-- note -->') }, org: { [file]: flow(' ') }, deployed })).left).to.deep.equal({});
    });

    describe('equivalent XML', () => {
      const NIL = '<description xsi:nil="true"/>';
      const EMPTY = '<description/>';
      const value = (text: string) => `<description>${text}</description>`;
      const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
      // An item that has its own file, and one written in the file of its parent
      const itemKinds: { name: string; file: string; deployed: Record<string, string[]>; content: (tags: string) => string }[] = [
        {
          name: 'Flow',
          file: 'flows/Join.flow-meta.xml',
          deployed: { Flow: ['Join'] },
          content: (tags: string) => `${XML}<Flow ${NS} ${XSI}>\n    <label>Join</label>\n    ${tags}\n</Flow>\n`,
        },
        {
          name: 'sharing rule',
          file: 'sharingRules/Account.sharingRules-meta.xml',
          deployed: { SharingOwnerRule: ['Account.R1'] },
          content: (tags: string) =>
            `${XML}<SharingRules ${NS} ${XSI}>\n    <sharingOwnerRules>\n        <fullName>R1</fullName>\n        ${tags}\n    </sharingOwnerRules>\n</SharingRules>\n`,
        },
      ];
      const cases: { title: string; repository: string; org: string; same: boolean }[] = [
        { title: 'a character written as a code', repository: value('it&#39;s &#233;t&#xE9;'), org: value("it's été"), same: true },
        { title: 'a line ending written as a code', repository: value('a&#xD;\nb'), org: value('a\nb'), same: true },
        { title: 'the text of a code', repository: value('&amp;#39;'), org: value("'"), same: false },
        { title: 'an empty tag that only the org has', repository: '', org: EMPTY, same: true },
        { title: 'an empty tag that only the repository has', repository: EMPTY, org: '', same: false },
        { title: 'a nil tag that only the org has', repository: '', org: NIL, same: true },
        { title: 'a nil tag that only the repository has', repository: NIL, org: '', same: true },
        { title: 'an empty tag and a nil tag', repository: EMPTY, org: NIL, same: true },
        { title: 'a value that the org does not have', repository: value('a'), org: NIL, same: false },
        { title: 'a value to clear in the org', repository: EMPTY, org: value('a'), same: false },
        { title: 'a value that only the org has', repository: '', org: value('a'), same: false },
        { title: 'a space that only the org has', repository: '', org: value(' '), same: false },
        { title: 'a space at the end of a value', repository: value('a '), org: value('a'), same: false },
        { title: 'an empty tag inside a tag that only the org has', repository: '<a><b>1</b></a>', org: '<a><b>1</b><c/></a>', same: true },
        { title: 'one more empty repeated tag', repository: '<a>1</a>', org: '<a>1</a><a/>', same: false },
        {
          title: 'a changed value on a tag with an attribute',
          repository: '<description xml:space="preserve">a</description>',
          org: '<description xml:space="preserve">b</description>',
          same: false,
        },
      ];
      for (const { name, file, deployed, content } of itemKinds) {
        for (const { title, repository, org, same } of cases) {
          it(`${same ? 'ignores' : 'deploys'} ${title} (${name})`, async () => {
            const result = await run({ repository: { [file]: content(repository) }, org: { [file]: content(org) }, deployed });
            expect(result.left).to.deep.equal(same ? {} : deployed);
          });
        }
      }
    });

    it('deploys a list view that the org still shares with all internal users', async () => {
      const file = 'objects/Account/listViews/Mine.listView-meta.xml';
      const view = (sharedTo: string) =>
        `${XML}<ListView ${NS}>\n    <fullName>Mine</fullName>\n    <label>Mine</label>\n    <sharedTo>\n        ${sharedTo}\n        <role>CEO</role>\n    </sharedTo>\n</ListView>\n`;
      const all = '<allInternalUsers></allInternalUsers>';
      const deployed = { ListView: ['Account.Mine'] };
      expect((await run({ repository: { [file]: view('') }, org: { [file]: view(all) }, deployed })).left).to.deep.equal(deployed);
      expect((await run({ repository: { [file]: view(all) }, org: { [file]: view('') }, deployed })).left).to.deep.equal(deployed);
      expect((await run({ repository: { [file]: view(all) }, org: { [file]: view('<allInternalUsers/>') }, deployed })).left).to.deep.equal({});
    });

    it('compares a child item whose name has a character written as a code', async () => {
      const file = 'workflows/Account.workflow-meta.xml';
      const rule = (name: string, active: boolean) => `    <rules>\n        <fullName>${name}</fullName>\n        <active>${active}</active>\n    </rules>\n`;
      const workflow = (...rules: string[]) => `${XML}<Workflow ${NS}>\n${rules.join('')}</Workflow>\n`;
      const deployed = { Workflow: ['Account'] };
      const repository = { [file]: workflow(rule('Priorit&#233;', true)) };
      for (const name of ['Priorit&#233;', 'Priorit&#xE9;', 'Priorité']) {
        // A rule that only the org has is no difference
        expect((await run({ repository, org: { [file]: workflow(rule(name, true), rule('Other', true)) }, deployed })).left).to.deep.equal({});
        expect((await run({ repository, org: { [file]: workflow(rule(name, false)) }, deployed })).left).to.deep.equal(deployed);
      }
    });

    it('ignores the indentation of a file that holds only an API version', async () => {
      const bundle = (meta: string): Files => ({ 'lwc/card/card.js': 'export default 1;\n', 'lwc/card/card.js-meta.xml': meta });
      const compactMeta = `${XML}<LightningComponentBundle ${NS}><apiVersion>62.0</apiVersion></LightningComponentBundle>`;
      const result = await run({ repository: bundle(LWC_META), org: bundle(compactMeta), deployed: { LightningComponentBundle: ['card'] } });
      expect(result.left).to.deep.equal({});
    });

    it('compares a custom label alone, not the whole labels file', async () => {
      const result = await run({
        repository: { 'labels/CustomLabels.labels-meta.xml': labels({ One: '1', Two: '2', Three: '3' }) },
        org: { 'labels/CustomLabels.labels-meta.xml': labels({ One: '1', Two: 'old' }) },
        deployed: { CustomLabel: ['One', 'Two'] },
      });
      expect(result.left).to.deep.equal({ CustomLabel: ['Two'] });
    });

    it('compares the fields of a deployed object, whatever fields only the org has', async () => {
      const object = `${XML}<CustomObject ${NS}>\n    <label>Car</label>\n</CustomObject>\n`;
      const org = {
        'objects/Car__c/Car__c.object-meta.xml': object,
        'objects/Car__c/fields/Color__c.field-meta.xml': field('Color__c', 'Color'),
        'objects/Car__c/fields/Org_Only__c.field-meta.xml': field('Org_Only__c', 'Org only'),
      };
      const repository = (label: string) => ({
        'objects/Car__c/Car__c.object-meta.xml': object,
        'objects/Car__c/fields/Color__c.field-meta.xml': field('Color__c', label),
      });
      expect((await run({ repository: repository('Paint'), org, deployed: { CustomObject: ['Car__c'] } })).left).to.deep.equal({ CustomObject: ['Car__c'] });
      expect((await run({ repository: repository('Color'), org, deployed: { CustomObject: ['Car__c'] } })).left).to.deep.equal({});
    });

    it('compares a parent and its children when the package lists both', async () => {
      const file = 'sharingRules/Account.sharingRules-meta.xml';
      const rules = (values: Record<string, string>) =>
        `${XML}<SharingRules ${NS}>\n${Object.entries(values).map(([name, label]) => `    <sharingOwnerRules>\n        <fullName>${name}</fullName>\n        <label>${label}</label>\n    </sharingOwnerRules>\n`).join('')}</SharingRules>\n`;
      const deployed = { SharingOwnerRule: ['Account.R1', 'Account.R2'], SharingRules: ['Account'] };
      const repository = { [file]: rules({ R1: 'One', R2: 'Two' }) };
      // A rule that only the org has is not removed by a deployment
      expect((await run({ repository, org: { [file]: rules({ Org: 'Org', R2: 'Two', R1: 'One' }) }, deployed })).left).to.deep.equal({});
      expect((await run({ repository, org: { [file]: rules({ R1: 'One', R2: 'Old' }) }, deployed })).left).to.deep.equal({ SharingOwnerRule: ['Account.R2'], SharingRules: ['Account'] });
      expect((await run({ repository, org: { [file]: rules({ R1: 'One' }) }, deployed })).left).to.deep.equal({ SharingOwnerRule: ['Account.R2'], SharingRules: ['Account'] });
    });

    it('keeps the identical items that preDestructiveChanges.xml deletes before the deployment', async () => {
      const files = { ...apexClass('Recreated', 'class Recreated {}\n'), ...apexClass('Same', 'class Same {}\n') };
      const result = await run({ repository: files, org: files, deployed: { ApexClass: ['Recreated', 'Same'] }, deletedBefore: { ApexClass: ['Recreated'] } });
      expect(result.left).to.deep.equal({ ApexClass: ['Recreated'] });
    });

    it('sees a file only one side of a bundle has, except the local tests', async () => {
      const bundle = { 'lwc/card/card.js': 'export default 1;\n', 'lwc/card/card.js-meta.xml': LWC_META };
      const withTests = { ...bundle, 'lwc/card/__tests__/card.test.js': 'it();\n' };
      const deployed = { LightningComponentBundle: ['card'] };
      expect((await run({ repository: withTests, org: bundle, deployed })).left).to.deep.equal({});
      expect((await run({ repository: withTests, org: { ...bundle, 'lwc/card/card.css': 'a {}\n' }, deployed })).left).to.deep.equal(deployed);
    });

    it('compares a binary file byte by byte', async () => {
      const resource = (bytes: number[]): Files => ({
        'staticresources/Logo.png': Buffer.from(bytes),
        'staticresources/Logo.resource-meta.xml': `${XML}<StaticResource ${NS}>\n    <contentType>image/png</contentType>\n</StaticResource>\n`,
      });
      const deployed = { StaticResource: ['Logo'] };
      expect((await run({ repository: resource([137, 80, 255]), org: resource([137, 80, 254]), deployed })).left).to.deep.equal(deployed);
      expect((await run({ repository: resource([137, 80, 255]), org: resource([137, 80, 255]), deployed })).left).to.deep.equal({});
    });

    it('leaves an item without source file in the package', async () => {
      const result = await run({ repository: {}, org: {}, deployed: { ApexClass: ['Ghost'] } });
      expect(result.left).to.deep.equal({ ApexClass: ['Ghost'] });
    });

    it('stops when an item can not be compared, and leaves the package untouched', async () => {
      const files = { ...apexClass('Same', 'class Same {}\n'), ...apexClass('Lost', 'class Lost {}\n') };
      const error = await run({
        repository: files,
        org: apexClass('Same', 'class Same {}\n'),
        deployed: { ApexClass: ['Same', 'Lost'] },
        result: { status: 1, message: 'INVALID_SESSION_ID' },
      }).catch((e) => e);
      expect(error).to.be.instanceOf(Error);
      expect(error.message).to.contain('ApexClass:Lost').and.to.contain('INVALID_SESSION_ID').and.not.to.contain('ApexClass:Same');
      expect(await parsePackageXmlFile('manifest/package.xml')).to.deep.equal({ ApexClass: ['Same', 'Lost'] });
    });

    it('gives the reason of a retrieve that failed, as execSfdxJson and Salesforce return it', async () => {
      const failWith = async (result: any) => (await run({ repository: apexClass('Lost', 'class Lost {}\n'), org: {}, deployed: { ApexClass: ['Lost'] }, result }).catch((e) => e)).message;
      const errorMessage = `[sfdx-hardis][ERROR] Error processing command\n${JSON.stringify({ status: 1, name: 'X', message: 'Session expired' })}\n`;
      expect(await failWith({ status: 1, errorMessage })).to.contain('ApexClass:Lost').and.to.contain('\nSession expired');
      expect(await failWith({ status: 1, errorMessage: 'spawn error' })).to.contain('spawn error');
      expect(await failWith({ status: 0, result: { files: [], messages: [{ problem: 'No access to ApexClass' }] } })).to.contain('No access to ApexClass');
    });

    it('reports the identical items in the components report and in the Pull Request comment', async () => {
      const files = apexClass('Same', 'class Same {}\n');
      await run({ repository: files, org: files, deployed: { ApexClass: ['Same'] } });
      expect([...getDeploymentComponentsReportState().identicalInOrg.keys()]).to.deep.equal(['ApexClass:Same']);
      const report = await finalizeDeploymentComponentsReport(true);
      expect(report.deployOnChangeMarkdown).to.contain('Already identical in the target org (1)');
      expect(report.deployOnChangeMarkdown).to.contain('1 component will not be deployed');
      expect(await fs.readFile('hardis-report/deployment-components.csv', 'utf8')).to.match(/ApexClass.Same.Identical in org/);
    });
  });
});
