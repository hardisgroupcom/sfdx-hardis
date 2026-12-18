#!/usr/bin/env -S node --loader ts-node/esm --no-warnings=ExperimentalWarning
// eslint-disable-next-line node/shebang
async function main() {
  // Node 26.14+ can hand back a command module before it has run when oclif imports every
  // command at once (no oclif.manifest.json: dev mode, linked plugin). It only happens while
  // the top-level await of yoga-layout (ink, via sf-plugins-core) is still pending, so load
  // that graph first. Costs nothing: every command imports it anyway.
  await import('@salesforce/sf-plugins-core');
  const { execute } = await import('@oclif/core');
  await execute({ development: true, dir: import.meta.url });
}

await main();
