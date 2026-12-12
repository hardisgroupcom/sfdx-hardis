import { expect } from 'chai';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { copyMonitoringProjectFiles } from '../../../src/common/monitoring/monitoringProjectFiles.js';

function write(dir: string, file: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
}

function read(dir: string, file: string): string {
  return fs.readFileSync(path.join(dir, file), 'utf8');
}

describe('copyMonitoringProjectFiles()', () => {
  let root: string;
  let generatedDir: string;
  let defaultsDir: string;
  let targetDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'monitoring-project-files-'));
    generatedDir = path.join(root, 'generated');
    defaultsDir = path.join(root, 'defaults');
    targetDir = path.join(root, 'target');
    fs.mkdirSync(targetDir);
    write(generatedDir, 'sfdx-project.json', '{"generated":true}');
    write(generatedDir, 'package.json', '{"name":"generated"}');
    write(generatedDir, '.husky/pre-commit', 'npm run precommit');
    write(generatedDir, '.gitignore', 'node_modules\n');
    write(generatedDir, 'README.md', '# Salesforce DX Project\n\n1\n2\n3\n4\n');
    write(defaultsDir, '.mega-linter.yml', 'defaults: true\n');
    write(defaultsDir, '.sfdx-hardis.yml', 'defaults: true\n');
    write(defaultsDir, 'Jenkinsfile', 'pipeline {}\n');
    write(defaultsDir, 'manifest/package-skip-items.xml', '<Package/>\n');
    write(defaultsDir, 'README.md', '# Monitoring\n');
    write(defaultsDir, 'gitignore', 'node_modules\n**/*.crt-meta.xml\n**/*.connectedApp-meta.xml\n');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('gives an empty repository the monitoring defaults, then the generated project', async () => {
    await copyMonitoringProjectFiles(generatedDir, defaultsDir, targetDir);
    expect(read(targetDir, 'sfdx-project.json')).to.equal('{"generated":true}');
    expect(read(targetDir, 'package.json')).to.equal('{"name":"generated"}');
    expect(read(targetDir, 'Jenkinsfile')).to.equal('pipeline {}\n');
    expect(read(targetDir, 'manifest/package-skip-items.xml')).to.equal('<Package/>\n');
    expect(read(targetDir, 'README.md')).to.equal('# Monitoring\n');
    expect(read(targetDir, '.gitignore')).to.equal('node_modules\n**/*.crt-meta.xml\n**/*.connectedApp-meta.xml\n');
    expect(fs.existsSync(path.join(targetDir, 'gitignore'))).to.equal(false);
  });

  it('keeps the files a repository already has and adds the missing ones', async () => {
    write(targetDir, 'package.json', '{"name":"mine"}');
    write(targetDir, '.husky/pre-commit', 'npm test');
    write(targetDir, '.mega-linter.yml', 'mine: true\n');
    write(targetDir, '.sfdx-hardis.yml', 'mine: true\n');
    write(targetDir, 'README.md', '# Mine\n\n1\n2\n3\n4\n');
    await copyMonitoringProjectFiles(generatedDir, defaultsDir, targetDir);
    expect(read(targetDir, 'package.json')).to.equal('{"name":"mine"}');
    expect(read(targetDir, '.husky/pre-commit')).to.equal('npm test');
    expect(read(targetDir, '.mega-linter.yml')).to.equal('mine: true\n');
    expect(read(targetDir, '.sfdx-hardis.yml')).to.equal('mine: true\n');
    expect(read(targetDir, 'README.md')).to.equal('# Mine\n\n1\n2\n3\n4\n');
    expect(read(targetDir, 'sfdx-project.json')).to.equal('{"generated":true}');
    expect(read(targetDir, 'Jenkinsfile')).to.equal('pipeline {}\n');
  });

  it('replaces a README of fewer than 5 lines, as a new git repository gets one', async () => {
    write(targetDir, 'README.md', '# my-repo\n');
    await copyMonitoringProjectFiles(generatedDir, defaultsDir, targetDir);
    expect(read(targetDir, 'README.md')).to.equal('# Monitoring\n');
  });

  it('adds to an existing .gitignore only the monitoring lines it lacks', async () => {
    write(targetDir, '.gitignore', 'node_modules\n.env');
    await copyMonitoringProjectFiles(generatedDir, defaultsDir, targetDir);
    expect(read(targetDir, '.gitignore')).to.equal('node_modules\n.env\n**/*.crt-meta.xml\n**/*.connectedApp-meta.xml\n');
    expect(fs.existsSync(path.join(targetDir, 'gitignore'))).to.equal(false);
  });

  it('leaves an existing .gitignore that has every monitoring line unchanged', async () => {
    const gitIgnore = '**/*.connectedApp-meta.xml\n**/*.crt-meta.xml\nnode_modules\n';
    write(targetDir, '.gitignore', gitIgnore);
    await copyMonitoringProjectFiles(generatedDir, defaultsDir, targetDir);
    expect(read(targetDir, '.gitignore')).to.equal(gitIgnore);
  });
});
