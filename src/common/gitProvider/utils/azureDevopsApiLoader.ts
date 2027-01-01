// The Azure DevOps client, loaded when a provider connects to Azure DevOps and not at the start of every
// command: the provider classes are imported whatever the git provider in use.
import { createRequire } from 'module';
import type * as azdev from 'azure-devops-node-api';

const require = createRequire(import.meta.url);

/** Synchronous, because it is used in constructors. Node keeps the package once it is loaded. */
export function loadAzureDevopsApi(): typeof azdev {
  return require('azure-devops-node-api');
}
