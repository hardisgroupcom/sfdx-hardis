import { expect } from 'chai';
import fs from 'node:fs';
import path from 'node:path';
import { dumpRepositoryYaml, dumpYaml, loadYaml } from '../../../src/common/utils/yamlUtils.js';
import { computeYamlCompat, YamlCompatResults } from './yamlCompatCorpus.js';

// Random strings read differently by the js-yaml 5 parser, as `value: <string>`. No schema option changes them.
const ACCEPTED_RANDOM_LOAD_DIFFERENCES: Record<string, string> = {
  // a flow mapping continued on a line less indented than its key: js-yaml 5 rejects it (upstream #768, #769)
  "{\n'E+#|`_##C/E]42{1.='}": 'stricter indentation',
  // an explicit key js-yaml 4 rejected: js-yaml 5 reads it
  "?`x#[🚀日%\n:": 'reads what js-yaml 4 rejected',
  'exey`"\t?]\n:': 'reads what js-yaml 4 rejected',
  // a bare non-specific tag with no value: js-yaml 4 read null, js-yaml 5 an empty string
  '!': 'bare non-specific tag',
};

// loadYaml(), dumpYaml() and dumpRepositoryYaml() must read and write YAML exactly as js-yaml 4 did:
// config files of existing projects keep their meaning, and files written by the CLI keep their bytes
// (vscode-sfdx-hardis writes the same files with js-yaml 4).
describe('YAML compatibility with js-yaml 4', () => {
  const root = process.cwd();
  const golden: YamlCompatResults & { recordedWith: string } = JSON.parse(
    fs.readFileSync(path.join(root, 'test/fixtures/yaml-compat/golden.json'), 'utf8')
  );
  const dumpOptions = {
    default: {},
    lineWidth: { lineWidth: -1 },
    lineWidthNoRefs: { lineWidth: -1, noRefs: true },
  } as const;
  const actual = computeYamlCompat(
    {
      load: (text) => loadYaml(text),
      dump: (value, config) => dumpYaml(value, dumpOptions[config]),
      dumpRepository: (value) => dumpRepositoryYaml(value),
    },
    root
  );

  it('was recorded with js-yaml 4.3.2', () => {
    expect(golden.recordedWith).to.equal('js-yaml@4.3.2');
  });

  it('loads the edge cases like js-yaml 4', () => {
    const diffs = golden.loads
      .map((expected, i) => ({ text: expected.text, expected: expected.result, actual: actual.loads[i]?.result }))
      .filter((d) => d.expected !== d.actual);
    expect(diffs, JSON.stringify(diffs, null, 1)).to.deep.equal([]);
  });

  it('dumps the edge values like js-yaml 4', () => {
    const diffs: Array<{ name: string; config: string; expected: string; actual: string }> = [];
    golden.dumps.forEach((expected, i) => {
      for (const [config, text] of Object.entries(expected.outputs)) {
        const got = actual.dumps[i]?.outputs[config];
        if (got !== text) {
          diffs.push({ name: expected.name, config, expected: text, actual: got });
        }
      }
    });
    expect(diffs, JSON.stringify(diffs.slice(0, 40), null, 1)).to.deep.equal([]);
  });

  it('loads and dumps the YAML files of the repository like js-yaml 4', () => {
    const diffs: string[] = [];
    for (const [file, expected] of Object.entries(golden.files)) {
      const got = actual.files[file];
      if (!got || got.input !== expected.input) {
        // the file changed since the golden file was recorded: nothing to compare (the edge cases and random strings stay)
        continue;
      }
      if (got.load !== expected.load) {
        diffs.push(`${file}: load`);
      }
      for (const [config, hash] of Object.entries(expected.dumps)) {
        if (got.dumps[config] !== hash) {
          diffs.push(`${file}: dump ${config}`);
        }
      }
    }
    expect(diffs, diffs.join('\n')).to.deep.equal([]);
  });

  it('dumps random strings like js-yaml 4', () => {
    const diffs = golden.random.filter((expected, i) => expected.dumps !== actual.random[i]?.dumps).map((d) => d.value);
    expect(diffs, JSON.stringify(diffs.slice(0, 60))).to.deep.equal([]);
  });

  it('loads random strings like js-yaml 4', () => {
    const diffs = golden.random.filter((expected, i) => expected.load !== actual.random[i]?.load).map((d) => d.value);
    expect(diffs.filter((value) => !ACCEPTED_RANDOM_LOAD_DIFFERENCES[value]), JSON.stringify(diffs.slice(0, 60))).to.deep.equal([]);
    // an accepted difference that no longer happens is removed from the list
    expect(Object.keys(ACCEPTED_RANDOM_LOAD_DIFFERENCES).filter((value) => !diffs.includes(value))).to.deep.equal([]);
  });

  it('rejects a multi-line flow collection closed at the indentation of its key, naming the file', () => {
    const text = 'mergeTargets: [\n  integration,\n  main\n]\n';
    expect(() => loadYaml(text, 'config/.sfdx-hardis.yml'))
      .to.throw(/deficient indentation/)
      .with.property('message')
      .that.includes('config/.sfdx-hardis.yml');
    expect(loadYaml('mergeTargets: [\n  integration,\n  main\n  ]\n')).to.deep.equal({ mergeTargets: ['integration', 'main'] });
  });

  it('keeps the lines of a block scalar that look like an explicit key', () => {
    const value = { script: '? "a"\n: b\nend', list: ['? "k"\n: v', 'x'] };
    expect(loadYaml(dumpYaml(value))).to.deep.equal(value);
    expect(loadYaml(dumpRepositoryYaml(value))).to.deep.equal(value);
  });
});
