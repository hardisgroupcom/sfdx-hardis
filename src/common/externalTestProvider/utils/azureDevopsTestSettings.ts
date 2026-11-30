import { getEnvVar } from '../../../config/index.js';

/**
 * Azure DevOps settings shared by the test case upsert and the external tests. Same variables and
 * priority as the Azure Boards ticket provider: organization and project are filled from the git
 * remote (AzureBoardsProvider.autoDetectFromGitRemote) before these are read.
 */
export interface AzureDevopsTestSettings {
  serverUrl: string | null;
  teamProject: string | null;
  token: string | null;
}

export const AZURE_DEVOPS_TEST_REQUIRED_ENV_VARS = [
  'SYSTEM_COLLECTIONURI (or an Azure DevOps git remote)',
  'SYSTEM_TEAMPROJECT (or an Azure DevOps git remote)',
  'CI_SFDX_HARDIS_AZURE_TOKEN (or SYSTEM_ACCESSTOKEN or AZURE_DEVOPS_EXT_PAT)',
];

export function readAzureDevopsTestSettings(): AzureDevopsTestSettings {
  return {
    serverUrl: getEnvVar('SYSTEM_COLLECTIONURI'),
    teamProject: getEnvVar('SYSTEM_TEAMPROJECT'),
    token: getEnvVar('CI_SFDX_HARDIS_AZURE_TOKEN') || getEnvVar('SYSTEM_ACCESSTOKEN') || getEnvVar('AZURE_DEVOPS_EXT_PAT'),
  };
}

export function isAzureDevopsTestConfigured(settings: AzureDevopsTestSettings): boolean {
  return Boolean(settings.serverUrl && settings.teamProject && settings.token);
}
