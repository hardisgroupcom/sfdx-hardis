import { expect } from 'chai';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runBackupPostRetrieveCommands } from '../../../src/common/monitoring/monitoringBackupCommands.js';

const commandThis = { ux: { log: () => { } } };

// Appends a line to a file of the current directory, on Windows as on Linux
const append = (text: string) => `node -e "require('fs').appendFileSync('out.txt', '${text};')"`;

describe('monitoringBackupCommands', () => {
  let projectDir: string;
  let previousCwd: string;

  const output = () => (fs.existsSync('out.txt') ? fs.readFileSync('out.txt', 'utf8') : '');

  // The full mocha run resets the cwd between tests: change it in beforeEach
  beforeEach(() => {
    previousCwd = process.cwd();
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-commands-'));
    process.chdir(projectDir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('does nothing when no command is configured', async () => {
    await runBackupPostRetrieveCommands({}, commandThis);
    await runBackupPostRetrieveCommands({ monitoringBackupCommandsPostRetrieve: [] }, commandThis);
    expect(output()).to.equal('');
  });

  it('runs the commands in order, from the root of the repository', async () => {
    await runBackupPostRetrieveCommands(
      { monitoringBackupCommandsPostRetrieve: [{ id: 'one', label: 'First', command: append('1') }, { command: append('2') }] },
      commandThis
    );
    expect(output()).to.equal('1;2;');
  });

  it('goes on after a command that fails', async () => {
    await runBackupPostRetrieveCommands(
      { monitoringBackupCommandsPostRetrieve: [{ label: 'Fails', command: 'node -e "process.exit(3)"' }, { command: append('next') }] },
      commandThis
    );
    expect(output()).to.equal('next;');
  });

  it('skips a definition that is not valid', async () => {
    await runBackupPostRetrieveCommands({ monitoringBackupCommandsPostRetrieve: 'npx prettier' }, commandThis);
    await runBackupPostRetrieveCommands(
      { monitoringBackupCommandsPostRetrieve: [null, { label: 'No command' }, { command: ' ' }, { command: append('valid') }] },
      commandThis
    );
    expect(output()).to.equal('valid;');
  });
});
