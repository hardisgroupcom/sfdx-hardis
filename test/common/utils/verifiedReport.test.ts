import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAsyncDeploy } from '../../../src/common/utils/asyncDeploy.js';
import { buildSalesforceRunEventData } from '../../../src/common/utils/pluginEventUtils.js';
import { t } from '../../../src/common/utils/i18n.js';
import { AsyncJob } from '../../../src/common/utils/asyncJob.js';
import { AiProvider } from '../../../src/common/aiProvider/index.js';

describe('verified check-only metadata reports', () => {
  for (const scenario of ['missing JUnit results', 'human failure', 'human missing results', 'occupied results directory',
    'resume without results', 'resume occupied results directory', 'resume hook failure']) {
    it(scenario, async () => {
      const root = mkdtempSync(join(tmpdir(), 'verified-report-'));
      const previous = process.exitCode;
      const available = AiProvider.isAiAvailable;
      try {
        AiProvider.isAiAvailable = async () => false;
        const id = '0Af000000000001AAA';
        const human = scenario.startsWith('human');
        const occupied = scenario.endsWith('occupied results directory');
        const resume = scenario.startsWith('resume');
        let submissions = 0;
        const results = join(root, 'results');
        if (occupied) writeFileSync(results, 'occupied');
        const report = { id, done: true, checkOnly: true, success: occupied, status: occupied ? 'Succeeded' : 'Failed',
          details: { componentSuccesses: [], componentFailures: occupied ? [] : [
            { componentType: 'ApexClass', fullName: 'Example', problem: 'Compile error', success: false, problemType: 'Error' },
          ], ...(occupied ? { runTestResult: { numTestsRun: 1, numFailures: 0, totalTime: 5,
            successes: [{ name: 'ExampleTest', methodName: 'works', time: 5 }] } } : {}) } };
        const org = { getUsername: () => 'fixture@example.invalid', getOrgId: () => 'synthetic-org',
          getConnection: () => ({ getApiVersion: () => '66.0', metadata: { checkDeployStatus: async () => report } }) };
        const calls: string[] = [];
        const command = occupied ? 'start' : 'validate';
        const invoke = (flags: object) => runAsyncDeploy({ argv: [] } as any, command, { 'target-org': org, json: !human, ...flags } as any,
          new AsyncJob<any>('fixture', command, value => value === id, root),
          async args => { assert.equal(args[0], command); submissions++; return { id }; }, {
            emitDeploymentStartEvent: async () => {}, buildCheckDeployCommitSummary: async () => {}, setPullRequestData: () => {},
            executePrePostCommands: async (phase, options) => {
              calls.push(phase + ':' + options.success);
              if (phase === 'commandsPostDeploy' && scenario === 'resume hook failure') throw new Error('hook failed');
            },
            emitSalesforceRunEvent: async (_, event) => { calls.push(event.status); },
            checkDeploymentOrgCoverage: async () => assert.fail(), handlePostDeploymentNotifications: async () => assert.fail(),
            comment: async () => { calls.push('comment'); },
          }, async () => assert.fail('native report'), async () => assert.fail('shared coverage'), 1, () => assert.fail('cache'));
        const flags = { 'metadata-dir': 'fixture.zip', 'dry-run': occupied, junit: scenario !== 'human failure', ...(scenario === 'human failure' ? {} : { 'results-dir': results }), async: resume };
        const result = await invoke(flags);
        const markers = () => readdirSync(root, { recursive: true }).map(String);
        if (resume) {
          const retry = () => invoke({ resume: true, 'job-id': id });
          const ambiguous = scenario === 'resume hook failure';
          if (ambiguous) {
            await assert.rejects(retry(), /hook failed/);
            assert(markers().some(file => file.endsWith('uncertain')));
            await assert.rejects(invoke(flags));
          } else {
            const terminal = await retry();
            assert.equal(process.exitCode, 1);
            assert.equal(terminal.done, true);
            assert.equal(terminal.deployId, id);
            assert.equal(terminal.deployStatus, report.status);
            assert.equal(terminal.success, report.success);
            assert.equal(terminal.reportError, t('asyncJobLocalReportFailed'));
            if (!occupied) assert.equal(terminal.details.componentFailures[0].problem, 'Compile error');
            assert.deepEqual(markers().filter(file => file !== 'results'), []);
          }
          await assert.rejects(retry());
          assert.equal(submissions, 1);
          assert.deepEqual(calls, ['commandsPreDeploy:true', occupied ? 'success' : 'failed', 'commandsPostDeploy:false', 'comment']);
          if (!ambiguous) {
            await invoke(flags);
            assert.equal(submissions, 2);
          }
        } else {
          assert.equal(process.exitCode, 1);
          if (human) assert(!result.outputstring.includes('"status":0'));
          if (scenario !== 'human failure') {
            assert(result.outputstring.includes(t('asyncJobLocalReportFailed')));
            assert(!result.outputstring.includes(results));
          }
          if (!occupied) assert.match(result.outputstring, /Compile error/);
          assert.deepEqual(calls, ['commandsPreDeploy:true', 'failed', 'commandsPostDeploy:false', 'comment']);
          assert.deepEqual(markers().filter(file => file !== 'results'), []);
        }
      } finally {
        AiProvider.isAiAvailable = available;
        process.exitCode = previous;
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  it('keeps concurrent plugin files separate even when the deployment id and results directory match', async () => {
    const root = mkdtempSync(join(tmpdir(), 'verified-coverage-'));
    const previous = process.exitCode;
    const cwd = process.cwd();
    try {
      process.chdir(root);
      const dir = join(process.cwd(), 'hardis-report');
      mkdirSync(dir);
      const stale = join(dir, 'apex-coverage-results.json');
      writeFileSync(stale, 'stale');
      const id = '0Af000000000001AAA';
      const defaults: string[] = [];
      const exercise = async (name: string, target?: string, job = id, destinationDir = dir) => {
        const id = job;
        const start = name === 'Start';
        const native = name.startsWith('Native');
        const zero = name === 'Zero';
        const occupied = name === 'Occupied';
        const command = start ? 'start' : 'validate';
        const row = { name, numLocations: 2, numLocationsNotCovered: 1, locationsCovered: [{ line: 7 }], locationsNotCovered: [{ line: 9 }] };
        const report = { id, checkOnly: true, done: true, success: true, status: 'Succeeded', numberTestsTotal: zero ? 0 : 1,
          numberTestsCompleted: zero ? 0 : 1, details: { componentSuccesses: [], componentFailures: [],
            runTestResult: { numTestsRun: zero ? 0 : 1, numFailures: 0, codeCoverage: name === 'NativeMissing' ? [] : [row] } } };
        const username = name + '@example.invalid';
        let swapped = false;
        const org = { getUsername: () => username, getOrgId: () => target ?? name, getConnection: () => ({
          getApiVersion: () => '68.0', metadata: { checkDeployStatus: async () => { swapped = true; return report; } },
        }) };
        const paths: (string | null)[] = [];
        const flags = { 'target-org': org, 'dry-run': start, json: !start, ...(native ? {} : { 'metadata-dir': 'fixture.zip' }),
          'coverage-formatters': ['lcovonly'], 'results-dir': target ? undefined : occupied ? stale : destinationDir };
        const invoke = (input: Record<string, unknown>) => runAsyncDeploy({ argv: [] } as any, command, input,
          new AsyncJob<any>(name, command, value => value === id, root), async args => {
            assert.equal(args[0], command);
            return { id };
          }, {
            emitDeploymentStartEvent: async () => {}, buildCheckDeployCommitSummary: async () => {}, setPullRequestData: () => {},
            executePrePostCommands: async () => {}, comment: async () => {}, handlePostDeploymentNotifications: async () => assert.fail(),
            emitSalesforceRunEvent: async (_, event) => { paths.push((await buildSalesforceRunEventData(event)).coverageFile); },
            checkDeploymentOrgCoverage: async value => { assert.equal(value, 50); },
          }, async args => {
            assert(native && swapped);
            assert(args.includes('--results-dir'));
            const destination = args[args.indexOf('--results-dir') + 1];
            if (target) defaults.push(destination);
            else assert.equal(destination, destinationDir);
            return { status: 0, stdout: JSON.stringify({ status: 0, result: { id } }), stderr: '' };
          }, async () => {}, 1, () => {
            assert(native, 'verified reporting must ignore a replaced CLI cache');
            return { [id]: { 'target-org': username, 'dry-run': true } };
          });
        const resume = name === 'Resume';
        let result = await invoke({ ...flags, async: resume });
        if (resume) {
          assert.equal(result.deployId, id);
          assert.equal(paths.length, 0);
          result = await invoke({ 'target-org': org, json: true, resume: true, 'job-id': id });
        }
        assert.equal(paths.length, 1);
        if (occupied) {
          assert.equal(process.exitCode, 1);
          assert(result.outputstring.includes(t('asyncJobLocalReportFailed')));
          assert(!result.outputstring.includes(stale));
        } else if (resume) {
          assert.equal(result.deployStatus, 'Succeeded');
          assert.match(readFileSync(join(dir, 'coverage', 'lcovonly.info'), 'utf8'), /Resume/);
        } else if (start) {
          const output = JSON.parse(result.outputstring.stdout).stdout;
          assert(output.includes(join(dir, 'coverage')));
          assert(output.includes('Succeeded'));
        } else assert.equal(result.outputstring.result.id, id);
        return paths[0];
      };
      const names = ['Start', 'Validate'];
      const completed = await Promise.allSettled(names.map(name => exercise(name)));
      const paths = completed.map(item => {
        if (item.status === 'rejected') throw item.reason;
        return item.value;
      });
      assert.notEqual(paths[0], paths[1]);
      paths.forEach((file, index) => {
        assert(file);
        const records = JSON.parse(readFileSync(file, 'utf8'));
        assert.deepEqual(Object.keys(records), [join('no-map', names[index])]);
        assert.deepEqual(Object.values<any>(records)[0].s, { 7: 1, 9: 0 });
      });
      const lower = '00D00000000000a';
      const upper = '00D00000000000A';
      const cases = [[lower, id], [upper, id], [lower, '0Af000000000002AAA']];
      for (const [target, job] of cases) assert.equal(await exercise('Native', target, job), null);
      assert.equal(new Set(defaults.map(path => path.toLowerCase())).size, cases.length);
      for (const [index, pair] of cases.entries()) {
        const digest = createHash('sha256').update(JSON.stringify(pair)).digest('hex');
        assert.equal(defaults[index], join('hardis-report', digest));
      }
      for (const path of defaults) {
        assert.equal(path, join('hardis-report', path.slice(-64)));
        assert.match(path.slice(-64), /^[a-f0-9]{64}$/);
      }
      for (const [index, [target, job]] of cases.entries()) await exercise('Case' + index, target + (target === upper ? 'EAQ' : 'EAA'), job);
      for (const [index, path] of defaults.entries()) {
        assert(existsSync(join(path, 'coverage', 'lcovonly.info')), 'verified report must use the native destination');
        assert(readFileSync(join(path, 'coverage', 'lcovonly.info'), 'utf8').includes('Case' + index));
      }
      const recovered = await exercise('Occupied');
      assert(recovered);
      assert.deepEqual(Object.keys(JSON.parse(readFileSync(recovered, 'utf8'))), [join('no-map', 'Occupied')]);
      assert.equal(await exercise('Zero'), null);
      assert.equal(await exercise('Resume'), null);
      const explicit = join(root, 'native-results');
      mkdirSync(join(explicit, 'coverage'), { recursive: true });
      const userReport = join(explicit, 'coverage', 'coverage.json');
      writeFileSync(userReport, 'previous');
      assert.equal(await exercise('NativeMissing', undefined, id, explicit), null);
      const targets = ['NativeEast', 'NativeWest'];
      const files = await Promise.all(targets.map(name => exercise(name, undefined, id, explicit)));
      assert.notEqual(files[0], files[1]);
      files.forEach((file, index) => {
        assert(file);
        assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), [join('no-map', targets[index])]);
      });
      assert.equal(readFileSync(userReport, 'utf8'), 'previous');
      assert.equal(readFileSync(stale, 'utf8'), 'stale');
      assert.equal(await exercise('Fallback', lower), null);
      assert.match(readFileSync(join(defaults[0], 'coverage', 'lcovonly.info'), 'utf8'), /Fallback/);
      writeFileSync('.sfdx-hardis.yml', 'reportDirectory: configured-report\n');
      await exercise('Native', lower);
      const configured = join('configured-report', defaults[0].slice(-64));
      assert.equal(defaults[cases.length], configured);
      await exercise('Configured', lower);
      assert.match(readFileSync(join(configured, 'coverage', 'lcovonly.info'), 'utf8'), /Configured/);
      const owned = await exercise('Explicit');
      assert(owned);
      assert(owned.startsWith(join(process.cwd(), 'configured-report', 'validation-')));
      rmSync(owned);
      writeFileSync(join('configured-report', 'apex-coverage-results.json'), 'stale');
      const missing = await buildSalesforceRunEventData({ event: 'sfdx-hardis:validation-done', checkOnly: true, status: 'success', coverageExpected: true, coverageFile: owned });
      assert.equal(missing.coverageFile, null);
      assert.match(readFileSync(join(dir, 'coverage', 'lcovonly.info'), 'utf8'), /Explicit/);
    } finally {
      process.chdir(cwd);
      process.exitCode = previous;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
