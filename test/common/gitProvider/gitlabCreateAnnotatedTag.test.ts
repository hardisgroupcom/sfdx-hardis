import { expect } from 'chai';
// Load the barrel first: gitProvider modules take part in a pre-existing import cycle
import '../../../src/common/gitProvider/index.js';
import { GitlabProvider } from '../../../src/common/gitProvider/gitlab.js';

// A refused name must read as "taken", so the deployment job tries the next version. Some servers
// answer an HTML page instead of the GitLab message: the tag itself is then looked up.
describe('GitlabProvider.createAnnotatedTag', () => {
  const REPOSITORY = { remoteUrl: 'https://gitlab.example.com/group/sub/project.git', token: 'x' };
  const REQUEST = { name: 'v1.2.0-rc.1', commitSha: 'abc123', message: 'sfdx-hardis release version v1.2.0-rc.1' };
  const HTML_PAGE = '<html><body>You are being <a href="https://gitlab.example.com/users/sign_in">redirected</a>.</body></html>';

  const refusal = (message: string, status?: number) =>
    Object.assign(new Error(message), status ? { cause: { description: message, response: { status } } } : {});

  // A provider whose tag creation fails with this error, on a project that has these tags
  const buildProvider = (error: Error | null, existingTags: string[]) => {
    const provider: any = new GitlabProvider(REPOSITORY);
    const lookups: string[] = [];
    provider.gitlabApi = {
      Tags: {
        create: async () => {
          if (error) {
            throw error;
          }
          return {};
        },
        show: async (_projectId: string, name: string) => {
          lookups.push(name);
          if (!existingTags.includes(name)) {
            throw refusal(HTML_PAGE, 404);
          }
          return { name };
        },
      },
    };
    return { provider: provider as GitlabProvider, lookups };
  };

  const failureOf = async (provider: GitlabProvider): Promise<Error | null> => {
    try {
      await provider.createAnnotatedTag(REQUEST);
      return null;
    } catch (e: any) {
      return e;
    }
  };

  it('creates the tag', async () => {
    const { provider } = buildProvider(null, []);
    const result = await provider.createAnnotatedTag(REQUEST);
    expect(result.created).to.equal(true);
    expect(result.alreadyExists).to.equal(false);
  });

  it('reads the GitLab message of a taken name, without another call', async () => {
    const { provider, lookups } = buildProvider(refusal('Tag v1.2.0-rc.1 already exists', 400), [REQUEST.name]);
    const result = await provider.createAnnotatedTag(REQUEST);
    expect(result.created).to.equal(false);
    expect(result.alreadyExists).to.equal(true);
    expect(lookups).to.deep.equal([]);
  });

  it('looks the tag up when the refusal is an HTML page', async () => {
    const { provider } = buildProvider(refusal(HTML_PAGE, 400), [REQUEST.name]);
    const result = await provider.createAnnotatedTag(REQUEST);
    expect(result.created).to.equal(false);
    expect(result.alreadyExists).to.equal(true);
  });

  it('keeps the error of a refusal that is not about the name', async () => {
    const { provider } = buildProvider(refusal(HTML_PAGE, 400), []);
    expect((await failureOf(provider))?.message).to.equal(HTML_PAGE);
  });

  it('does not read a network failure or a refused access as a taken name', async () => {
    for (const error of [refusal('fetch failed'), refusal(HTML_PAGE, 403)]) {
      const { provider, lookups } = buildProvider(error, [REQUEST.name]);
      expect(await failureOf(provider)).to.equal(error);
      expect(lookups).to.deep.equal([]);
    }
  });
});
