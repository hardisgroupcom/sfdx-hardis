// Generic opt-out for the Hardis lifecycle hooks (init, prerun, postrun, finally).
// Hooks run before the command parses its flags, so the check reads the raw argv.
// Commands that need the hooks off declare a `skip-hardis-hooks` boolean flag and document it.
export const SKIP_HARDIS_HOOKS_FLAG = '--skip-hardis-hooks';

export function hasSkipHardisHooksFlag(argv: readonly string[] = []): boolean {
  return argv.some((arg) => arg === SKIP_HARDIS_HOOKS_FLAG || arg === `${SKIP_HARDIS_HOOKS_FLAG}=true`);
}

export function shouldSkipHardisHooks(options: { argv?: readonly string[] }): boolean {
  return hasSkipHardisHooksFlag(options.argv);
}
