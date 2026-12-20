import { register } from 'node:module';

// isCI is captured when src/common/utils/envUtils.ts is first evaluated, so a test process
// started in CI cannot reach interactive code paths through the shared module cache.
// importOutsideCi loads a private copy of the source modules, evaluated without CI, inside the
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
export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context);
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
  const previous = process.env.CI;
  delete process.env.CI;
  try {
    return (await import(url + mark)) as T;
  } finally {
    if (previous !== undefined) {
      process.env.CI = previous;
    }
  }
}
