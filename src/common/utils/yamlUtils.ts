import * as yaml from 'js-yaml';
import { chooseV4ScalarStyle, inlineExplicitQuotedKeys, V4_SCHEMA, withoutDocumentEndMarker } from './yamlCompatV4.js';

/** Options of dumpYaml(), the ones js-yaml 4 had under these names */
export interface DumpYamlOptions {
  /** Line width for folding long strings, -1 to never fold (default 80) */
  lineWidth?: number;
  /** Write repeated objects again instead of anchors and aliases */
  noRefs?: boolean;
  /** Quotes for strings that need them (default single) */
  quotingType?: "'" | '"';
}

/**
 * Reads YAML with the values js-yaml 4 returned. yamlUtils.ts and yamlCompatV4.ts are the only modules
 * that call js-yaml.
 *
 * js-yaml 5 changed what load() returns, and config files of existing projects must keep their meaning:
 * - an empty or comment-only text is not an error (undefined or null, as before);
 * - merge keys (`<<`), dates, `!!binary`, `!!omap`, `!!pairs` and `!!set` still load;
 * - `0b1010`, `0o17` and `0x1F` are still numbers, a complex key is still turned into a string.
 *
 * js-yaml 5 is stricter on indentation: a multi-line flow collection whose closing bracket is not indented
 * more than its key (`key: [` ... `]`) is an error, which js-yaml 4 accepted.
 * Pass the file name so the error names the file.
 *
 * test/common/utils/yamlCompat.test.ts compares it with results recorded with js-yaml 4.
 */
export function loadYaml(text: string, filename?: string): any {
  if (text.length === 0) {
    return undefined;
  }
  const documents = yaml.loadAll(text, { schema: V4_SCHEMA, filename });
  if (documents.length === 0) {
    return null;
  }
  if (documents.length > 1) {
    throw new yaml.YAMLException("expected a single document in the stream, but found more");
  }
  return documents[0];
}

/**
 * Writes YAML exactly as js-yaml 4 did, for files that vscode-sfdx-hardis or older
 * sfdx-hardis versions also write. Checked by test/common/utils/yamlCompat.test.ts.
 */
export function dumpYaml(value: unknown, options: DumpYamlOptions = {}): string {
  const dumped = yaml.dump(value, {
    schema: V4_SCHEMA,
    lineWidth: options.lineWidth ?? 80,
    noRefs: options.noRefs,
    quoteStyle: options.quotingType === '"' ? "double" : "single",
    scalarStyleRules: [chooseV4ScalarStyle, yaml.DEFAULT_SCALAR_STYLE_RULES.fallbackToDoubleQuoted],
  });
  return inlineExplicitQuotedKeys(withoutDocumentEndMarker(dumped));
}

/**
 * YAML for a file of the repository, written the way Prettier writes it.
 *
 * Prettier runs through MegaLinter on every Pull Request of a project built
 * with sfdx-hardis. When it changes a file, MegaLinter pushes the change as a
 * commit of its own on the contributor's branch, and a Pull Request whose head
 * is a bot commit waits for checks that never start. So the output leaves
 * Prettier nothing to change:
 * - double quotes (js-yaml defaults to single ones, `command: ''`), and long
 *   strings kept on one line;
 * - single quotes for a string holding a double quote and no other escape,
 *   which is what Prettier picks;
 * - no trailing spaces in multi-line strings, which Prettier strips from a
 *   block literal.
 *
 * The same helper lives in vscode-sfdx-hardis, which writes the same files: keep the two alike.
 *
 * Prettier's default quotes are assumed: neither the sfdx-hardis project
 * template nor the training course ships a `.prettierrc` with `singleQuote`.
 */
export function dumpRepositoryYaml(doc: unknown): string {
  const dumped = dumpYaml(withoutTrailingSpaces(doc), {
    quotingType: '"',
    lineWidth: -1,
  });
  return quoteLikePrettier(dumped);
}

function withoutTrailingSpaces(value: unknown): unknown {
  if (typeof value === "string") {
    return value.includes("\n") ? value.replace(/[ \t]+$/gm, "") : value;
  }
  if (Array.isArray(value)) {
    return value.map(withoutTrailingSpaces);
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        withoutTrailingSpaces(item),
      ]),
    );
  }
  return value;
}

const DOUBLE_QUOTED = /^"((?:[^"\\]|\\.)*)"/;
const BLOCK_SCALAR_START = /(?:^|: |- )[|>][1-9]?[+-]?$/;

// Prettier writes '...' when the double-quoted text only escapes double quotes
function toPrettierQuotes(quoted: string): string {
  const raw = quoted.slice(1, -1);
  if (!raw.includes('\\"') || /\\[^"]/.test(raw)) {
    return quoted;
  }
  return `'${raw.replace(/\\"/g, '"').replace(/'/g, "''")}'`;
}

// A quoted scalar starts a line (after indentation and "- "), or follows the
// ": " of a key. js-yaml writes each on one line when lineWidth is -1.
function quoteLine(line: string): string {
  const [, prefix, content] = /^(\s*(?:- )*)(.*)$/.exec(line)!;
  let rest = content;
  let out = prefix;
  const quotedKeyOrValue = DOUBLE_QUOTED.exec(rest);
  if (quotedKeyOrValue) {
    out += toPrettierQuotes(quotedKeyOrValue[0]);
    rest = rest.slice(quotedKeyOrValue[0].length);
    if (!rest.startsWith(": ")) {
      return out + rest;
    }
  } else {
    const keyEnd = rest.indexOf(": ");
    if (keyEnd < 0) {
      return out + rest;
    }
    out += rest.slice(0, keyEnd);
    rest = rest.slice(keyEnd);
  }
  out += ": ";
  rest = rest.slice(2);
  const quotedValue = DOUBLE_QUOTED.exec(rest);
  if (quotedValue) {
    out += toPrettierQuotes(quotedValue[0]);
    rest = rest.slice(quotedValue[0].length);
  }
  return out + rest;
}

function quoteLikePrettier(dumped: string): string {
  let blockIndent = -1;
  return dumped
    .split("\n")
    .map((line) => {
      const indent = line.length - line.trimStart().length;
      if (blockIndent >= 0) {
        if (line.trim() === "" || indent > blockIndent) {
          return line;
        }
        blockIndent = -1;
      }
      const withQuotes = quoteLine(line);
      if (BLOCK_SCALAR_START.test(withQuotes)) {
        blockIndent = indent;
      }
      return withQuotes;
    })
    .join("\n");
}

