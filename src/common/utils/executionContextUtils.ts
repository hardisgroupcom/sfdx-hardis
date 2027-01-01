// Where the command runs: temporary folders, CI home folder, monitoring job, Docker, web or local.
import c from 'chalk';
import * as child from 'child_process';
import fs from './fsUtils.js';
import * as os from 'os';
import * as path from 'path';
import * as util from 'util';
import { t } from './i18n.js';
import { isCI } from './envUtils.js';
import { uxLog } from './uxLog.js';
import { git } from './gitCommands.js';

const exec = util.promisify(child.exec);

export async function createTempDir() {
  const tmpDir = path.join(os.tmpdir(), 'sfdx-hardis-' + Math.random().toString(36).substring(7));
  await fs.ensureDir(tmpDir);
  return tmpDir;
}

// Delete a temporary directory without ever failing the command that used it.
// On Windows a directory used as the working directory of a child command can stay locked
// (EBUSY / EPERM) for a while after the command returns, and a leftover temp folder is never
// worth interrupting the work that produced it.
export async function removeTempDir(tmpDir: string): Promise<void> {
  try {
    await fs.remove(tmpDir);
  } catch (e: any) {
    uxLog("warning", this, c.yellow(t('unableToDeleteTempDir', { tmpDir: tmpDir, error: e.message || e })));
  }
}

// Caching methods
const SFDX_LOCAL_FOLDER = '/root/.sfdx';
const TMP_COPY_FOLDER = '.cache/sfdx-hardis/.sfdx';
let RESTORED = false;

// Put local sfdx folder in tmp/sfdx-hardis-local for CI tools needing cache/artifacts to be within repo dir
export async function copyLocalSfdxInfo() {
  if (!isCI) {
    return;
  }
  if (fs.existsSync(SFDX_LOCAL_FOLDER)) {
    await fs.ensureDir(path.dirname(TMP_COPY_FOLDER));
    await fs.copy(SFDX_LOCAL_FOLDER, TMP_COPY_FOLDER, {
      dereference: true,
      overwrite: true,
    });
    // uxLog("other", this, `[cache] Copied SF CLI cache in ${TMP_COPY_FOLDER} for later reuse`);
    // const files = fs.readdirSync(TMP_COPY_FOLDER, {withFileTypes: true}).map(item => item.name);
    // uxLog("other", this, '[cache]' + JSON.stringify(files));
  }
}

// Restore only once local Sfdx folder
export async function restoreLocalSfdxInfo() {
  if (!isCI || RESTORED === true) {
    return;
  }
  if (fs.existsSync(TMP_COPY_FOLDER)) {
    await fs.copy(TMP_COPY_FOLDER, SFDX_LOCAL_FOLDER, {
      dereference: true,
      overwrite: false,
    });
    // uxLog("other", this, '[cache] Restored cache for CI');
    // const files = fs.readdirSync(SFDX_LOCAL_FOLDER, {withFileTypes: true}).map(item => item.name);
    // uxLog("other", this, '[cache]' + JSON.stringify(files));
    RESTORED = true;
  }
}

export async function isMonitoringJob() {
  if (process.env.SFDX_HARDIS_MONITORING === 'true') {
    return true;
  }
  if (!isCI) {
    return false;
  }
  const repoName = await git().revparse('--show-toplevel');
  // Marker file of the monitoring repository template: the repository can then have any name
  if (fs.existsSync(path.join(repoName, 'THIS_IS_MONITORING'))) {
    return true;
  }
  if (isCI && repoName.includes('monitoring')) {
    return true;
  }
  return false;
}

// Ugly hack but no choice
// It happens that in case of huge logs, process.exit triggers a blocking error.
// Remove them, as anyway we want to stop the process.
export function killBoringExitHandlers() {
  const listeners = process.listeners('exit');
  for (const listener of listeners) {
    if (listener.toString().includes("function onExit ()")) {
      process.removeListener('exit', listener);
    }
  }
}

export async function isDockerRunning(): Promise<boolean> {
  try {
    await exec("docker info");
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  catch (e) {
    return false;
  }
  return true;
}

export function getExecutionContext(): "web" | "local" {
  const env = process.env;
  // GitHub Codespaces / github.dev
  if (env.CODESPACES || env.GITHUB_CODESPACE_TOKEN) {
    return "web";
  }
  // Salesforce Code Builder (commonly sets Salesforce-specific vars)
  if (env.CODE_BUILDER_URI) {
    return "web";
  }
  // Check for containerized/cloud workspaces
  if (env.CLOUD_SHELL || env.CLOUD_ENV) {
    return "web";
  }
  // Default: assume local
  return "local";
}
