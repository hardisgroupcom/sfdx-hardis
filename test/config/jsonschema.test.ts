import { expect } from 'chai';
import * as fs from 'fs';

const SCHEMA_PATH = 'config/sfdx-hardis.jsonschema.json';

/** Collects the path of every schema node that declares an $id, grouped by $id */
function collectIds(node: unknown, path: string, found: Map<string, string[]>): void {
  if (Array.isArray(node)) {
    node.forEach((child, index) => collectIds(child, `${path}/${index}`, found));
  } else if (node && typeof node === 'object') {
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (key === '$id' && typeof child === 'string') {
        found.set(child, [...(found.get(child) || []), path]);
      } else {
        collectIds(child, `${path}/${key}`, found);
      }
    }
  }
}

describe('config/sfdx-hardis.jsonschema.json', () => {
  it('gives every schema node its own $id', () => {
    const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
    const found = new Map<string, string[]>();
    collectIds(schema, '', found);
    // Validators that resolve $id (Ajv 8, v8r, MegaLinter YAML_V8R) refuse a schema with a duplicate
    const duplicates = [...found.entries()].filter(([, paths]) => paths.length > 1);
    expect(duplicates, JSON.stringify(duplicates, null, 2)).to.deep.equal([]);
  });
});
