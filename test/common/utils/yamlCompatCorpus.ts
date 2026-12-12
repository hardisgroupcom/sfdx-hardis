// Inputs and result format of the YAML compatibility test (yamlCompat.test.ts).
//
// The expected results in test/fixtures/yaml-compat/golden.json were recorded with js-yaml 4.3.2,
// through computeYamlCompat() below. The test runs the same function on loadYaml(), dumpYaml() and
// dumpRepositoryYaml(), so any difference with what js-yaml 4 read or wrote fails it.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type YamlDumpConfig = 'default' | 'lineWidth' | 'lineWidthNoRefs';

export interface YamlCompatApi {
  load(text: string): unknown;
  dump(value: unknown, config: YamlDumpConfig): string;
  dumpRepository(value: unknown): string;
}

export interface YamlCompatResults {
  files: Record<string, { input: string; load: string; dumps: Record<string, string> }>;
  loads: Array<{ text: string; result: string }>;
  dumps: Array<{ name: string; outputs: Record<string, string> }>;
  random: Array<{ value: string; dumps: string; load: string }>;
}

export const DUMP_CONFIGS: YamlDumpConfig[] = ['default', 'lineWidth', 'lineWidthNoRefs'];

export const RANDOM_STRING_COUNT = 2000;

// YAML texts read by the code: what a user can put in a config file, valid or not
export const LOAD_EDGE_CASES: string[] = [
  '',
  '\n\n',
  '# only a comment\n',
  '# comment\n\n# another one\n',
  '---\n',
  '---\n# comment\n',
  'a: 1\n',
  'a: 1\r\nb: two\r\n',
  '\uFEFFa: 1\n',
  'base: &b {x: 1, y: 2}\nderived:\n  <<: *b\n  y: 3\n',
  'one: &one {a: 1}\ntwo: &two {b: 2}\nboth:\n  <<: [*one, *two]\n  c: 3\n',
  'list: &l [1, 2]\ncopy: *l\n',
  'd: 2024-01-15\nt: 2024-01-15T10:20:30Z\nts: 2001-12-14t21:59:43.10-05:00\nsp: 2001-12-14 21:59:43.10 -5\n',
  'notdate: 2024-1-5\nalsonot: "2024-01-15"\n',
  's: !!set {a, b}\n',
  'o: !!omap [{a: 1}, {b: 2}]\n',
  'p: !!pairs [{a: 1}, {a: 2}]\n',
  'b: !!binary aGVsbG8=\n',
  '? [a, b]\n: value\n',
  '? {a: 1}\n: v\n',
  'a: yes\nb: no\nc: on\nd: off\ne: true\nf: True\ng: TRUE\nh: y\ni: n\n',
  'a: ~\nb: null\nc: Null\nd:\ne: NULL\n',
  'a: 0123\nb: 0o17\nc: 0x1F\nd: 1e3\ne: 1_000\nf: .5\ng: +12\nh: .inf\ni: -.Inf\nj: .NaN\nk: 685_230.15\nl: 0b1010\nm: 1:20\nn: -0\no: 1.0\np: 12e-3\n',
  'a: !!str 123\nb: !!int "12"\nc: !!float 1\nd: !!bool "true"\ne: !!null ""\n',
  'a: !foo bar\n',
  'a: 1\na: 2\n',
  'first: 1\n---\nsecond: 2\n',
  'key: value # comment\nquoted: "a # b"\nsingle: \'it\'\'s\'\n',
  'block: |\n  line 1\n  line 2\nfolded: >-\n  folded\n  text\nkeep: |+\n  kept\n\n',
  'tab:\t"x"\n',
  'unicode: "é ü 日本 🚀"\nescaped: "\\u00e9 \\t \\n"\n',
  '[1, 2, {a: b}]\n',
  '"just a string"\n',
  '42\n',
  'a:\n  - b: 1\n    c: [x, y]\n  - "d"\n',
  'empty_list: []\nempty_map: {}\n',
  'a: "unterminated\n',
  'a: [1, 2\n',
  '  bad: indent\n good: no\n',
  'a: @reserved\n',
  'a: `reserved\n',
  'url: http://x.y/z?q=1#f\nwin: C:\\path\\to\nvar: ${VAR}\ntpl: "{{ var }}"\n',
  '"key with: colon": 1\n"": empty key\n"1": numeric key\n"yes": yes key\n',
];

// Values the code writes: every kind of scalar that needs a quoting decision
export function dumpEdgeValues(): Array<{ name: string; value: unknown }> {
  const strings = [
    '', ' ', '.', '..', '-', '--', '--x', '- x', '?', ':', 'a: b', 'a:b', '#x', 'x #y', 'x#y',
    '1_000', '685_230.15', '1e3', '1e21', '1E3', '0123', '0o17', '0x1F', '0b1010', '.5', '+1', '-1', '1.', '1:20',
    'yes', 'no', 'on', 'off', 'y', 'n', 'Y', 'N', 'true', 'True', 'TRUE', 'false', 'null', 'Null', '~', 'NULL',
    '.inf', '-.inf', '.nan', '.NaN', '2024-01-15', '2024-01-15T10:20:30Z', '12:30', '12:30:45',
    '@x', '`x', '!x', '&x', '*x', '%x', '|', '>', '|x', '>x', "'", '"', 'a"b', "a'b", `it's "x"`, `'a' "c"`,
    'a\\b', 'tab\there', 'a\t"b"', 'line1\nline2', 'trailing  \nspaces  ', 'multi\n\nlines\n', '\n', '\n\n',
    'ends with newline\n', ' leading', 'trailing ', '  both  ', 'unicode é ü 日本', 'emoji 🚀', '\u2028', '\u0007bell',
    '{a}', '[a]', 'a,b', '{', '}', '[', ']', 'http://x.y/z?q=1#f', 'C:\\path\\to', '${VAR}', '{{ var }}', '<b>html</b>',
    'sf data query --query "SELECT Id FROM Account" --target-org x # count', 'word '.repeat(40) + 'end: x',
    'x'.repeat(200), 'a - b', 'a -b', '- ', '-x', '? x', ': x', 'x:', 'x: ', '=', '<<', 'a=b', '0', '00', '-0', '+0',
  ];
  const values: Array<{ name: string; value: unknown }> = [];
  strings.forEach((s, i) => {
    values.push({ name: `string-${i}`, value: { value: s, list: [s] } });
    values.push({ name: `key-${i}`, value: { [s]: 'v' } });
  });
  const shared = { reused: true, nested: { n: 1 } };
  values.push(
    { name: 'numbers', value: { zero: 0, negZero: -0, big: 1e21, small: 1e-7, float: 1.5, sum: 0.1 + 0.2, nan: NaN, inf: Infinity, ninf: -Infinity, long: 123456789012345680, int: 42 } },
    { name: 'scalars', value: { t: true, f: false, n: null } },
    { name: 'date', value: { date: new Date('2024-01-15T10:20:30.000Z'), day: new Date('2024-01-15T00:00:00.000Z') } },
    { name: 'empty', value: { list: [], map: {}, nested: [[], {}], str: '' } },
    { name: 'nested', value: { a: [{ b: 1, c: [1, 2, { d: 'x' }] }, 'e'], f: { g: { h: { i: 'deep' } } } } },
    { name: 'refs', value: { first: shared, second: shared, list: [shared, shared] } },
    { name: 'top-list', value: ['a', 1, true, null, { b: 'c' }] },
    { name: 'top-string', value: 'plain' },
    { name: 'top-number', value: 12 },
    { name: 'undefined-value', value: { a: undefined, b: 1 } },
    { name: 'multiline-in-list', value: { scripts: ['echo "a"\necho b  \n', 'single'] } },
  );
  return values;
}

// Deterministic random strings built from the characters that drive YAML quoting
export function randomStrings(count: number = RANDOM_STRING_COUNT, seed: number = 20261211): string[] {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const alphabet = [
    ...'abcxyzABC0123456789', ' ', ' ', '\t', '\n', ':', '#', '-', '?', '[', ']', '{', '}', ',', '&', '*', '!', '|', '>',
    "'", '"', '%', '@', '`', '\\', '.', '_', '+', '=', '~', '/', 'é', '日', '🚀', 'e', 'E', 'x', 'o', 'b',
  ];
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    const length = Math.floor(next() * 24);
    let s = '';
    for (let j = 0; j < length; j++) {
      s += alphabet[Math.floor(next() * alphabet.length)];
    }
    result.push(s);
  }
  return result;
}

export function repositoryYamlFiles(root: string): string[] {
  const output = execFileSync('git', ['ls-files', '*.yml', '*.yaml'], { cwd: root, encoding: 'utf8' });
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('test/fixtures/yaml-compat/'))
    .sort();
}

// JSON text of a loaded value, keeping what JSON loses (dates, binary, sets, special numbers)
export function canonical(value: unknown): string {
  return JSON.stringify(encode(value));
}

export function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

export function computeYamlCompat(api: YamlCompatApi, root: string): YamlCompatResults {
  const results: YamlCompatResults = { files: {}, loads: [], dumps: [], random: [] };
  for (const file of repositoryYamlFiles(root)) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    const loaded = attempt(() => api.load(text));
    const dumps: Record<string, string> = {};
    if (loaded.ok) {
      for (const config of DUMP_CONFIGS) {
        dumps[config] = sha(outcome(() => api.dump(loaded.value, config)));
      }
      dumps.repository = sha(outcome(() => api.dumpRepository(loaded.value)));
    }
    results.files[file] = { input: sha(text), load: sha(loaded.ok ? canonical(loaded.value) : 'ERROR'), dumps };
  }
  for (const text of LOAD_EDGE_CASES) {
    results.loads.push({ text, result: outcome(() => canonical(api.load(text))) });
  }
  for (const { name, value } of dumpEdgeValues()) {
    const outputs: Record<string, string> = {};
    for (const config of DUMP_CONFIGS) {
      outputs[config] = outcome(() => api.dump(value, config));
    }
    outputs.repository = outcome(() => api.dumpRepository(value));
    results.dumps.push({ name, outputs });
  }
  for (const value of randomStrings()) {
    const parts: string[] = [];
    for (const doc of [{ value }, { [value]: 1 }]) {
      for (const config of DUMP_CONFIGS) {
        parts.push(outcome(() => api.dump(doc, config)));
      }
      parts.push(outcome(() => api.dumpRepository(doc)));
    }
    const load = outcome(() => canonical(api.load(`value: ${value}`)));
    results.random.push({ value, dumps: sha(parts.join('\u0000')), load: sha(load) });
  }
  return results;
}

function attempt(fn: () => unknown): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: fn() };
  } catch {
    return { ok: false };
  }
}

// The text a call returns, or ERROR when it throws: only the fact that it throws is compared, not the message
function outcome(fn: () => string): string {
  try {
    return fn();
  } catch {
    return 'ERROR';
  }
}

function encode(value: unknown): unknown {
  if (value === undefined) {
    return { $undefined: true };
  }
  if (typeof value === 'number') {
    if (Number.isNaN(value) || !Number.isFinite(value) || Object.is(value, -0)) {
      return { $number: Object.is(value, -0) ? '-0' : String(value) };
    }
    return value;
  }
  if (value instanceof Date) {
    return { $date: Number.isNaN(value.getTime()) ? 'invalid' : value.toISOString() };
  }
  if (value instanceof Uint8Array) {
    return { $binary: Buffer.from(value).toString('base64') };
  }
  if (value instanceof Set) {
    return { $set: [...value].map(encode) };
  }
  if (value instanceof Map) {
    return { $map: [...value.entries()].map(([k, v]) => [encode(k), encode(v)]) };
  }
  if (Array.isArray(value)) {
    return value.map(encode);
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    const entries = Object.entries(value).map(([k, v]) => [k, encode(v)]);
    return proto === null ? { $nullProto: Object.fromEntries(entries) } : Object.fromEntries(entries);
  }
  return value;
}
