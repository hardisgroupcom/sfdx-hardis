import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { applyReplacementRules } from '../../../src/common/replacementRules/engine/ruleEngine.js';
import { selectPermanentRules } from '../../../src/common/replacementRules/engine/permanentRules.js';
import { mergeReplacementRules } from '../../../src/common/replacementRules/config/ruleConfig.js';
import { clearListMajorOrgsCache } from '../../../src/common/utils/orgConfigUtils.js';
import { ReplacementRule } from '../../../src/common/replacementRules/utils/types.js';

const APEX = `public class PaymentService {
    static final String HOST = 'https://pay-dev.example.com';
    static final String DOMAIN = 'legacy.example.com';
}
`;
const NAMED_CREDENTIAL = `<?xml version="1.0" encoding="UTF-8"?>
<NamedCredential xmlns="http://soap.sforce.com/2006/04/metadata">
    <endpoint>https://dev.example.com</endpoint>
    <label>Payment API</label>
</NamedCredential>
`;
const LIGHTNING_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<LightningExperienceSettings xmlns="http://soap.sforce.com/2006/04/metadata">
    <enableAuraSecStaticResCRUCPref>true</enableAuraSecStaticResCRUCPref>
    <enableS1DesktopEnabled>true</enableS1DesktopEnabled>
</LightningExperienceSettings>
`;
const FLOW = `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <areMetricsLoggedToDataCloud>false</areMetricsLoggedToDataCloud>
    <label>Get Cases</label>
</Flow>
`;
// AutomatedDealTracking: dropped in API 65. ExternalClientAppAdmin: introduced in API 58. NotInAnyList: unknown to sfdx-hardis
const PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<Profile xmlns="http://soap.sforce.com/2006/04/metadata">
    <custom>true</custom>
    <userPermissions>
        <enabled>true</enabled>
        <name>AutomatedDealTracking</name>
    </userPermissions>
    <userPermissions>
        <enabled>true</enabled>
        <name>ExternalClientAppAdmin</name>
    </userPermissions>
    <userPermissions>
        <enabled>true</enabled>
        <name>NotInAnyList</name>
    </userPermissions>
</Profile>
`;

describe('replacement rules - fixes for every org', () => {
  const rule = (fields: Partial<ReplacementRule>): ReplacementRule => ({
    id: 'r',
    type: 'text',
    files: '**/*.cls',
    find: 'a',
    value: 'b',
    ...fields,
  });
  const select = (
    projectRules: ReplacementRule[],
    options: { issue?: ReplacementRule[]; branchFiles?: { file: string; rules: ReplacementRule[] }[]; issueUnread?: boolean } = {}
  ) => {
    const sources: any[] = [{ origin: 'project', rules: projectRules }];
    if (options.issue) {
      sources.push({ origin: 'issue', rules: options.issue });
    }
    return selectPermanentRules(mergeReplacementRules(sources).rules, options.branchFiles || [], { issueUnread: options.issueUnread });
  };
  const reasonOf = (selection: ReturnType<typeof select>, id: string) => selection.skipped.find((skip) => skip.id === id)?.reason || 'kept';

  it('keeps the rules whose result is the same for every org and says why it leaves out the others', () => {
    const selection = select(
      [
        rule({ id: 'fixed-text' }),
        rule({ id: 'remove-element', type: 'xml-remove', files: '**/*.xml', xmlPath: 'Layout/platformActionList', find: undefined, value: undefined }),
        rule({ id: 'fixed-xml-value', type: 'xml-value', files: '**/*.xml', xmlPath: 'NamedCredential/label', find: undefined }),
        rule({ id: 'per-org', value: undefined, values: { uat: 'u', default: 'd' } }),
        rule({ id: 'secret', value: undefined, secret: 'MY_SECRET' }),
        rule({ id: 'filtered', includeTargetBranches: ['uat'] }),
        rule({ id: 'excluded', excludeTargetBranches: ['main'] }),
        rule({ id: 'turned-off', enabled: false }),
        rule({ id: 'in-branch-file' }),
        rule({ id: 'in-issue' }),
        rule({ id: 'grows', find: 'example.com', value: 'www.example.com' }),
        rule({ id: 'grows-regex', find: 'pay-[a-z]+', regex: true, value: 'pay-prod' }),
        rule({ id: 'regex-fixed', find: 'pay-[a-z]+\\.example', regex: true, value: 'pay.example' }),
      ],
      {
        issue: [{ id: 'in-issue', enabled: false }],
        branchFiles: [{ file: 'config/branches/.sfdx-hardis.uat.yml', rules: [{ id: 'in-branch-file', value: 'uat value' }] }],
      }
    );
    expect(reasonOf(selection, 'fixed-text')).to.equal('kept');
    expect(reasonOf(selection, 'remove-element')).to.equal('kept');
    expect(reasonOf(selection, 'fixed-xml-value')).to.equal('kept');
    expect(reasonOf(selection, 'regex-fixed')).to.equal('kept');
    expect(reasonOf(selection, 'per-org')).to.equal('values-per-branch');
    expect(reasonOf(selection, 'secret')).to.equal('secret');
    expect(reasonOf(selection, 'filtered')).to.equal('branch-filter');
    expect(reasonOf(selection, 'excluded')).to.equal('branch-filter');
    expect(reasonOf(selection, 'turned-off')).to.equal('disabled');
    expect(reasonOf(selection, 'in-branch-file')).to.equal('branch-file');
    expect(selection.skipped.find((skip) => skip.id === 'in-branch-file')?.detail).to.include('config/branches/.sfdx-hardis.uat.yml');
    expect(reasonOf(selection, 'in-issue')).to.equal('issue');
    expect(reasonOf(selection, 'grows')).to.equal('value-matches-find');
    expect(reasonOf(selection, 'grows-regex')).to.equal('value-matches-find');
    expect(selection.kept.find((item) => item.rule.id === 'fixed-text')?.value).to.equal('b');
  });

  it('keeps an invalid rule for the engine to report, instead of throwing on its regular expression', () => {
    const selection = select([rule({ id: 'bad-regex', find: 'pay-[', regex: true, value: 'pay' })]);
    expect(reasonOf(selection, 'bad-regex')).to.equal('kept');
  });

  it('leaves out the rules of the project when the issue could not be read, and keeps the built-in removals', () => {
    const selection = select([rule({ id: 'host-fix' })], { issueUnread: true });
    // The issue may turn it off or change it: never written for good without reading it
    expect(reasonOf(selection, 'host-fix')).to.equal('issue-unreadable');
    // Elements Salesforce dropped are removed whatever the issue says
    expect(reasonOf(selection, 'builtin-aura-static-res-pref')).to.equal('kept');
  });

  it('keeps only the built-in rules of elements Salesforce dropped, and never the agent running user', () => {
    const selection = select([]);
    const builtInReason = (id: string) => reasonOf(selection, id);
    // removedIn: kept whatever the API version
    expect(builtInReason('builtin-aura-static-res-pref')).to.equal('kept');
    expect(builtInReason('builtin-help-menu-settings')).to.equal('kept');
    // introducedIn: removing them from git would take them from the newer orgs too
    expect(builtInReason('builtin-flow-ends')).to.equal('introduced-in');
    expect(builtInReason('builtin-flow-metrics-data-cloud')).to.equal('introduced-in');
    expect(builtInReason('builtin-unknown-user-permissions')).to.equal('kept');
    expect(builtInReason('builtin-agent-running-user')).to.equal('org-dependent');
    // Off by default
    expect(builtInReason('builtin-flow-upsert')).to.equal('disabled');
    // A built-in rule changed in a branch file depends on the branch
    const changedInBranch = select([], { branchFiles: [{ file: 'config/branches/.sfdx-hardis.main.yml', rules: [{ id: 'builtin-aura-static-res-pref', enabled: false }] }] });
    expect(reasonOf(changedInBranch, 'builtin-aura-static-res-pref')).to.equal('branch-file');
  });

  describe('engine', () => {
    let previousCwd: string;
    let projectDir: string;
    const files = {
      apex: 'force-app/main/default/classes/PaymentService.cls',
      namedCredential: 'force-app/main/default/namedCredentials/Payment_API.namedCredential-meta.xml',
      settings: 'force-app/main/default/settings/LightningExperience.settings-meta.xml',
      flow: 'force-app/main/default/flows/Get_Cases.flow-meta.xml',
      profile: 'force-app/main/default/profiles/Sales.profile-meta.xml',
    };
    const read = (file: string) => fs.readFileSync(path.join(projectDir, file), 'utf8');
    const write = (file: string, content: string) => {
      fs.mkdirSync(path.dirname(path.join(projectDir, file)), { recursive: true });
      fs.writeFileSync(path.join(projectDir, file), content);
    };

    beforeEach(() => {
      previousCwd = process.cwd();
      projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfdx-hardis-rr-permanent-'));
      // An old source API version: the elements Salesforce dropped are removed anyway
      write('sfdx-project.json', JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '60.0' }));
      write(files.apex, APEX);
      write(files.namedCredential, NAMED_CREDENTIAL);
      write(files.settings, LIGHTNING_SETTINGS);
      write(files.flow, FLOW);
      write(files.profile, PROFILE);
      write('config/branches/.sfdx-hardis.uat.yml', `targetUsername: uat@example.com
replacementRules:
  - id: legacy-domain
    value: uat.example.com
  - id: warehouse-url
    value: https://uat.example.com
`);
      write('config/.sfdx-hardis.yml', `projectName: test
replacementRules:
  - id: payment-host
    type: text
    files: "**/classes/*.cls"
    find: https://pay-dev.example.com
    value: https://pay.example.com
  - id: legacy-domain
    type: text
    files: "**/classes/*.cls"
    find: legacy.example.com
    value: new.example.com
  - id: warehouse-url
    type: xml-value
    files: "**/namedCredentials/*.namedCredential-meta.xml"
    xmlPath: NamedCredential/endpoint
  - id: endpoint-per-org
    type: xml-value
    files: "**/namedCredentials/*.namedCredential-meta.xml"
    xmlPath: NamedCredential/endpoint
    values:
      uat: https://uat.example.com
      default: https://sandbox.example.com
`);
      process.chdir(projectDir);
      clearListMajorOrgsCache();
    });

    afterEach(() => {
      process.chdir(previousCwd);
      clearListMajorOrgsCache();
      fs.rmSync(projectDir, { recursive: true, force: true });
    });

    it('writes the fixes for every org for good and leaves the rules of each org to the deployments', async () => {
      const session = await applyReplacementRules({ targetBranch: null, write: true, persist: true, permanent: true, readIssue: false });
      const report = session.report;
      expect(report.target.label).to.equal('every org');
      expect(report.target.apiVersion).to.equal(null);
      // Fixed text rule applied, the rule changed in a branch file left out
      expect(read(files.apex)).to.include('https://pay.example.com');
      expect(read(files.apex)).to.include('legacy.example.com');
      // Value per org: left to the deployments
      expect(read(files.namedCredential)).to.equal(NAMED_CREDENTIAL);
      // Dropped by Salesforce in API 68: removed although the project is on API 60
      expect(read(files.settings)).to.not.include('enableAuraSecStaticResCRUCPref');
      expect(read(files.settings)).to.include('enableS1DesktopEnabled');
      // Introduced in API 63: kept, the newer orgs need it
      expect(read(files.flow)).to.equal(FLOW);
      // Only the user permission Salesforce dropped goes
      expect(read(files.profile)).to.not.include('AutomatedDealTracking');
      expect(read(files.profile)).to.include('ExternalClientAppAdmin');
      expect(read(files.profile)).to.include('NotInAnyList');
      expect(report.appliedRules.map((rule) => rule.id).sort()).to.deep.equal(['builtin-aura-static-res-pref', 'builtin-unknown-user-permissions', 'payment-host']);
      const settingsResult = report.results.find((result) => result.ruleId === 'builtin-aura-static-res-pref' && result.status === 'changed');
      expect(settingsResult?.detail).to.equal('1 elements removed: Salesforce dropped them: enableAuraSecStaticResCRUCPref');
      const skipped = new Map((report.skippedRules || []).map((skip) => [skip.id, skip.reason]));
      expect(skipped.get('legacy-domain')).to.equal('branch-file');
      expect(skipped.get('endpoint-per-org')).to.equal('values-per-branch');
      expect(skipped.get('builtin-flow-metrics-data-cloud')).to.equal('introduced-in');
      // Its value comes from a branch file: left to the deployments, not reported as invalid
      expect(skipped.get('warehouse-url')).to.equal('branch-file');
      expect(report.warnings.map((warning) => warning.kind)).to.deep.equal([]);
      // Nothing to restore: the files stay changed
      expect(session.restore()).to.equal(0);
      expect(read(files.apex)).to.include('https://pay.example.com');
      // A second run finds nothing left to change
      const second = await applyReplacementRules({ targetBranch: null, write: true, persist: true, permanent: true, readIssue: false });
      expect(second.report.appliedRules).to.deep.equal([]);
    });

    it('leaves no backup behind for the next deployment to restore', async () => {
      await applyReplacementRules({ targetBranch: null, write: true, persist: true, permanent: true, readIssue: false });
      const pointers = fs.readdirSync(os.tmpdir()).filter((file) => file.startsWith('sfdx-hardis-replacement-rules-'));
      const { restoreLeftoverReplacementFiles } = await import('../../../src/common/replacementRules/engine/fileBackup.js');
      expect(restoreLeftoverReplacementFiles(), pointers.join(', ')).to.equal(0);
      expect(read(files.apex)).to.include('https://pay.example.com');
    });
  });
});
