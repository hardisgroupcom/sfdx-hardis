// Packages that cost too much to be loaded at the start of every command: each one is loaded at its first use.
// The functions are synchronous, so their callers stay synchronous too. Node keeps a package once it is loaded.
import { createRequire } from 'module';
import type * as Sdr from '@salesforce/source-deploy-retrieve';
import type sanitizeHtml from 'sanitize-html';

const require = createRequire(import.meta.url);

/** About 0.2 second: most commands reach the modules that resolve metadata files without ever using them. */
export function loadSdr(): typeof Sdr {
  return require('@salesforce/source-deploy-retrieve');
}

export function loadSanitizeHtml(): typeof sanitizeHtml {
  return require('sanitize-html');
}
