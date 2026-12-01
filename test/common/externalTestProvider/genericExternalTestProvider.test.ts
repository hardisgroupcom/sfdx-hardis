/* eslint-disable @typescript-eslint/no-unused-expressions */
import { expect } from 'chai';
import { GenericExternalTestProvider, parseGenericExternalTestResult, parseTestReport } from '../../../src/common/externalTestProvider/genericExternalTestProvider.js';
import type { ExternalTestGate } from '../../../src/common/externalTestProvider/utils/externalTestTypes.js';

const CTRF = JSON.stringify({
  results: {
    tool: { name: 'aer' },
    tests: [
      { name: 'AccountServiceTest.createsAccount', status: 'passed' },
      { name: 'InvoiceTest.sendsInvoice', status: 'failed', message: 'Expected 2, got 1' },
      { name: 'LegacyTest.ignored', status: 'skipped' },
    ],
  },
});

const JUNIT = `<?xml version="1.0"?>
<testsuites>
  <testsuite name="apex">
    <testcase classname="AccountServiceTest" name="createsAccount"/>
    <testcase classname="InvoiceTest" name="sendsInvoice"><failure message="Expected 2, got 1">stack</failure></testcase>
    <testcase classname="LegacyTest" name="ignored"><skipped/></testcase>
  </testsuite>
</testsuites>`;

describe('GenericExternalTestProvider', () => {
  it('reads a CTRF report written to the report file first', () => {
    const result = parseGenericExternalTestResult({ stdout: '{"status":"passed"}', exitCode: 0, reportContent: CTRF, fallbackName: 'gate' });
    expect(result.tests!.map((test) => test.status)).to.deep.equal(['passed', 'failed', 'skipped']);
    expect(result.tests![1].message).to.equal('Expected 2, got 1');
  });

  it('reads a JUnit report', () => {
    const tests = parseTestReport(JUNIT)!;
    expect(tests.map((test) => `${test.name}:${test.status}`)).to.deep.equal([
      'AccountServiceTest.createsAccount:passed',
      'InvoiceTest.sendsInvoice:failed',
      'LegacyTest.ignored:skipped',
    ]);
    expect(tests[1].message).to.equal('Expected 2, got 1');
    expect(tests[0].suite).to.equal('apex');
  });

  it('reads the tests of a JSON object on the last line of the output', () => {
    const stdout = ['Running...', '{"runs":[{"id":"r1","url":"https://tests.example/r1"}],"tests":[{"name":"Login","status":"pass","ticket":"PROJ-1"}]}'].join('\n');
    const result = parseGenericExternalTestResult({ stdout, exitCode: 0, reportContent: null, fallbackName: 'gate' });
    expect(result.runs).to.deep.equal([{ id: 'r1', url: 'https://tests.example/r1', label: undefined }]);
    expect(result.tests).to.deep.equal([
      { name: 'Login', status: 'passed', ticket: 'PROJ-1', suite: undefined, run: undefined, finishedAt: undefined, message: undefined },
    ]);
  });

  it('returns only the runs a trigger command started', () => {
    const result = parseGenericExternalTestResult({ stdout: '{"runs":[{"id":"r2"}]}', exitCode: 0, reportContent: null, fallbackName: 'gate' });
    expect(result.runs).to.have.lengthOf(1);
    expect(result.tests).to.be.undefined;
  });

  it('falls back on the exit code, with the end of the error output as message', () => {
    const passed = parseGenericExternalTestResult({ stdout: 'all good', exitCode: 0, reportContent: null, fallbackName: 'Unit tests' });
    expect(passed.tests).to.deep.equal([{ name: 'Unit tests', status: 'passed', message: undefined }]);
    const failed = parseGenericExternalTestResult({ stdout: '', exitCode: 1, reportContent: null, fallbackName: 'Unit tests', errorOutput: 'line1\nboom' });
    expect(failed.tests![0].status).to.equal('failed');
    expect(failed.tests![0].message).to.equal('line1\nboom');
  });

  it('ignores a report file that is neither CTRF nor JUnit', () => {
    expect(parseTestReport('not a report')).to.be.null;
    const result = parseGenericExternalTestResult({ stdout: '', exitCode: 0, reportContent: 'garbage', fallbackName: 'gate' });
    expect(result.tests![0].status).to.equal('passed');
  });

  it('is named by the tool its declaration gives, else Generic command', () => {
    expect(new GenericExternalTestProvider({ provider: 'generic', label: ' aer ' }).getLabel()).to.equal('aer');
    expect(new GenericExternalTestProvider({ provider: 'generic' }).getLabel()).to.equal('Generic command');
    expect(new GenericExternalTestProvider().getLabel()).to.equal('Generic command');
  });

  it('gives VS Code the fields of its external tests, its commands first and the rarely changed ones last', () => {
    const provider = new GenericExternalTestProvider();
    const pre = provider.getGateFields('pre-deploy')!;
    expect(pre.slice(0, 5).map((field) => field.key)).to.deep.equal(['label', 'mode', 'parameters.checkCommand', 'parameters.runCommand', 'parameters.needsOrg']);
    expect(pre.find((field) => field.key === 'parameters.checkCommand')!.showWhen).to.deep.equal({ key: 'mode', values: ['check'] });
    expect(pre.find((field) => field.key === 'suites')!.description).to.contain('SFDX_HARDIS_EXTERNAL_TEST_SUITES');
    expect(pre[pre.length - 1].key).to.equal('id');
    expect(pre.filter((field) => field.group === 'advanced').map((field) => field.key)).to.include.members(['environment', 'allowFailure', 'id']);
    const post = provider.getGateFields('post-deploy')!;
    expect(post.map((field) => field.key)).to.not.include.members(['mode', 'parameters.checkCommand', 'allowFailure', 'maxAgeDays']);
    expect(post.map((field) => field.key)).to.include('parameters.runCommand');
  });

  it('needs an org unless the gate says its tests run on the sources', () => {
    const provider = new GenericExternalTestProvider();
    expect(provider.needsOrg({ id: 'a', provider: 'generic' })).to.be.true;
    expect(provider.needsOrg({ id: 'a', provider: 'generic', parameters: { needsOrg: false } })).to.be.false;
  });

  it('requires the command of the mode of the gate', () => {
    const provider = new GenericExternalTestProvider();
    const gate: ExternalTestGate = { id: 'unit', provider: 'generic', parameters: {} };
    expect(provider.getDefinitionErrors(gate, 'pre-deploy')[0]).to.contain('parameters.checkCommand');
    expect(provider.getDefinitionErrors({ ...gate, mode: 'run' }, 'pre-deploy')[0]).to.contain('parameters.runCommand');
    expect(provider.getDefinitionErrors(gate, 'post-deploy')[0]).to.contain('parameters.runCommand');
    expect(provider.getDefinitionErrors({ ...gate, parameters: { checkCommand: 'node check.js' } }, 'pre-deploy')).to.deep.equal([]);
  });
});
