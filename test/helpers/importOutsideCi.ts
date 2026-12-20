import { register } from 'node:module';

// isCI is captured when src/common/utils/envUtils.ts is first evaluated, so a test process
// started in CI cannot reach interactive code paths through the shared module cache.
// importOutsideCi loads a private copy of the source modules, with a local CI mock, inside the
// current process. Only files under src/ are duplicated: dependencies such as @salesforce/core
// stay shared, so TestContext auth stubs keep working. Stub the objects returned here, not the
// statically imported ones. No child process is started, and CI stays set for any process that
// the code under test launches.

const root = new URL('../../src/', import.meta.url).href;
const mark = '?outside-ci';
const hooks = `
let root, mark;
export function initialize(data) {
  ({ root, mark } = data);
}
export async function load(url, context, nextLoad) {
  const module = await nextLoad(url, context);
  if (url === root + 'common/utils/spinner.ts' + mark) {
    const mock = 'const process = { stderr: globalThis.process.stderr, env: { ...globalThis.process.env, CI: undefined } };';
    return { ...module, source: mock + module.source };
  }
  return module;
}
export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context);
  if (result.url === root + 'common/utils/envUtils.ts' && context.parentURL?.endsWith(mark)) {
    const source = 'export * from ' + JSON.stringify(result.url) + '; export const isCI = false;';
    return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
  }
  const parent = context.parentURL ?? '';
  if (parent.startsWith(root) && parent.endsWith(mark) && result.url.startsWith(root) && !result.url.includes('?')) {
    return { ...result, url: result.url + mark };
  }
  return result;
}
`;
let registered = false;

export async function importOutsideCi<T>(path: string): Promise<T> {
  const url = new URL(path, root).href;
  if (!url.startsWith(root) || url.includes('?')) {
    throw new Error(`importOutsideCi only loads source modules: ${path}`);
  }
  if (!registered) {
    register(`data:text/javascript,${encodeURIComponent(hooks)}`, { data: { root, mark } });
    registered = true;
  }
  if (path === 'common/utils/envUtils.js') throw new Error('Import the consumer instead');
  return (await import(url + mark)) as T;
}
