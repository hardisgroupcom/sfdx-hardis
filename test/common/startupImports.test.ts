import { expect } from 'chai';
import { spawnSync } from 'child_process';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { loadSanitizeHtml, loadSdr } from '../../src/common/utils/onDemandPackages.js';
import { loadAzureDevopsApi } from '../../src/common/gitProvider/utils/azureDevopsApiLoader.js';

// Packages that cost too much to be loaded at the start of every command. They are loaded at first use.
const ON_DEMAND_PACKAGES = [
  '@inquirer/select',
  '@salesforce/source-deploy-retrieve',
  '@slack/web-api',
  'azure-devops-node-api/WebApi.js',
  'sanitize-html',
];

// Imports a source file in a fresh process and returns the URL of every module it loaded
function listLoadedModules(sourceFile: string): string[] {
  const target = pathToFileURL(path.resolve(sourceFile)).href;
  const script = `
    import { registerHooks } from 'node:module';
    const urls = [];
    registerHooks({ load(url, context, nextLoad) { urls.push(url); return nextLoad(url, context); } });
    await import(${JSON.stringify(target)});
    process.stdout.write('MODULES' + JSON.stringify(urls), () => process.exit(0));
  `;
  const result = spawnSync(
    process.execPath,
    ['--import=tsx/esm', '--no-warnings', '--input-type=module', '--eval', script],
    { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }
  );
  const marker = result.stdout.indexOf('MODULES');
  expect(marker, `import of ${sourceFile} failed: ${result.stderr}`).to.be.greaterThan(-1);
  return JSON.parse(result.stdout.slice(marker + 'MODULES'.length)).map((url: string) => url.split('?')[0]);
}

function findPackages(urls: string[], packages: string[]): string[] {
  return packages.filter((name) => urls.some((url) => url.includes(`/node_modules/${name}`)));
}

describe('modules loaded at the start of a command', () => {
  it('the cache, read by an init hook before the WebSocket connects, does not load the shared utilities', () => {
    const urls = listLoadedModules('src/common/cache/index.ts');
    expect(urls.some((url) => url.endsWith('/src/common/cache/index.ts')), 'the trace must see the sources').to.equal(true);
    expect(urls.filter((url) => url.endsWith('/src/common/utils/index.ts'))).to.deep.equal([]);
    expect(findPackages(urls, [...ON_DEMAND_PACKAGES, '@salesforce/core', '@salesforce/sf-plugins-core'])).to.deep.equal([]);
  });

  it('hardis:work:new does not load the packages it may never use', () => {
    const urls = listLoadedModules('src/commands/hardis/work/new.ts');
    expect(findPackages(urls, ['@salesforce/sf-plugins-core']), 'the trace must see the packages').to.have.length(1);
    expect(findPackages(urls, ON_DEMAND_PACKAGES)).to.deep.equal([]);
  });
});

describe('packages loaded on demand', () => {
  it('source-deploy-retrieve resolves a metadata file', () => {
    const { MetadataResolver, RegistryAccess, VirtualTreeContainer } = loadSdr();
    const file = path.normalize('force-app/main/default/classes/Demo.cls');
    const tree = VirtualTreeContainer.fromFilePaths([file, `${file}-meta.xml`]);
    const [component] = new MetadataResolver(new RegistryAccess(), tree, false).getComponentsFromPath(file);
    expect([component.type.name, component.fullName]).to.deep.equal(['ApexClass', 'Demo']);
  });

  it('sanitize-html removes scripts and gives its default tags', () => {
    const sanitizeHtml = loadSanitizeHtml();
    expect(sanitizeHtml('<p>ok<script>alert(1)</script></p>')).to.equal('<p>ok</p>');
    expect(sanitizeHtml.defaults.allowedTags).to.include('p');
  });

  it('the Azure DevOps client can be built', () => {
    const { WebApi, getHandlerFromToken } = loadAzureDevopsApi();
    expect(new WebApi('https://dev.azure.com/demo', getHandlerFromToken('token')).serverUrl).to.equal('https://dev.azure.com/demo');
  });

  it('the Slack client is built with its provider', async () => {
    // The notification classes import each other: the index is the entry point that loads them in the right order
    await import('../../src/common/notifProvider/index.js');
    const { SlackProvider } = await import('../../src/common/notifProvider/slackProvider.js');
    expect((new SlackProvider() as any).slackClient.chat.postMessage).to.be.a('function');
  });
});
