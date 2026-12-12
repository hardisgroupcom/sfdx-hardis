import * as path from 'path';
import fs from '../utils/fsUtils.js';
import { PACKAGE_ROOT_DIR } from '../../settings.js';

export const GITLAB_CI_FILE = '.gitlab-ci.yml';

const GITLAB_CI_TEMPLATE = path.join(PACKAGE_ROOT_DIR, 'defaults', 'monitoring', GITLAB_CI_FILE);

export type MonitoringGitlabCiStatus = 'updated' | 'unchanged' | 'skipped';

// With AUTO_UPDATE_GITLAB_CI_YML set, the .gitlab-ci.yml of a monitoring repository is replaced by the one that ships
// with sfdx-hardis. The next step of the pipeline (git add --all) then commits it with the org state.
export async function updateMonitoringGitlabCi(repoDir = process.cwd()): Promise<MonitoringGitlabCiStatus> {
  const localFile = path.join(repoDir, GITLAB_CI_FILE);
  if (!process.env?.AUTO_UPDATE_GITLAB_CI_YML || !fs.existsSync(localFile)) {
    return 'skipped';
  }
  const localContent = await fs.readFile(localFile, 'utf8');
  const latestContent = await fs.readFile(GITLAB_CI_TEMPLATE, 'utf8');
  if (localContent === latestContent) {
    return 'unchanged';
  }
  await fs.writeFile(localFile, latestContent);
  return 'updated';
}
