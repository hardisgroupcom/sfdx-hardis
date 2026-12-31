// Import glob from here, never from the glob package.
// Many patterns start with a path built by process.cwd(), path.join() or path.resolve(), so they
// contain backslashes on Windows. Since glob 15.0.12 a backslash only escapes the next character,
// and such a pattern matches nothing, without any error. Backslashes stay escape characters on the
// other systems, where a file name can contain one.
import { glob as baseGlob, escape as baseEscape } from 'glob';
import type { GlobOptionsWithFileTypesUnset } from 'glob';

const PATTERN_OPTIONS = { windowsPathsNoEscape: process.platform === 'win32' };

export function glob(pattern: string | string[], options: GlobOptionsWithFileTypesUnset = {}): Promise<string[]> {
  return baseGlob(pattern, { ...PATTERN_OPTIONS, ...options });
}

// Must be told the same as glob(), else it escapes with backslashes that glob() reads as folder separators.
export function escape(text: string): string {
  return baseEscape(text, PATTERN_OPTIONS);
}
