import { expect } from 'chai';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { gitCommitFiles } from '../../../src/common/utils/gitUtils.js';

describe('gitCommitFiles()', () => {
  let previousCwd: string;
  let repoDir: string;
  const git = (command: string) => execSync(`git ${command}`, { cwd: repoDir, encoding: 'utf8' }).trim();

  beforeEach(() => {
    previousCwd = process.cwd();
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfdx-hardis-commit-files-'));
    git('init -q');
    git('config user.email test@example.com');
    git('config user.name test');
    git('config commit.gpgsign false');
    fs.writeFileSync(path.join(repoDir, 'a.txt'), 'a\n');
    fs.writeFileSync(path.join(repoDir, 'b.txt'), 'b\n');
    git('add -A');
    git('commit -q -m init');
    process.chdir(repoDir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it('commits the listed files alone, leaving another staged file out of the commit', async () => {
    fs.writeFileSync(path.join(repoDir, 'a.txt'), 'a changed\n');
    fs.writeFileSync(path.join(repoDir, 'b.txt'), 'b changed\n');
    git('add b.txt');
    const hash = await gitCommitFiles(['a.txt'], 'chore(sfdx-hardis): apply replacement rules');
    expect(hash).to.not.equal('');
    expect(git('log -1 --format=%s')).to.equal('chore(sfdx-hardis): apply replacement rules');
    expect(git('show --name-only --format= HEAD')).to.equal('a.txt');
    // b.txt is still staged, not committed
    expect(git('diff --cached --name-only')).to.equal('b.txt');
  });

  it('commits the other files when a listed file was staged as new and then deleted', async () => {
    fs.writeFileSync(path.join(repoDir, 'c.txt'), 'c\n');
    git('add c.txt');
    fs.rmSync(path.join(repoDir, 'c.txt'));
    fs.writeFileSync(path.join(repoDir, 'a.txt'), 'a changed\n');
    const hash = await gitCommitFiles(['a.txt', 'c.txt'], 'chore: clean');
    expect(hash).to.not.equal('');
    expect(git('show --name-only --format= HEAD')).to.equal('a.txt');
  });

  it('commits a list of files too long for one command line', async () => {
    const files: string[] = [];
    for (let index = 0; index < 150; index++) {
      const file = `a-file-with-a-rather-long-name-to-fill-the-command-line-${index}.txt`;
      fs.writeFileSync(path.join(repoDir, file), `${index}\n`);
      files.push(file);
    }
    const hash = await gitCommitFiles(files, 'chore: many files');
    expect(hash).to.not.equal('');
    expect(git('show --name-only --format= HEAD').split('\n')).to.have.length(150);
  });

  it('returns an empty string when no listed file has a change', async () => {
    expect(await gitCommitFiles(['a.txt'], 'chore: nothing')).to.equal('');
  });
});
