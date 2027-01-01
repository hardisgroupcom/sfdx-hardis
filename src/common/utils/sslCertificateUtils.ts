// SSL certificate and External Client App of a CI/CD org connection.
import c from 'chalk';
import * as crypto from 'crypto';
import fs from './fsUtils.js';
import * as os from 'os';
import * as path from 'path';
import { Connection, SfError } from '@salesforce/core';
import { CONSTANTS, getApiVersion, getApiVersionNumber } from '../../config/index.js';
import { prompts } from './prompts.js';
import { encryptFile } from '../cryptoUtils.js';
import { deployMetadatas } from './deployUtils.js';
import { isProductionOrg, promptProfiles, promptUserEmail } from './orgUtils.js';
import { WebSocketClient } from '../websocketClient.js';
import { t } from './i18n.js';
import { isAgentMode, isCI } from './envUtils.js';
import { uxLog } from './uxLog.js';
import { createTempDir } from './executionContextUtils.js';
import { execCommand } from './execUtils.js';

// Generate External Client App metadata files in a temporary directory
// Heuristic detection of a deploy failure caused by an auth app (External Client App) that already exists,
// including the common case where the org refuses the provided credentials/consumer key of an existing app.
function isAuthAppAlreadyExistsError(error: any): boolean {
  const haystack = (typeof error === 'string' ? error : (error?.message || '') + ' ' + JSON.stringify(error || {})).toLowerCase();
  return [
    'already exists',
    'duplicate value found',
    'duplicate_developer_name',
    'duplicate developer name',
    'consumer key',
    'already in use',
    'name is already',
    'value already exists',
  ].some((needle) => haystack.includes(needle));
}

// Escape the few characters that are not valid as-is inside an XML text node
function escapeXml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function generateExternalClientAppMetadata(
  appName: string,
  profileName: string,
  contactEmail: string,
  crtContent: string,
  consumerKey: string,
  tmpDir: string,
  conn: Connection,
  description: string = 'External Client App for sfdx-hardis CI/CD authentication'
): Promise<void> {
  // 1. ExternalClientApplication (.eca-meta.xml)
  const ecaMetadata = `<?xml version="1.0" encoding="UTF-8"?>
<ExternalClientApplication xmlns="http://soap.sforce.com/2006/04/metadata">
    <contactEmail>${contactEmail}</contactEmail>
    <description>${escapeXml(description)}</description>
    <distributionState>Local</distributionState>
    <isProtected>false</isProtected>
    <label>${appName}</label>
</ExternalClientApplication>`;

  // 2. ExtlClntAppOauthSettings (.ecaOauth-meta.xml)
  const ecaOauthSettings = `<?xml version="1.0" encoding="UTF-8"?>
<ExtlClntAppOauthSettings xmlns="http://soap.sforce.com/2006/04/metadata">
    <commaSeparatedOauthScopes>Api, Web, RefreshToken</commaSeparatedOauthScopes>
    <externalClientApplication>${appName}</externalClientApplication>
    <label>${appName} OAuth Settings</label>
</ExtlClntAppOauthSettings>`;

  // 3. ExtlClntAppGlobalOauthSettings (.ecaGlblOauth-meta.xml)
  const ecaGlobalOauthSettings = `<?xml version="1.0" encoding="UTF-8"?>
<ExtlClntAppGlobalOauthSettings xmlns="http://soap.sforce.com/2006/04/metadata">
    <callbackUrl>http://localhost:1717/OauthRedirect</callbackUrl>
    <certificate>${crtContent}</certificate>
    <consumerKey>${consumerKey}</consumerKey>
    <externalClientApplication>${appName}</externalClientApplication>
    <isClientCredentialsFlowEnabled>false</isClientCredentialsFlowEnabled>
    <isCodeCredFlowEnabled>false</isCodeCredFlowEnabled>
    <isCodeCredPostOnly>false</isCodeCredPostOnly>
    <isConsumerSecretOptional>true</isConsumerSecretOptional>
    <isDeviceFlowEnabled>false</isDeviceFlowEnabled>
    <isIntrospectAllTokens>false</isIntrospectAllTokens>
    <isNamedUserJwtEnabled>false</isNamedUserJwtEnabled>
    <isPkceRequired>false</isPkceRequired>
    <isRefreshTokenRotationEnabled>false</isRefreshTokenRotationEnabled>
    <isSecretRequiredForRefreshToken>false</isSecretRequiredForRefreshToken>
    <isSecretRequiredForTokenExchange>false</isSecretRequiredForTokenExchange>
    <isTokenExchangeEnabled>false</isTokenExchangeEnabled>
    <label>${appName} Global OAuth</label>
    <shouldRotateConsumerKey>false</shouldRotateConsumerKey>
    <shouldRotateConsumerSecret>false</shouldRotateConsumerSecret>
</ExtlClntAppGlobalOauthSettings>`;

  // 4. ExtlClntAppOauthConfigurablePolicies (.ecaOauthPlcy-meta.xml)
  // - 4 hours refresh token validity
  // - Admin approved / pre-authorized for selected profile
  const ecaOauthPolicies = `<?xml version="1.0" encoding="UTF-8"?>
<ExtlClntAppOauthConfigurablePolicies xmlns="http://soap.sforce.com/2006/04/metadata">
    <commaSeparatedProfile>${profileName}</commaSeparatedProfile>
    <externalClientApplication>${appName}</externalClientApplication>
    <ipRelaxationPolicyType>Enforce</ipRelaxationPolicyType>
    <isClientCredentialsFlowEnabled>false</isClientCredentialsFlowEnabled>
    <isGuestCodeCredFlowEnabled>false</isGuestCodeCredFlowEnabled>
    ${getApiVersionNumber(conn) >= 61 && getApiVersionNumber(conn) <= 63 ? '<isNamedUserJwtEnabled>true</isNamedUserJwtEnabled>' : ''}
    <isTokenExchangeFlowEnabled>false</isTokenExchangeFlowEnabled>
    <label>${appName}OAuthSettings_defaultPolicy</label>
    <permittedUsersPolicyType>AdminApprovedPreAuthorized</permittedUsersPolicyType>
    <refreshTokenPolicyType>SpecificLifetime</refreshTokenPolicyType>
    <refreshTokenValidityPeriod>4</refreshTokenValidityPeriod>
    <refreshTokenValidityUnit>Hours</refreshTokenValidityUnit>
    <requiredSessionLevel>STANDARD</requiredSessionLevel>
</ExtlClntAppOauthConfigurablePolicies>`;

  // 5. ExtlClntAppConfigurablePolicies (.ecaPlcy-meta.xml)
  const extlClntAppPolicies = `<?xml version="1.0" encoding="UTF-8"?>
<ExtlClntAppConfigurablePolicies xmlns="http://soap.sforce.com/2006/04/metadata">
    <externalClientApplication>${appName}</externalClientApplication>
    <isEnabled>true</isEnabled>
    <isOauthPluginEnabled>true</isOauthPluginEnabled>
    <label>${appName}_defaultPolicy</label>
</ExtlClntAppConfigurablePolicies>`;

  // 6. Package.xml
  const packageXml = `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <types>
        <members>${appName}</members>
        <name>ExternalClientApplication</name>
    </types>
    <types>
        <members>${appName}OAuthSettings</members>
        <name>ExtlClntAppOauthSettings</name>
    </types>
    <types>
        <members>${appName}GlblOAuth</members>
        <name>ExtlClntAppGlobalOauthSettings</name>
    </types>
    <types>
        <members>${appName}OAuthSettings_defaultPolicy</members>
        <name>ExtlClntAppOauthConfigurablePolicies</name>
    </types>
    <types>
        <members>${appName}_defaultPolicy</members>
        <name>ExtlClntAppConfigurablePolicies</name>
    </types>
    <version>${getApiVersion()}</version>
</Package>`;

  // Create directories
  const externalClientAppsDir = path.join(tmpDir, 'externalClientApps');
  const extlClntAppOauthSettingsDir = path.join(tmpDir, 'extlClntAppOauthSettings');
  const extlClntAppGlobalOauthSetsDir = path.join(tmpDir, 'extlClntAppGlobalOauthSets');
  const extlClntAppOauthPoliciesDir = path.join(tmpDir, 'extlClntAppOauthPolicies');
  const extlClntAppPoliciesDir = path.join(tmpDir, 'extlClntAppPolicies');

  await fs.ensureDir(externalClientAppsDir);
  await fs.ensureDir(extlClntAppOauthSettingsDir);
  await fs.ensureDir(extlClntAppGlobalOauthSetsDir);
  await fs.ensureDir(extlClntAppOauthPoliciesDir);
  await fs.ensureDir(extlClntAppPoliciesDir);

  // Write files
  await fs.writeFile(path.join(tmpDir, 'package.xml'), packageXml);
  await fs.writeFile(
    path.join(externalClientAppsDir, `${appName}.eca-meta.xml`),
    ecaMetadata
  );
  await fs.writeFile(
    path.join(extlClntAppOauthSettingsDir, `${appName}OAuthSettings.ecaOauth-meta.xml`),
    ecaOauthSettings
  );
  await fs.writeFile(
    path.join(extlClntAppGlobalOauthSetsDir, `${appName}GlblOAuth.ecaGlblOauth-meta.xml`),
    ecaGlobalOauthSettings
  );
  await fs.writeFile(
    path.join(extlClntAppOauthPoliciesDir, `${appName}OAuthSettings_defaultPolicy.ecaOauthPlcy-meta.xml`),
    ecaOauthPolicies
  );
  await fs.writeFile(
    path.join(extlClntAppPoliciesDir, `${appName}_defaultPolicy.ecaPlcy-meta.xml`),
    extlClntAppPolicies
  );
}

// Generate SSL certificate in temporary folder and copy the key in project directory
export async function generateSSLCertificate(
  branchName: string,
  folder: string,
  commandThis: any,
  conn: any,
  options: any
) {
  // Ask the user whether sfdx-hardis should generate a self-signed certificate, or whether they want
  // to use their own CA-signed certificate (in that case, the External Client App must be created manually).
  if (!isCI && !isAgentMode()) {
    const certSourceResponse = await prompts({
      type: 'select',
      name: 'value',
      message: c.cyanBright(t('howDoYouWantToProvideCertificate')),
      description: t('descHowDoYouWantToProvideCertificate'),
      choices: [
        {
          title: t('titleSelfSignedCertificate'),
          value: 'selfSigned',
          description: t('descSelfSignedCertificate'),
        },
        {
          title: t('titleCaSignedCertificate'),
          value: 'caSigned',
          description: t('descCaSignedCertificate'),
        },
      ],
      initial: 0,
    });
    if (certSourceResponse.value === 'caSigned') {
      await configureCaSignedCertificate(branchName, commandThis);
      return { mode: 'caSigned' as const };
    }
  }
  uxLog("action", commandThis, c.cyan(t('generatingSslCertificate')));
  const tmpDir = await createTempDir();
  const prevDir = process.cwd();
  process.chdir(tmpDir);
  try {
    const sslCommand =
      'openssl req -nodes -newkey rsa:2048 -keyout server.key -out server.csr -subj "/C=GB/ST=Paris/L=Paris/O=Hardis Group/OU=sfdx-hardis/CN=hardis-group.com"';
    await execCommand(sslCommand, this, { output: true, fail: true });
    await execCommand('openssl x509 -req -sha256 -days 3650 -in server.csr -signkey server.key -out server.crt', this, {
      output: true,
      fail: true,
    });
  } catch (e) {
    uxLog("error", commandThis, c.red(t('errorGeneratingSslCertificate')));
    throw e;
  }
  process.chdir(prevDir);
  // Copy certificate key in local project
  await fs.ensureDir(folder);
  const targetKeyFile = path.join(folder, `${branchName}.key`);
  await fs.copy(path.join(tmpDir, 'server.key'), targetKeyFile);
  const encryptionKey = await encryptFile(targetKeyFile);
  WebSocketClient.sendReportFileMessage(targetKeyFile, t('encryptedSslCertificateKeyForBranch', { branchName }), 'report');
  const encryptedCertificateValue = await fs.readFile(targetKeyFile, 'utf8');
  // Copy certificate file in user home project
  const crtFile = path.join(os.homedir(), `${branchName}.crt`);
  await fs.copy(path.join(tmpDir, 'server.crt'), crtFile);
  // delete temporary cert folder
  await fs.remove(tmpDir);
  // Generate random consumer key for the External Client App
  const consumerKey = crypto.randomBytes(256).toString('base64').substr(0, 119);

  // Ask user if he/she wants to create the External Client App
  const confirmResponse = await prompts({
    type: 'confirm',
    name: 'value',
    initial: true,
    message: c.cyanBright(t('doYouWantSfdxHardisToConfigureApp')),
    description: t('descCreateConnectedApp'),
  });
  if (confirmResponse.value === true) {
    const clientIdStringRaw = `SFDX_CLIENT_ID_${branchName.toUpperCase()}`;
    const clientKeyStringRaw = `SFDX_CLIENT_KEY_${branchName.toUpperCase()}`;
    const clientCertStringRaw = `SFDX_CLIENT_CERT_${branchName.toUpperCase()}`;

    // With external storage, only the encrypted certificate goes to a password manager;
    // the other secrets (client id, decryption key) still go to CI/CD variables.
    const externalStorage = options.externalStorage === true;
    const certStorageResponse = externalStorage
      ? { value: 'file' }
      : await prompts({
        type: 'select',
        name: 'value',
        message: c.cyanBright(t('whichJwtCertificateStorageModeDoYouWant')),
        description: t('descSelectJwtCertificateStorageMode'),
        choices: [
          {
            title: t('titleJwtCertificateAsEncryptedFile'),
            value: 'file',
            description: t('descJwtCertificateAsEncryptedFile')
          },
          {
            title: t('titleJwtCertificateAsCiVariable'),
            value: 'variable',
            description: t('descJwtCertificateAsCiVariable')
          },
        ],
        initial: 0,
      });
    // True when the encrypted certificate is stored as a CI/CD variable (SFDX_CLIENT_CERT)
    const storeCertificateInVariable = !externalStorage && certStorageResponse.value === 'variable';
    // True when the committed encrypted certificate file must be removed from the repo
    const removeCertFileFromRepo = externalStorage || storeCertificateInVariable;

    const idKeyValues = {
      clientIdString: clientIdStringRaw,
      clientIdValueString: consumerKey,
      clientKeyString: clientKeyStringRaw,
      clientKeyValueString: encryptionKey,
      clientCertString: clientCertStringRaw,
      clientCertValueString: encryptedCertificateValue,
    };
    // Add <copy></copy> around values if we have VsCode UI to allow to display copy icon
    if (WebSocketClient.isAliveWithLwcUI()) {
      for (const key of Object.keys(idKeyValues)) {
        idKeyValues[key] = `<copy>${idKeyValues[key]}</copy>`;
      }
    }

    uxLog(
      "action",
      commandThis,
      c.cyan(
        t(storeCertificateInVariable ? 'pleaseConfigureThreeBelowVariablesInYour' : 'pleaseConfigureBothBelowVariablesInYour') +
        (options.usageType === 'monitoring' ? ' ' + t('monitoringVariablesBelongToThisRepository') : '')
      )
    );
    uxLog(
      "log",
      commandThis,
      c.grey(
        c.cyanBright(
          `- Variable: ${c.green(
            c.bold(idKeyValues.clientIdString)
          )}
          - Value: ${c.bold(c.green(idKeyValues.clientIdValueString))}`
        )),
      { sensitive: true }
    );
    uxLog(
      "log",
      commandThis,
      c.grey(c.cyanBright(
        `- Variable: ${c.green(
          c.bold(idKeyValues.clientKeyString)
        )}
        - Value: ${c.bold(c.green(idKeyValues.clientKeyValueString))}`
      )),
      { sensitive: true }
    );
    if (storeCertificateInVariable) {
      uxLog(
        "log",
        commandThis,
        c.grey(c.cyanBright(
          `- Variable: ${c.green(
            c.bold(idKeyValues.clientCertString)
          )}
          - Value: ${c.bold(c.green(idKeyValues.clientCertValueString))}`
        )),
        { sensitive: true }
      );
    }
    uxLog(
      "log",
      commandThis,
      c.grey(c.yellow(t('helpToConfigureCiCdVariablesUrl', { url: `${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-auth/` })))
    );
    uxLog(
      "warning",
      commandThis,
      c.yellow(
        t(
          // hardis:org:configure:monitoring writes the two references in the GitHub workflow itself.
          // hardis:project:configure:auth --usage monitoring does not: it keeps the manual instruction.
          storeCertificateInVariable
            ? 'ifYouAreUsingGithubOrAzureWithClientCert'
            : options.workflowReferencesWrittenByCommand === true
              ? 'monitoringGithubReferencesAddedByCommand'
              : 'ifYouAreUsingGithubOrAzure',
          { clientIdStringRaw, clientKeyStringRaw, clientCertStringRaw }
        )
      )
    );
    // External storage: the encrypted certificate must be kept in a password manager, not in the repo nor a CI/CD variable
    if (externalStorage) {
      uxLog("action", commandThis, c.cyan(t('pleaseStoreEncryptedCertInPasswordManager')));
      uxLog(
        "log",
        commandThis,
        c.grey(c.cyanBright(`- ${c.bold(c.green(idKeyValues.clientCertString))}\n- Value: ${c.bold(c.green(idKeyValues.clientCertValueString))}`)),
        { sensitive: true }
      );
      uxLog("warning", commandThis, c.yellow(t('externalStorageCertNotCommitted')));
    }

    if (removeCertFileFromRepo) {
      await fs.remove(targetKeyFile);
      uxLog("log", commandThis, c.cyan(t('encryptedCertificateKeyFileDeletedLocally', { targetKeyFile })));
    }

    WebSocketClient.sendReportFileMessage(`${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-auth/`, t('helpToConfigureCiVariables'), "docUrl");
    await prompts({
      type: 'confirm',
      message: c.cyanBright(externalStorage ? t('pleaseConfirmWhenSecretsStoredInPasswordManager') : t('pleaseConfirmWhenVariablesHaveBeenSet')),
      description: t('descConfirmCiCdVariables'),
    });

    // Build default app name from branch name by replacing all non-alphanumeric characters with empty string
    let appNameDflt = branchName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
    // Replace "monitoring" by "mon"
    appNameDflt = appNameDflt.replace(/monitoring/g, 'mon');
    // Remove multiple "_" in the name
    appNameDflt = appNameDflt.replace(/_+/g, '_');
    // Truncate to 20 characters max
    if (appNameDflt.length > 20) {
      appNameDflt = appNameDflt.substring(0, 20);
    }
    // Use the app name provided by the caller (CLI flag) if available, else the computed default
    const appNameInitial = options.appName ? options.appName : 'sfdxhardis' + appNameDflt;

    // Read certificate content (shared by both flows)
    const crtContent = await fs.readFile(crtFile, 'utf8');

    const buildDeployParamsForAuthMetadata = async (deployDir: string): Promise<any> => {
      const isProduction = await isProductionOrg(options.targetUsername || null, { conn: conn });
      const deployParams: any = {
        deployDir,
        testlevel: isProduction ? 'RunLocalTests' : 'NoTestRun',
        targetUsername: options.targetUsername ? options.targetUsername : null,
      };

      if (!isProduction) {
        return deployParams;
      }

      let uniqueTestClass = process.env.SFDX_HARDIS_TECH_DEPLOY_TEST_CLASS || null;
      if (!uniqueTestClass) {
        const testClasses = await conn.tooling.query(
          "SELECT Id, Name FROM ApexClass WHERE Name LIKE '%Test%' OR Name LIKE '%test%' OR Name LIKE '%TEST%' ORDER BY Name LIMIT 1"
        );
        if (testClasses.totalSize > 0) {
          uniqueTestClass = testClasses.records[0].Name;
        }
      }
      if (uniqueTestClass) {
        deployParams.testlevel = 'RunSpecifiedTests';
        deployParams.runTests = [uniqueTestClass];
        uxLog(
          "log",
          commandThis,
          c.grey(t('productionOrgDetectedWillRunTestClass', { testClass: uniqueTestClass }))
        );
      }

      return deployParams;
    };

    type AuthMetadataType = 'ExternalClientApplication' | 'ConnectedApp';

    const metadataTypeLabels: Record<AuthMetadataType, string> = {
      ExternalClientApplication: 'External Client App',
      ConnectedApp: 'Connected App',
    };

    const metadataItemExists = async (metadataType: AuthMetadataType, fullName: string): Promise<boolean> => {
      try {
        const readResult = await conn.metadata.read(metadataType, fullName);
        const candidates = Array.isArray(readResult) ? readResult : [readResult];
        return candidates.some((item: any) => {
          if (!item || item.statusCode) {
            return false;
          }
          const candidateName = (item.fullName || item.fullname || '').toString().toLowerCase();
          return candidateName === fullName.toLowerCase();
        });
      } catch (error: any) {
        const statusCode = error?.result?.statusCode || error?.statusCode;
        if (statusCode === 'INVALID_CROSS_REFERENCE_KEY' || statusCode === 'INVALID_TYPE') {
          return false;
        }
        uxLog(
          "warning",
          commandThis,
          c.yellow(t('unableToVerifyExistingMetadata', { metadataType: metadataTypeLabels[metadataType] || metadataType, message: error.message }))
        );
        return false;
      }
    };

    const ensureAuthMetadataSlotIsFree = async (metadataInfo: {
      type: AuthMetadataType;
      fullName: string;
      friendlyLabel?: string;
    }): Promise<void> => {
      const label = metadataInfo.friendlyLabel || metadataTypeLabels[metadataInfo.type] || metadataInfo.type;
      let alreadyExists = await metadataItemExists(metadataInfo.type, metadataInfo.fullName);
      if (!alreadyExists) {
        return;
      }
      const orgLabel = options.targetUsername || 'target org';
      const setupLocation = metadataInfo.type === "ExternalClientApplication" ? "External Client App Manager" : "App Manager";
      let promptMessage = t('metadataAlreadyExistsHaveYouDeleted', { label, fullName: metadataInfo.fullName, orgLabel, setupLocation });
      while (alreadyExists) {
        const confirmation = await prompts({
          type: 'confirm',
          name: 'value',
          initial: true,
          message: c.cyanBright(promptMessage),
          description: t('descSelectAfterDeletion'),
        });
        if (!confirmation.value) {
          throw new SfError(`[sfdx-hardis] Deployment canceled: ${label} ${metadataInfo.fullName} still exists.`);
        }
        alreadyExists = await metadataItemExists(metadataInfo.type, metadataInfo.fullName);
        if (alreadyExists) {
          promptMessage = t('metadataStillDetectedInOrg', { label, fullName: metadataInfo.fullName, orgLabel });
        }
      }
    };

    const deployAuthMetadataAndCleanup = async (
      deployDir: string,
      successLabel: string,
      metadataInfo?: { type: AuthMetadataType; fullName: string; friendlyLabel?: string }
    ): Promise<void> => {
      if (metadataInfo) {
        await ensureAuthMetadataSlotIsFree(metadataInfo);
      }
      const deployParams = await buildDeployParamsForAuthMetadata(deployDir);
      const deployRes = await deployMetadatas(deployParams);
      if (deployRes?.status !== 0) {
        throw new Error('[sfdx-hardis] Failed to deploy metadatas');
      }
      uxLog("action", commandThis, c.cyan(t('successfullyDeployed', { successLabel: c.green(successLabel) })));
      // Cleanup temporary metadata directory and local certificate after successful deployment
      await fs.remove(deployDir);
      await fs.remove(crtFile);
    };

    // ========== EXTERNAL CLIENT APP FLOW ==========
    // Connected Apps can no longer be created in Salesforce orgs, so always create an External Client App
    const promptResponses = await prompts([
      {
        type: 'text',
        name: 'appName',
        initial: appNameInitial,
        message: c.cyanBright(t('howWouldYouLikeToNameThe2')),
        description: t('descExternalClientAppName'),
        placeholder: t('exSfdxHardis'),
      },
    ]);
    const contactEmail = await promptUserEmail(
      t('enterContactEmailExternalClientApp')
    );

    const profileSelection = await promptProfiles(conn, {
      multiselect: false,
      message: t('whatProfileWillBePreAuthorizedFor'),
      initialSelection: ['System Administrator', 'Administrateur Système'],
    });

    const selectedProfile = Array.isArray(profileSelection)
      ? (profileSelection[0] as string)
      : (profileSelection as string);

    // Resolve the External Client App description according to its usage.
    // CI/CD and monitoring descriptions are stored in the org metadata, so they are always in English (not localized).
    const usageType = options.usageType === 'monitoring' || options.usageType === 'other' ? options.usageType : 'cicd';
    let appDescription: string;
    if (usageType === 'monitoring') {
      appDescription = `External Client App used by sfdx-hardis for org monitoring authentication. Documentation: ${CONSTANTS.DOC_URL_ROOT}/salesforce-monitoring-config-home/`;
    } else if (usageType === 'other') {
      appDescription = options.appDescription
        ? options.appDescription
        : (await prompts({
          type: 'text',
          name: 'value',
          message: c.cyanBright(t('whatIsExternalClientAppDescription')),
          description: t('descExternalClientAppDescription'),
          placeholder: t('placeholderExternalClientAppDescription'),
        })).value;
    } else {
      appDescription = `External Client App used by sfdx-hardis for CI/CD authentication. Documentation: ${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-auth/`;
    }

    // Sanitize app name for metadata
    const sanitizedAppName = promptResponses.appName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase() || 'sfdxhardis';

    // Create metadata folder and generate ECA metadata files
    const tmpDirMd = await createTempDir();
    await generateExternalClientAppMetadata(
      sanitizedAppName,
      selectedProfile || 'System Administrator',
      contactEmail,
      crtContent,
      consumerKey,
      tmpDirMd,
      conn,
      appDescription
    );

    // Deploy metadatas (retry loop to handle the "External Client App already exists" case)
    let deployed = false;
    while (!deployed) {
      try {
        uxLog(
          "action",
          commandThis,
          c.cyan(t('deployingExternalClientApp', { appName: c.bold(sanitizedAppName), targetUsername: options.targetUsername || '' }))
        );

        // Log metadata info (hide sensitive data)
        uxLog("log", commandThis, c.grey(t('externalClientAppMetadataFiles', { appName: sanitizedAppName })));

        uxLog(
          "log",
          commandThis,
          c.grey(c.yellow(t('ifUploadErrorReadMessageAfterExternal')))
        );

        await deployAuthMetadataAndCleanup(tmpDirMd, `${sanitizedAppName} External Client App`, {
          type: 'ExternalClientApplication',
          fullName: sanitizedAppName,
          friendlyLabel: 'External Client App',
        });
        deployed = true;
      } catch (e) {
        if (isAuthAppAlreadyExistsError(e)) {
          // The app (or its consumer key) already exists: ask the user to delete it in Setup, then retry or give up
          const setupUrl = `${conn.instanceUrl}/lightning/setup/ExternalClientAppsManager/home`;
          uxLog("error", commandThis, c.red(t('externalClientAppAlreadyExists', { appName: sanitizedAppName })));
          uxLog("warning", commandThis, c.yellow(t('deleteExternalClientAppInSetup', { setupUrl })));
          WebSocketClient.sendReportFileMessage(setupUrl, t('openExternalClientAppManager'), "actionUrl");
          const existsResponse = await prompts({
            type: 'select',
            name: 'value',
            message: c.cyanBright(t('externalClientAppExistsWhatToDo')),
            description: t('descExternalClientAppExistsWhatToDo'),
            choices: [
              { title: t('retryDeployExternalClientApp'), value: 'retry' },
              { title: t('giveUpExternalClientApp'), value: 'giveUp' },
            ],
            initial: 0,
          });
          if (existsResponse.value === 'giveUp') {
            throw new SfError(t('externalClientAppDeploymentCancelled', { appName: sanitizedAppName }));
          }
          // else: loop again and retry the deployment
        } else {
          // Any other error: fall back to manual instructions and stop retrying
          uxLog(
            "error",
            commandThis,
            c.red(t('errorPushingExternalClientAppMetadata'))
          );
          uxLog(
            "warning",
            commandThis,
            c.yellow(t('manualInstructionsExternalClientApp', { appName: sanitizedAppName, contactEmail, crtFile: c.bold(crtFile), branchNameUpper: branchName.toUpperCase() })));
          await prompts({
            type: 'confirm',
            message: c.cyanBright(
              t('youNeedToManuallyConfigureTheExternalClientApp')
            ),
            description: t('descConfirmExternalClientApp'),
          });
          break;
        }
      }
    }
  } else {
    // Tell infos to install manually
    uxLog("action", commandThis, c.cyan(t('nowYouCanConfigureTheSfCli')));
    uxLog(
      "log",
      commandThis,
      c.grey(t('followInstructionsConnectedApp'))
    );
    uxLog(
      "log",
      commandThis,
      c.grey(t('useCertificateOnConnectedApp', { crtFile: c.green(crtFile) }))
    );
    uxLog(
      "log",
      commandThis,
      c.grey(t('configureCiVariableClientId', { branchNameUpper: branchName.toUpperCase() }))
    );
    uxLog(
      "log",
      commandThis,
      c.grey(t('configureCiVariableClientKey', { branchNameUpper: branchName.toUpperCase(), encryptionKey: c.green(encryptionKey) }))
    );
  }
  return { mode: 'selfSigned' as const };
}

// Bring-your-own CA-signed certificate flow.
// sfdx-hardis does NOT generate the cert, does NOT create the External Client App, and does NOT
// touch the repo or CI variables. The user is fully in charge of:
//   1) creating the External Client App manually in Setup (with their CA-signed certificate
//      uploaded as Digital Signature, and the CI user's profile pre-authorized),
//   2) setting SFDX_CLIENT_ID_<ALIAS> and SFDX_CLIENT_CERT_<ALIAS> CI/CD variables
//      (raw PEM key, no encryption, no SFDX_CLIENT_KEY_<ALIAS> needed).
// We just show the instructions and point at the documentation.
async function configureCaSignedCertificate(branchName: string, commandThis: any) {
  const aliasUpper = branchName.toUpperCase();
  const clientIdVar = `SFDX_CLIENT_ID_${aliasUpper}`;
  const clientCertVar = `SFDX_CLIENT_CERT_${aliasUpper}`;
  const docUrl = `${CONSTANTS.DOC_URL_ROOT}/salesforce-devops-setup-auth/#use-a-ca-signed-certificate`;

  uxLog("action", commandThis, c.cyan(t('caSignedConfigureForBranch', { branchName: c.bold(branchName) })));
  uxLog("log", commandThis, c.grey(t('caSignedManualEcaInstructions')));
  uxLog("action", commandThis, c.cyan(t('caSignedSetCiVariables')));
  uxLog(
    "log",
    commandThis,
    c.grey(
      `- ${c.green(c.bold(clientIdVar))}: Consumer Key of the External Client App\n- ${c.green(c.bold(clientCertVar))}: full PEM content of your private key (including BEGIN/END lines)`
    )
  );
  uxLog("log", commandThis, c.grey(c.yellow(t('helpToConfigureCiCdVariablesUrl', { url: docUrl }))));

  WebSocketClient.sendReportFileMessage(docUrl, t('helpToConfigureCiVariables'), 'docUrl');

  uxLog("action", commandThis, c.green(t('caSignedConfigurationComplete', { branchName })));
}
