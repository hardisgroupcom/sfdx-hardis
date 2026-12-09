import * as path from 'path';
import fs from '../utils/fsUtils.js';

// npm never publishes a file named .gitignore, so the package ships it under this name
const SHIPPED_GITIGNORE = 'gitignore';

/**
 * Adds to `targetDir` the files of a monitoring repository: the monitoring defaults, then the
 * project `sf project generate` wrote to `generatedDir`. A file the repository already has is kept
 * (its package.json, Git hooks, MegaLinter and sfdx-hardis settings...), except a README of fewer
 * than 5 lines, the one a new git repository gets. An existing .gitignore gets the lines of the
 * monitoring one it lacks, among them those that keep certificates and Connected Apps out of the backup.
 */
export async function copyMonitoringProjectFiles(generatedDir: string, defaultsDir: string, targetDir: string): Promise<void> {
  const readme = path.join(targetDir, 'README.md');
  if (fs.existsSync(readme) && fs.readFileSync(readme, 'utf8').split('\n').length < 5) {
    await fs.remove(readme);
  }
  const shippedGitIgnore = path.join(defaultsDir, SHIPPED_GITIGNORE);
  await fs.copy(defaultsDir, targetDir, { overwrite: false, filter: (src) => src !== shippedGitIgnore });
  if (fs.existsSync(shippedGitIgnore)) {
    await addMissingLines(shippedGitIgnore, path.join(targetDir, '.gitignore'));
  }
  await fs.copy(generatedDir, targetDir, { overwrite: false });
}

async function addMissingLines(sourceFile: string, targetFile: string): Promise<void> {
  if (!fs.existsSync(targetFile)) {
    await fs.copy(sourceFile, targetFile);
    return;
  }
  const target = await fs.readFile(targetFile, 'utf8');
  const targetLines = new Set(target.split(/\r?\n/).map((line) => line.trim()));
  const sourceLines = (await fs.readFile(sourceFile, 'utf8')).split(/\r?\n/).map((line) => line.trim());
  const missingLines = [...new Set(sourceLines.filter((line) => line !== '' && !targetLines.has(line)))];
  if (missingLines.length > 0) {
    const separator = target === '' || target.endsWith('\n') ? '' : '\n';
    await fs.writeFile(targetFile, target + separator + missingLines.join('\n') + '\n', 'utf8');
  }
}
