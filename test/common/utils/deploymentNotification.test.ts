import { expect } from 'chai';
// Enter the gitProvider import cycle through its barrel first (see promotionBranchUtils.test.ts)
import '../../../src/common/gitProvider/index.js';
import { NotifProvider } from '../../../src/common/notifProvider/index.js';
import { handlePostDeploymentNotifications } from '../../../src/common/utils/gitUtils.js';

// The notification of a merge that sent no metadata must not read like a full deployment
describe('Deployment notification of a Pull Request without metadata changes', () => {
  const originalPost = NotifProvider.postNotifications;
  let posted: any[] = [];

  beforeEach(() => {
    posted = [];
    (NotifProvider as any).postNotifications = async (message: any) => {
      posted.push(message);
    };
  });

  afterEach(() => {
    (NotifProvider as any).postNotifications = originalPost;
  });

  it('says that no metadata was deployed, and how to force it', async () => {
    await handlePostDeploymentNotifications(undefined, 'nobody@example.com', false, false, false, '', null, { metadataSkipped: true });
    expect(posted).to.have.length(1);
    expect(posted[0].type).to.equal('DEPLOYMENT');
    expect(posted[0].text).to.contain('(⚪ no metadata deployed)');
    expect(posted[0].text).to.not.contain('full deployment');
    expect(posted[0].text).to.contain('FORCE_DEPLOY');
  });

  it('keeps the deployment mode when metadata was deployed', async () => {
    await handlePostDeploymentNotifications(undefined, 'nobody@example.com', false, false, false, '', null, {});
    expect(posted[0].text).to.contain('(🌕 full deployment)');
    expect(posted[0].text).to.not.contain('no metadata deployed');
  });
});
