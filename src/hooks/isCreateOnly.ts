export function hasCreateOnlyFlag(argv: string[]): boolean {
  return argv.some((arg) => arg === '--create-only' || arg.startsWith('--create-only='));
}

// Init and finally receive the command id directly. Pre/postrun receive the command class.
export function isCreateOnly(options: { id?: string; Command?: { id?: string }; argv?: string[] }): boolean {
  return (options.Command?.id ?? options.id) === 'hardis:scratch:create' && hasCreateOnlyFlag(options.argv ?? []);
}
