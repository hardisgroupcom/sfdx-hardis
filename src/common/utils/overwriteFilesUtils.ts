// The two files of manifest/ that keep items out of a deployment: package-no-overwrite.xml and
// package-deploy-on-change-only.xml. Both are found the same way.
import { SfError } from '@salesforce/core';
import c from 'chalk';
import * as path from 'path';
import { getConfig } from '../../config/index.js';
import fs from './fsUtils.js';
import { t } from './i18n.js';
import { uxLog } from './index.js';

export interface OverwriteFileDefinition {
  /** Paths looked for in this order: the current name, then the former one */
  defaultPaths: string[];
  /** Property and variable giving another file, the variable wins */
  configProperty: string;
  envVariable: string;
}

export const NO_OVERWRITE_FILE: OverwriteFileDefinition = {
  defaultPaths: ['manifest/package-no-overwrite.xml', 'manifest/packageDeployOnce.xml'],
  configProperty: 'packageNoOverwritePath',
  envVariable: 'PACKAGE_NO_OVERWRITE_PATH',
};

export const DEPLOY_ON_CHANGE_ONLY_FILE: OverwriteFileDefinition = {
  defaultPaths: ['manifest/package-deploy-on-change-only.xml', 'manifest/packageDeployOnChange.xml'],
  configProperty: 'packageDeployOnChangeOnlyPath',
  envVariable: 'PACKAGE_DEPLOY_ON_CHANGE_ONLY_PATH',
};

/** The file to use for the current branch, null when the project has none */
export async function resolveOverwriteFile(definition: OverwriteFileDefinition, commandThis: any): Promise<string | null> {
  const config = await getConfig('branch');
  const customPath = process.env[definition.envVariable] || config?.[definition.configProperty];
  if (customPath) {
    if (!fs.existsSync(customPath)) {
      throw new SfError(`${definition.configProperty} property or ${definition.envVariable} leads not existing file ${customPath}`);
    }
    uxLog('log', commandThis, c.grey(t('usingCustomOverwriteFile', { name: path.basename(definition.defaultPaths[0]), file: customPath })));
    return customPath;
  }
  return definition.defaultPaths.map((file) => path.resolve(file)).find((file) => fs.existsSync(file)) || null;
}
