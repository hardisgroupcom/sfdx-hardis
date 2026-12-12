// The rules of js-yaml 4 on top of js-yaml 5, used by loadYaml() and dumpYaml() in yamlUtils.ts.
//
// js-yaml 5 reads a few values differently (YAML 1.2 core schema, no merge keys or dates, `0b1010` stays
// a string...) and picks other quotes and block styles when it writes. Config files of existing projects
// must keep their meaning, and files the CLI writes must keep their bytes: vscode-sfdx-hardis writes the
// same files with js-yaml 4, and a different quote would show in every Pull Request.
//
// The resolvers, representers and the scalar style choice below are ported from js-yaml 4.3.2
// (MIT, https://github.com/nodeca/js-yaml/tree/4.3.2/lib). test/common/utils/yamlCompat.test.ts compares
// the results with the ones recorded with js-yaml 4.
import * as yaml from 'js-yaml';

const { SCALAR_STYLE } = yaml;

// Load schema of js-yaml 4: its core types, merge keys, timestamps, binary, omap, pairs and set
export const V4_SCHEMA = yaml.CORE_SCHEMA.withTags(
  yaml.legacyMapTag,
  defineV4NullTag(),
  defineV4BoolTag(),
  defineV4IntTag(),
  defineV4FloatTag(),
  yaml.mergeTag,
  yaml.timestampTag,
  yaml.binaryTag,
  yaml.omapTag,
  yaml.pairsTag,
  defineV4SetTag(),
);

// The scalar style js-yaml 4 chose for a string (chooseScalarStyle() and writeScalar() of its dumper)
export function chooseV4ScalarStyle(layout: yaml.ScalarLayout): void {
  if (layout.node.tag !== V4_SCHEMA.defaultScalarTag.tagName) {
    // numbers, booleans, null, dates: written as their representer returns them
    return;
  }
  const value = layout.node.value;
  const options = layout.presenterOptions;
  const quoted = options.quoteStyle === 'double' ? SCALAR_STYLE.DOUBLE_QUOTED : SCALAR_STYLE.SINGLE_QUOTED;
  if (value.length === 0 || DEPRECATED_BOOLEANS.has(value) || DEPRECATED_BASE60.test(value)) {
    layout.style = quoted;
    return;
  }
  const indent = options.indent * Math.max(1, layout.level);
  const lineWidth = options.lineWidth === -1 ? -1 : Math.max(Math.min(options.lineWidth, 40), options.lineWidth - indent);
  const singleLineOnly = layout.isKey || layout.flowOnly;
  layout.style = v4ScalarStyle(value, singleLineOnly, options.indent, lineWidth, quoted, options.forceQuotes && !layout.isKey, !layout.flowOnly);
}

// js-yaml 5 ends the document with `...` after a block scalar keeping its final line breaks (`|+`): js-yaml 4 did not
export function withoutDocumentEndMarker(dumped: string): string {
  return dumped.endsWith('\n...\n') ? dumped.slice(0, -4) : dumped;
}

// js-yaml 4 wrote a key holding a line break as a double-quoted key on one line, js-yaml 5 as an explicit
// `? ` pair: back to the js-yaml 4 form. Keys longer than 1024 characters stay explicit, as in js-yaml 4.
// The lines of a block scalar (`|`, `>`) are text of the value, never keys: they are left as they are.
export function inlineExplicitQuotedKeys(dumped: string): string {
  const lines = dumped.split('\n');
  const output: string[] = [];
  // Leading spaces of the line that opened the block scalar being read, -1 outside a block scalar
  let blockHeaderIndent = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const indent = line.length - line.trimStart().length;
    if (blockHeaderIndent >= 0) {
      if (line.trim() === '' || indent > blockHeaderIndent) {
        output.push(line);
        continue;
      }
      blockHeaderIndent = -1;
    }
    const explicitKey = /^( *(?:- )*)\? ("(?:[^"\\\n]|\\.)*")$/.exec(line);
    const value = explicitKey && i + 1 < lines.length ? /^( *): ?(.*)$/.exec(lines[i + 1]) : null;
    if (explicitKey && value && value[1].length === explicitKey[1].length && explicitKey[2].length <= 1024) {
      const merged = `${explicitKey[1]}${explicitKey[2]}: ${value[2]}`;
      output.push(merged);
      i++;
      if (BLOCK_SCALAR_HEADER.test(merged)) {
        blockHeaderIndent = merged.length - merged.trimStart().length;
      }
      continue;
    }
    output.push(line);
    if (BLOCK_SCALAR_HEADER.test(line)) {
      blockHeaderIndent = indent;
    }
  }
  return output.join('\n');
}

// A line ending with the header of a block scalar: `key: |-`, `- >`, `? |`...
const BLOCK_SCALAR_HEADER = /(?:^ *|: |- |\? )[|>][1-9]?[-+]?$/;

const DEPRECATED_BOOLEANS = new Set(['y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON', 'n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF']);
const DEPRECATED_BASE60 = /^[-+]?[0-9_]+(?::[0-9_]+)+(?:\.[0-9_]*)?$/;

function defineV4NullTag(): yaml.ScalarTagDefinition<null> {
  return yaml.defineScalarTag<null>(yaml.nullCoreTag.tagName, {
    implicit: true,
    implicitFirstChars: ['', '~', 'n', 'N'],
    resolve: (source, isExplicit) => {
      if (source === '' && !isExplicit) {
        return null;
      }
      return source === '~' || source === 'null' || source === 'Null' || source === 'NULL' ? null : yaml.NOT_RESOLVED;
    },
    identify: (data) => data === null,
    represent: () => 'null',
  });
}

function defineV4BoolTag(): yaml.ScalarTagDefinition<boolean> {
  return yaml.defineScalarTag<boolean>(yaml.boolCoreTag.tagName, {
    implicit: true,
    implicitFirstChars: ['t', 'T', 'f', 'F'],
    resolve: (source) => {
      if (source === 'true' || source === 'True' || source === 'TRUE') {
        return true;
      }
      if (source === 'false' || source === 'False' || source === 'FALSE') {
        return false;
      }
      return yaml.NOT_RESOLVED;
    },
    identify: (data) => typeof data === 'boolean',
    represent: (data) => (data ? 'true' : 'false'),
  });
}

function defineV4IntTag(): yaml.ScalarTagDefinition<number> {
  return yaml.defineScalarTag<number>(yaml.intCoreTag.tagName, {
    implicit: true,
    implicitFirstChars: ['-', '+', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    resolve: (source) => (isV4Integer(source) ? parseV4Integer(source) : yaml.NOT_RESOLVED),
    // js-yaml 4 wrote 1e21 as `1e+21`: left to the float tag, which writes it the same way and reads it back
    identify: (data) => typeof data === 'number' && data % 1 === 0 && !Object.is(data, -0) && !data.toString(10).includes('e'),
    represent: (data) => data.toString(10),
  });
}

function isV4Integer(data: string): boolean {
  const max = data.length;
  let index = 0;
  let hasDigits = false;
  if (!max) {
    return false;
  }
  let ch = data[index];
  if (ch === '-' || ch === '+') {
    ch = data[++index];
  }
  if (ch === '0') {
    if (index + 1 === max) {
      return true;
    }
    ch = data[++index];
    const digits = ch === 'b' ? /^[01]$/ : ch === 'x' ? /^[0-9a-fA-F]$/ : ch === 'o' ? /^[0-7]$/ : null;
    if (digits) {
      for (index++; index < max; index++) {
        if (!digits.test(data[index])) {
          return false;
        }
        hasDigits = true;
      }
      return hasDigits && Number.isFinite(parseV4Integer(data));
    }
  }
  for (; index < max; index++) {
    if (!/^[0-9]$/.test(data[index])) {
      return false;
    }
    hasDigits = true;
  }
  return hasDigits && Number.isFinite(parseV4Integer(data));
}

function parseV4Integer(data: string): number {
  let value = data;
  let sign = 1;
  let ch = value[0];
  if (ch === '-' || ch === '+') {
    if (ch === '-') {
      sign = -1;
    }
    value = value.slice(1);
    ch = value[0];
  }
  if (value === '0') {
    return 0;
  }
  if (ch === '0') {
    const radix = { b: 2, x: 16, o: 8 }[value[1]];
    if (radix) {
      return sign * parseInt(value.slice(2), radix);
    }
  }
  return sign * parseInt(value, 10);
}

const V4_FLOAT = /^(?:[-+]?(?:[0-9]+)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9]+(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
const V4_FLOAT_SPECIAL = /^(?:[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;

function defineV4FloatTag(): yaml.ScalarTagDefinition<number> {
  return yaml.defineScalarTag<number>(yaml.floatCoreTag.tagName, {
    implicit: true,
    implicitFirstChars: ['-', '+', '.', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    resolve: (source) => {
      if (!V4_FLOAT.test(source) || (!Number.isFinite(parseFloat(source)) && !V4_FLOAT_SPECIAL.test(source))) {
        return yaml.NOT_RESOLVED;
      }
      let value = source.toLowerCase();
      const sign = value[0] === '-' ? -1 : 1;
      if ('+-'.includes(value[0])) {
        value = value.slice(1);
      }
      if (value === '.inf') {
        return sign === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
      }
      if (value === '.nan') {
        return NaN;
      }
      return sign * parseFloat(value);
    },
    identify: (data) => typeof data === 'number',
    represent: (data: number) => {
      if (Number.isNaN(data)) {
        return '.nan';
      }
      if (data === Number.POSITIVE_INFINITY) {
        return '.inf';
      }
      if (data === Number.NEGATIVE_INFINITY) {
        return '-.inf';
      }
      if (Object.is(data, -0)) {
        return '-0.0';
      }
      const text = data.toString(10);
      if (data % 1 === 0) {
        // an integer too large for digits only, which js-yaml 4 wrote with its int tag
        return text;
      }
      return /^[-+]?[0-9]+e/.test(text) ? text.replace('e', '.e') : text;
    },
  });
}

// js-yaml 4 loaded !!set as an object whose keys hold null
function defineV4SetTag(): yaml.MappingTagDefinition<Record<string, unknown>> {
  return yaml.defineMappingTag<Record<string, unknown>>(yaml.setTag.tagName, {
    create: () => ({}),
    addPair: (carrier, key, value) => {
      if (value !== null) {
        return 'cannot resolve a node with !<tag:yaml.org,2002:set> explicit tag';
      }
      carrier[String(key)] = null;
      return '';
    },
    has: (carrier, key) => Object.prototype.hasOwnProperty.call(carrier, String(key)),
    keys: (result) => Object.keys(result),
    get: (result, key) => result[String(key)],
    identify: () => false,
  });
}

function v4ScalarStyle(
  value: string,
  singleLineOnly: boolean,
  indentPerLevel: number,
  lineWidth: number,
  quoted: yaml.ScalarStyle,
  forceQuotes: boolean,
  inBlock: boolean
): yaml.ScalarStyle {
  let char = 0;
  let prevChar: number | null = null;
  let hasLineBreak = false;
  let hasFoldableLine = false;
  const shouldTrackWidth = lineWidth !== -1;
  let previousLineBreak = -1;
  let plain = isPlainSafeFirst(value.codePointAt(0)!) && isPlainSafeLast(codePointBefore(value, value.length));
  let i: number;
  for (i = 0; i < value.length; i += char >= 0x10000 ? 2 : 1) {
    char = value.codePointAt(i)!;
    if (!singleLineOnly && !forceQuotes && char === 0x0a) {
      hasLineBreak = true;
      if (shouldTrackWidth) {
        hasFoldableLine = hasFoldableLine || (i - previousLineBreak - 1 > lineWidth && value[previousLineBreak + 1] !== ' ');
        previousLineBreak = i;
      }
    } else if (!isPrintable(char)) {
      return SCALAR_STYLE.DOUBLE_QUOTED;
    }
    plain = plain && isPlainSafe(char, prevChar, inBlock);
    prevChar = char;
  }
  if (!singleLineOnly && !forceQuotes) {
    hasFoldableLine = hasFoldableLine || (shouldTrackWidth && i - previousLineBreak - 1 > lineWidth && value[previousLineBreak + 1] !== ' ');
  }
  if (!hasLineBreak && !hasFoldableLine) {
    return plain && !forceQuotes && !resolvesToAnotherType(value) ? SCALAR_STYLE.PLAIN : quoted;
  }
  if (indentPerLevel > 9 && /^\n* /.test(value)) {
    return SCALAR_STYLE.DOUBLE_QUOTED;
  }
  if (!forceQuotes) {
    return hasFoldableLine ? SCALAR_STYLE.FOLDED_BLOCK : SCALAR_STYLE.LITERAL_BLOCK;
  }
  return quoted;
}

// A plain string read back as another type (true, 12, null, a date, <<) needs quotes
function resolvesToAnotherType(value: string): boolean {
  for (const tag of V4_SCHEMA.tags) {
    if (tag.nodeKind === 'scalar' && tag.implicit && tag !== V4_SCHEMA.defaultScalarTag && tag.resolve(value, false, tag.tagName) !== yaml.NOT_RESOLVED) {
      return true;
    }
  }
  return false;
}

function codePointBefore(value: string, end: number): number {
  const last = value.charCodeAt(end - 1);
  if (last >= 0xdc00 && last <= 0xdfff && end >= 2) {
    return value.codePointAt(end - 2)!;
  }
  return last;
}

function isWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x09;
}

function isPrintable(c: number): boolean {
  return (
    (c >= 0x20 && c <= 0x7e) ||
    (c >= 0xa1 && c <= 0xd7ff && c !== 0x2028 && c !== 0x2029) ||
    (c >= 0xe000 && c <= 0xfffd && c !== 0xfeff) ||
    (c >= 0x10000 && c <= 0x10ffff)
  );
}

function isNsCharOrWhitespace(c: number): boolean {
  return isPrintable(c) && c !== 0xfeff && c !== 0x0d && c !== 0x0a;
}

const FLOW_INDICATORS = new Set([0x2c, 0x5b, 0x5d, 0x7b, 0x7d]);

function isPlainSafe(c: number, prev: number | null, inBlock: boolean): boolean {
  const cIsNsCharOrWhitespace = isNsCharOrWhitespace(c);
  const cIsNsChar = cIsNsCharOrWhitespace && !isWhitespace(c);
  return (
    ((inBlock ? cIsNsCharOrWhitespace : cIsNsCharOrWhitespace && !FLOW_INDICATORS.has(c)) &&
      c !== 0x23 &&
      !(prev === 0x3a && !cIsNsChar)) ||
    (prev !== null && isNsCharOrWhitespace(prev) && !isWhitespace(prev) && c === 0x23) ||
    (prev === 0x3a && cIsNsChar)
  );
}

// "-?:,[]{}#&*!|=>'\"%@`" cannot start a plain string
const UNSAFE_FIRST = new Set([...'-?:,[]{}#&*!|=>\'"%@`'].map((c) => c.charCodeAt(0)));

function isPlainSafeFirst(c: number): boolean {
  return isPrintable(c) && c !== 0xfeff && !isWhitespace(c) && !UNSAFE_FIRST.has(c);
}

function isPlainSafeLast(c: number): boolean {
  return !isWhitespace(c) && c !== 0x3a;
}
