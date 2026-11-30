#!/usr/bin/env node
// TestZeus side of the external tests end to end test. Talks to the TestZeus API (PocketBase) with
// TESTZEUS_TOKEN. Never prints a token or a password.
//
//   node et-testzeus.mjs setup <out.json> <prefix> <branch> [<branch>...]
//       Checks the environment of each branch (made in the TestZeus UI, linked to the Salesforce
//       connection of its org), then creates or updates (by name) the tags of the tickets, the two
//       tests and the suite. Kept after the run: the user reuses them for demos.
//   node et-testzeus.mjs wait <test name> <environment name> <after ISO date> <timeout minutes>
//       Waits for a run of the test on the environment created after the date, prints
//       "<status> <test_status> <run id>" and exits 0 once it ended (2 on timeout).
//   node et-testzeus.mjs latest <test name> <environment name>
//       Prints "<status> <test_status> <run id> <created>" of the latest run, or "none".
import fs from 'node:fs';

const BASE = (process.env.TESTZEUS_BASE_URL || 'https://pb.prod.testzeus.app').replace(/\/+$/, '');
const TOKEN = (process.env.TESTZEUS_TOKEN || (process.env.TESTZEUS_TOKEN_FILE ? fs.readFileSync(process.env.TESTZEUS_TOKEN_FILE, 'utf8') : '')).trim();
if (!TOKEN) {
  console.error('TESTZEUS_TOKEN (or TESTZEUS_TOKEN_FILE) is required');
  process.exit(1);
}
const HEADERS = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };

// Tests of the scenario: one meant to pass (HEL-1), one meant to fail (HEL-2)
const TESTS = [
  {
    suffix: 'hel_1_home',
    ticket: 'HEL-1',
    displayName: 'sfdx-hardis e2e - HEL-1 - Home page after login',
    feature: `Feature: Salesforce home page
  Scenario: The user logs in and sees the Home tab
    Given the user is logged in to the Salesforce org of the environment
    When the Salesforce Lightning home page has loaded
    Then the navigation bar shows a tab named "Home"`,
  },
  {
    suffix: 'hel_2_banner',
    ticket: 'HEL-2',
    displayName: 'sfdx-hardis e2e - HEL-2 - Quote banner (expected to fail)',
    feature: `Feature: Helios quote banner
  Scenario: The Helios quote banner is displayed on the home page
    Given the user is logged in to the Salesforce org of the environment
    When the Salesforce Lightning home page has loaded
    Then the page shows the exact text "Helios quote banner 2027 is live"`,
  },
];

async function call(method, path, body) {
  const response = await fetch(`${BASE}${path}`, { method, headers: HEADERS, body: body ? JSON.stringify(body) : undefined });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  if (response.status >= 400) {
    throw new Error(`${method} ${path.split('?')[0]}: ${response.status} ${text.slice(0, 400)}`);
  }
  return json;
}

const quote = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const list = async (collection, filter, extra = '') =>
  (await call('GET', `/api/collections/${collection}/records?perPage=200&filter=${encodeURIComponent(filter)}${extra}`)).items || [];

async function upsert(collection, name, body) {
  const [existing] = await list(collection, `name = ${quote(name)}`);
  if (existing) {
    return call('PATCH', `/api/collections/${collection}/records/${existing.id}`, body);
  }
  return call('POST', `/api/collections/${collection}/records`, { name, ...body });
}

async function setup(outFile, prefix, envSpecs) {
  const me = await call('POST', '/api/collections/users/auth-refresh', {});
  const userId = me.record.id;
  const tenant = me.record.tenant;
  const out = { environments: {}, tests: {}, tags: {}, suite: null };

  // The environments are made once in the TestZeus UI, each linked to the Salesforce OAuth connection
  // of its org (Integrations): the org login lives in TestZeus. Here they are only checked.
  for (const branch of envSpecs) {
    const name = `${prefix}_${branch}`;
    const [env] = await list('environment', `name = ${quote(name)}`);
    if (!env) {
      throw new Error(`TestZeus environment ${name} not found: create it in the TestZeus UI, linked to the Salesforce connection of the ${branch} org (see the README)`);
    }
    if (!Array.isArray(env.connected_environments) || env.connected_environments.length === 0) {
      throw new Error(`TestZeus environment ${name} has no linked Salesforce connection (User Integration): link it in the TestZeus UI`);
    }
    out.environments[branch] = { id: env.id, name };
  }

  const defaultEnvironment = out.environments.integration?.id || Object.values(out.environments)[0]?.id;
  for (const test of TESTS) {
    const tagName = `ticket_${test.ticket.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    const tag = await upsert('tags', tagName, { tenant, value: test.ticket, modified_by: userId });
    out.tags[test.ticket] = { id: tag.id, name: tagName, value: test.ticket };
    const name = `${prefix}_${test.suffix}`;
    const record = await upsert('tests', name, {
      tenant,
      modified_by: userId,
      display_name: test.displayName,
      test_feature: test.feature,
      tags: [tag.id],
      environment: defaultEnvironment,
      testing_type: 'web',
    });
    out.tests[test.ticket] = { id: record.id, name, executor: record.executor || '', builderStatus: record.builder_status || '' };
  }

  const smokeTest = out.tests['HEL-1'];
  const suiteName = `${prefix}_smoke`;
  const suite = await upsert('test_suites', suiteName, {
    tenant,
    created_by: userId,
    modified_by: userId,
    display_name: 'sfdx-hardis e2e - smoke suite (integration to uat)',
    tests: [smokeTest.id],
    environment: defaultEnvironment,
    workflow_definition: {
      version: '1.0',
      inputs: [],
      nodes: [{ id: 'node_home', name: 'Home page', test_id: smokeTest.id, testing_type: 'web', inputs: [], outputs: [], settings: {} }],
      edges: [],
      settings: { max_parallel_nodes: 1, timeout_seconds: 3600, strict_mode: true },
    },
  });
  out.suite = { id: suite.id, name: suiteName };
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  console.log(`environments ${Object.values(out.environments).map((e) => e.name).join(', ')}; tests ${Object.values(out.tests).map((t) => `${t.name} (${t.executor || 'default executor'}${t.builderStatus ? ', ' + t.builderStatus : ''})`).join(', ')}; suite ${suiteName}`);
}

async function latestRun(testName, environmentName, after) {
  const [test] = await list('tests', `name = ${quote(testName)}`);
  const [environment] = await list('environment', `name = ${quote(environmentName)}`);
  if (!test || !environment) {
    throw new Error(`test ${testName} or environment ${environmentName} not found`);
  }
  const filter = [`test = ${quote(test.id)}`, `environment = ${quote(environment.id)}`, after ? `created >= ${quote(new Date(after).toISOString().replace('T', ' '))}` : ''].filter(Boolean).join(' && ');
  const [run] = (await call('GET', `/api/collections/test_runs/records?perPage=1&sort=-created&filter=${encodeURIComponent(filter)}`)).items || [];
  return run || null;
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'setup') {
    const [outFile, prefix, ...envSpecs] = args;
    await setup(outFile, prefix, envSpecs);
  } else if (command === 'latest') {
    const run = await latestRun(args[0], args[1]);
    console.log(run ? `${run.status} ${run.test_status || '-'} ${run.id} ${run.created}` : 'none');
  } else if (command === 'wait') {
    const [testName, environmentName, after, timeoutMinutes] = args;
    const deadline = Date.now() + Number(timeoutMinutes || 40) * 60000;
    for (;;) {
      const run = await latestRun(testName, environmentName, after);
      const status = String(run?.status || '').toLowerCase();
      if (run && ['completed', 'failed', 'cancelled', 'error', 'crashed'].includes(status)) {
        console.log(`${run.status} ${run.test_status || '-'} ${run.id}`);
        process.exit(0);
      }
      if (Date.now() > deadline) {
        console.log(run ? `${run.status} ${run.test_status || '-'} ${run.id} TIMEOUT` : 'none TIMEOUT');
        process.exit(2);
      }
      await new Promise((resolve) => setTimeout(resolve, 30000));
    }
  } else {
    console.error('usage: setup | wait | latest');
    process.exit(1);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
