import { expect } from 'chai';
import '../../../src/common/gitProvider/index.js';
import { buildReleaseNotesMarkdown, type ReleaseNotesData } from '../../../src/common/utils/releaseNotesUtils.js';
import { buildExternalTestStateEntry } from '../../../src/common/externalTestProvider/utils/externalTestStateUtils.js';

function releaseData(externalTests: ReleaseNotesData['externalTests']): ReleaseNotesData {
  return {
    scope: { fromCommit: 'a', toCommit: 'b', targetBranch: 'uat', mode: 'post' },
    pullRequests: [],
    tickets: [],
    metadataChanges: { added: {}, deleted: {}, addedCount: 0, deletedCount: 0 },
    deploymentActions: [],
    externalTests,
    contributors: [],
    ticketToPrs: new Map(),
    prToTickets: new Map(),
  };
}

describe('release notes: external tests', () => {
  it('lists the latest result of each external test on the target org, and the tests its run ran', async () => {
    const entry = buildExternalTestStateEntry(
      {
        id: 'e2e',
        label: 'End to end',
        provider: 'testzeus',
        providerLabel: 'TestZeus',
        when: 'post-deploy',
        mode: 'trigger',
        environment: 'helios_uat',
        branch: 'uat',
        status: 'failed',
        blocking: false,
        allowFailure: false,
        runs: [{ id: 'sr1', url: 'https://tz.example/test-suite-runs/sr1' }],
        ticketsWithoutTests: [],
        tests: [
          {
            name: 'smoke',
            suite: 'smoke',
            status: 'failed',
            children: [
              { name: 'Login', status: 'passed', durationSeconds: 75, run: { id: 'r1', url: 'https://tz.example/test-runs/r1' } },
              { name: 'Create quote', status: 'failed', finishedAt: '2026-12-01 10:00:38.638Z' },
            ],
          },
        ],
      },
      { orgBranch: 'uat', prNumber: 4 }
    );
    const markdown = await buildReleaseNotesMarkdown(releaseData([entry]), '2026-12-01');
    expect(markdown).to.contain('## External tests');
    expect(markdown).to.contain('| End to end | post-deploy | TestZeus | ❌ failed | 1 passed, 1 failed | [');
    expect(markdown).to.contain('(https://tz.example/test-suite-runs/sr1)');
    expect(markdown).to.contain('| ❌ | Create quote | smoke |  | 2026-12-01 10:00 UTC |');
    expect(markdown).to.contain('| ✅ | [Login](https://tz.example/test-runs/r1) | smoke | 1m 15s |  |');
  });

  it('says no result was recorded, and has no section when the project declares no test tool', async () => {
    expect(await buildReleaseNotesMarkdown(releaseData([]), '2026-12-01')).to.contain('No results recorded');
    expect(await buildReleaseNotesMarkdown(releaseData(null), '2026-12-01')).not.to.contain('## External tests');
  });
});
