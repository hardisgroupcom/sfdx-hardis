import { SfError } from '@salesforce/core';
import { httpPost } from '../../utils/httpUtils.js';
import { getEnvVar } from '../../../config/index.js';
import { t } from '../../utils/i18n.js';
import { TestManagementProviderRoot } from '../testManagementProviderRoot.js';

const REGION_BASE: Record<string, string> = {
  us: 'https://us.xray.cloud.getxray.app',
  eu: 'https://eu.xray.cloud.getxray.app',
  au: 'https://au.xray.cloud.getxray.app',
};
const DEFAULT_BASE = 'https://xray.cloud.getxray.app';
/** A host that never answers fails the call instead of hanging it. */
export const XRAY_HTTP_TIMEOUT_MS = 60000;

/** Region to API root. An unknown region falls back to the global endpoint. */
export function xrayBaseUrlFor(region: string | null): string {
  return REGION_BASE[String(region ?? '').toLowerCase()] || DEFAULT_BASE;
}

/**
 * Xray Cloud API access shared by the test case upsert and the test run gates: the settings,
 * the token (requested once per run, valid 24 hours) and the GraphQL endpoint.
 */
export class XrayClient {
  public readonly clientId: string | null;
  public readonly clientSecret: string | null;
  public readonly region: string | null;
  private jwt: string | null = null;

  /** `options.region`: the region written in the project config, used when XRAY_REGION is not set. */
  public constructor(options: { region?: string | null } = {}) {
    this.clientId = getEnvVar('XRAY_CLIENT_ID');
    this.clientSecret = getEnvVar('XRAY_CLIENT_SECRET');
    this.region = getEnvVar('XRAY_REGION') || options.region || null;
  }

  public isConfigured(): boolean {
    return !!this.clientId && !!this.clientSecret;
  }

  public async authenticate(): Promise<string> {
    if (this.jwt) {
      return this.jwt;
    }
    let response;
    try {
      response = await httpPost(
        `${xrayBaseUrlFor(this.region)}/api/v2/authenticate`,
        { client_id: this.clientId, client_secret: this.clientSecret },
        { headers: { 'Content-Type': 'application/json' }, timeout: XRAY_HTTP_TIMEOUT_MS }
      );
    } catch (e) {
      throw new SfError(t('testCasesXrayAuthFailed', { message: TestManagementProviderRoot.describeHttpError(e) }));
    }
    // The raw JWT comes as a quoted JSON string, parsed or not depending on the content type
    const token = typeof response.data === 'string' ? response.data.trim().replace(/^"|"$/g, '') : '';
    if (!token) {
      throw new SfError(t('testCasesXrayAuthFailed', { message: 'empty token' }));
    }
    this.jwt = token;
    return token;
  }

  public async graphql(body: any): Promise<any> {
    const jwt = await this.authenticate();
    let response;
    try {
      response = await httpPost(`${xrayBaseUrlFor(this.region)}/api/v2/graphql`, body, {
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        timeout: XRAY_HTTP_TIMEOUT_MS,
      });
    } catch (e) {
      throw new SfError(t('testCasesXrayGraphqlError', { message: TestManagementProviderRoot.describeHttpError(e) }));
    }
    // GraphQL answers 200 with an errors array
    const errors = response.data?.errors;
    if (errors && errors.length > 0) {
      throw new SfError(t('testCasesXrayGraphqlError', { message: errors.map((error: any) => error.message).join('; ') }));
    }
    return response.data?.data;
  }
}
