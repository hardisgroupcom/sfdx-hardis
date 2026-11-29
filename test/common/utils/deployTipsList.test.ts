import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { DeployTipDefinition, getAllTips } from '../../../src/common/utils/deployTipsList.js';
import { buildTipFromMatch, findTipsForMessage, getTipScopes } from '../../../src/common/utils/deployTipMatch.js';

const SCRATCH_DEF_SCHEMA_DIR = path.join(process.cwd(), 'node_modules', '@salesforce', 'core', 'lib', 'schema', 'project-scratch-def');

// The names quoted in a list file of the Salesforce CLI (simpleFeaturesList.js, patternFeaturesList.js)
function readQuotedNames(fileName: string): string[] {
  const content = fs.readFileSync(path.join(SCRATCH_DEF_SCHEMA_DIR, fileName), 'utf8');
  return [...content.matchAll(/^\s+'([^']+)',?$/gm)].map((m) => m[1]);
}

// The scratch org features a tip names ("features": [...], or "Scratch org feature: X")
function scratchFeaturesOfTip(tip: DeployTipDefinition): string[] {
  const features: string[] = [];
  for (const m of tip.tip.matchAll(/"features":\s*\[([^\]]*)\]/g)) {
    features.push(...[...m[1].matchAll(/"([^"]+)"/g)].map((f) => f[1]));
  }
  for (const m of tip.tip.matchAll(/Scratch org feature: (\w+)/g)) {
    features.push(m[1]);
  }
  return features;
}

describe('Deployment tips list', () => {
  const tips = getAllTips();

  it('Gives every tip a unique name, a unique label and a unique documentation page', () => {
    const duplicates = (values: string[]) => values.filter((value, index) => values.indexOf(value) !== index);
    expect(duplicates(tips.map((tip) => tip.name))).to.deep.equal([]);
    expect(duplicates(tips.map((tip) => tip.label))).to.deep.equal([]);
    expect(duplicates(tips.map((tip) => tip.docUrl as string))).to.deep.equal([]);
  });

  it('Gives every tip an expression, a text and examples', () => {
    for (const tip of tips) {
      expect((tip.expressionString || []).length + (tip.expressionRegex || []).length, tip.name).to.be.greaterThan(0);
      expect(tip.tip.trim(), tip.name).to.not.equal('');
      expect(tip.examples.length, tip.name).to.be.greaterThan(0);
    }
  });

  it('Finds each tip on its own examples, after the generic tips it replaces are dropped', () => {
    for (const tip of tips) {
      for (const example of tip.examples) {
        const found = getTipScopes(tip).some((scope) => findTipsForMessage(example, scope, tips).some((match) => match.definition.name === tip.name));
        expect(found, `${tip.name}: ${example}`).to.equal(true);
      }
    }
  });

  it('Fills every placeholder of a tip on its own examples', async () => {
    for (const tip of tips) {
      for (const example of tip.examples) {
        for (const match of findTipsForMessage(example, getTipScopes(tip)[0], tips).filter((m) => m.definition.name === tip.name)) {
          const found = await buildTipFromMatch(match);
          expect(/\{\d+\}/.test(found.message), `${tip.name}: ${found.message}`).to.equal(false);
        }
      }
    }
  });

  it('Only replaces tips that exist and share a scope', () => {
    for (const tip of tips) {
      for (const replacedName of tip.replaces || []) {
        const replaced = tips.find((other) => other.name === replacedName);
        expect(replaced, `${tip.name} replaces ${replacedName}`).to.not.equal(undefined);
        expect(getTipScopes(tip).some((scope) => getTipScopes(replaced!).includes(scope)), `${tip.name} replaces ${replacedName}`).to.equal(true);
      }
    }
  });

  it('Shows only the specific tip when a generic one matches the same message', () => {
    const names = findTipsForMessage('Error Admin Unknown user permission: Packaging2PromoteVersion', 'component', tips).map((match) => match.definition.name);
    expect(names).to.deep.equal(['unknown-perm-dev-hub']);
    const genericNames = findTipsForMessage('Error Admin Unknown user permission: ManageDataIntegrations', 'component', tips).map((match) => match.definition.name);
    expect(genericNames).to.deep.equal(['unknown-user-permission']);
  });

  it('Matches a tip only in its scopes', () => {
    const testMessage = 'System.DmlException: Insert failed. First exception on row 0; first error: MIXED_DML_OPERATION, DML operation on setup object is not permitted';
    expect(findTipsForMessage(testMessage, 'test', tips).map((match) => match.definition.name)).to.include('test-mixed-dml');
    expect(findTipsForMessage(testMessage, 'component', tips).map((match) => match.definition.name)).to.not.include('test-mixed-dml');
  });

  it('Names only scratch org features and settings that the Salesforce CLI knows', () => {
    const features = new Set([...readQuotedNames('simpleFeaturesList.js'), ...readQuotedNames('patternFeaturesList.js')]);
    const settingsContent = fs.readFileSync(path.join(SCRATCH_DEF_SCHEMA_DIR, 'settings.js'), 'utf8');
    const settings = new Set([...settingsContent.matchAll(/^\s+(\w+Settings): zod/gm)].map((m) => m[1]));
    expect(features.size, 'scratch org features read from @salesforce/core').to.be.greaterThan(100);
    expect(settings.size, 'scratch org settings read from @salesforce/core').to.be.greaterThan(50);
    for (const tip of tips) {
      for (const feature of scratchFeaturesOfTip(tip)) {
        expect(features.has(feature), `${tip.name}: scratch org feature ${feature}`).to.equal(true);
      }
      for (const m of tip.tip.matchAll(/"(\w+Settings)":\s*\{/g)) {
        expect(settings.has(m[1]), `${tip.name}: scratch org setting ${m[1]}`).to.equal(true);
      }
    }
  });

  it('Writes tips without em-dashes nor names of other DevOps tools', () => {
    for (const tip of tips) {
      const text = `${tip.label}\n${tip.tip}`;
      expect(text.includes('—'), `${tip.name}: em-dash`).to.equal(false);
      // cspell:disable-next-line
      expect(/gearset|copado|flosum|autorabit/i.test(text), `${tip.name}: other DevOps tool`).to.equal(false);
    }
  });
});
