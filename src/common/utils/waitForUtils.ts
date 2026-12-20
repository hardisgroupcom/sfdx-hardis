import { Connection, SfError } from '@salesforce/core';
import c from 'chalk';
import { ActionResult, PrePostCommand, isMissing } from '../actionsProvider/actionsProvider.js';
import { uxLog } from './index.js';
import { soqlQuery, soqlQueryTooling } from './apiUtils.js';
import { definitiveCompletionFailure } from './asyncJob.js';
import { t } from './i18n.js';

export type WaitForUntil = 'no-rows' | 'has-rows';
export const WAIT_FOR_UNTIL_VALUES: WaitForUntil[] = ['no-rows', 'has-rows'];
export const WAIT_FOR_DEFAULT_POLL_INTERVAL_SECONDS = 15;
export const WAIT_FOR_MIN_POLL_INTERVAL_SECONDS = 5;
export const WAIT_FOR_DEFAULT_WAIT_TIMEOUT_MINUTES = 30;
// Replaced by the username of the org being initialized, as a SOQL string literal
export const WAIT_FOR_ORG_USERNAME_PLACEHOLDER = '{{orgUsername}}';
// A wait can last long: one query that fails for a network reason must not fail the action
export const WAIT_FOR_MAX_POLL_FAILURES = 3;
// A count that does not move prints nothing: a CI runner without output is killed
const WAIT_FOR_HEARTBEAT_MS = 5 * 60 * 1000;
// Errors that waiting cannot fix: the query or the access to the object is wrong
const WAIT_FOR_PERMANENT_ERROR_CODES = [
  'INVALID_TYPE',
  'INVALID_FIELD',
  'MALFORMED_QUERY',
  'INVALID_QUERY_FILTER_OPERATOR',
  'INSUFFICIENT_ACCESS',
  'INSUFFICIENT_ACCESS_OR_READONLY',
  'API_DISABLED_FOR_ORG',
];

/** One condition of the waitFor property of an action, as written in the config. */
export interface WaitForCondition {
  soql: string;
  until: WaitForUntil;
  useToolingApi?: boolean;
  pollIntervalSeconds?: number;
  waitTimeoutMinutes?: number;
}

export interface WaitForOptions {
  soql: string;
  until: WaitForUntil;
  useToolingApi: boolean;
  pollIntervalSeconds: number;
  waitTimeoutMinutes: number;
}

/** Errors of the waitFor property of an action, as translated messages (empty when valid or absent). */
export function listWaitForDefinitionErrors(action: Partial<PrePostCommand>): string[] {
  const waitFor = (action as any)?.waitFor;
  if (isMissing(waitFor)) {
    return [];
  }
  if (!Array.isArray(waitFor)) {
    return [t('actionValidationWaitForNotList')];
  }
  const errors: string[] = [];
  waitFor.forEach((condition: any, index: number) => {
    for (const message of listConditionErrors(condition || {})) {
      errors.push(t('actionValidationWaitForCondition', { index: index + 1, message }));
    }
  });
  return errors;
}

type Pause = (ms: number) => Promise<void>;

/**
 * Runs an action, then waits for the conditions of its waitFor property when it succeeded.
 * A failed, skipped or manual action, or a dry run, never waits: nothing was started in the org, or
 * the failure must be reported as is instead of after a timeout. A condition not met makes the
 * action fail, so allowFailure applies as to any failure.
 */
export async function waitForActionConditions(cmd: PrePostCommand, result: ActionResult, conn: Connection, pause?: Pause): Promise<ActionResult> {
  const conditions: WaitForCondition[] = Array.isArray((cmd as any).waitFor) ? (cmd as any).waitFor : [];
  if (conditions.length === 0 || result?.statusCode !== 'success' || result.dryRun === true) {
    return result;
  }
  const logPrefix = cmd.orgInitContext ? '[OrgInit]' : '[DeploymentActions]';
  const { met, messages } = await waitForConditions(conditions, conn, logPrefix, pause, cmd.orgInitContext?.orgUsername);
  if (!met) {
    // The reason first: results tables show the first line of the output
    return { ...result, statusCode: 'failed', output: joinOutput([messages.at(-1), result.output, ...messages.slice(0, -1)]) };
  }
  return { ...result, output: joinOutput([result.output, ...messages]) };
}

/**
 * Fails when the deploymentWaitFor property of the config is not valid. Checked before anything is
 * deployed, in a deployment check too, so a wrong condition is found before the merge.
 */
export function assertDeploymentWaitForValid(conditions: unknown): void {
  const errors = listWaitForDefinitionErrors({ waitFor: conditions } as any);
  if (errors.length > 0) {
    throw new SfError(t('deploymentWaitForInvalid', { errors: errors.join('; ') }));
  }
}

/**
 * Waits for the deploymentWaitFor conditions of the config, after the metadata deployment and before
 * the post-deployment actions. Work that the deployment itself starts in the org (decision table
 * activation, permission set group recalculation) belongs to no action, so no action can wait for it.
 * Throws when a condition is not met: no post-deployment action runs on an org that is not ready.
 */
export async function waitForDeploymentConditions(conditions: WaitForCondition[] | undefined, conn: Connection): Promise<void> {
  if (!Array.isArray(conditions) || conditions.length === 0) {
    return;
  }
  const logPrefix = '[DeploymentWaitFor]';
  uxLog('action', this, c.cyan(`${logPrefix} ${t('deploymentWaitForStart', { count: conditions.length })}`));
  const { met, messages } = await waitForConditions(conditions, conn, logPrefix);
  if (!met) {
    // Readiness queries are read-only and no post action has started, even when the query failed.
    throw definitiveCompletionFailure(new SfError(t('deploymentWaitForNotMet', { message: messages.at(-1) })));
  }
}

/** A condition with the defaults applied. */
export function resolveWaitForOptions(condition: Partial<WaitForCondition>, orgUsername?: string): WaitForOptions {
  return {
    soql: bindOrgUsername(String(condition?.soql || '').trim(), orgUsername),
    until: condition?.until as WaitForUntil,
    useToolingApi: condition?.useToolingApi === true,
    pollIntervalSeconds: isMissing(condition?.pollIntervalSeconds)
      ? WAIT_FOR_DEFAULT_POLL_INTERVAL_SECONDS
      : Number(condition?.pollIntervalSeconds),
    waitTimeoutMinutes: isMissing(condition?.waitTimeoutMinutes)
      ? WAIT_FOR_DEFAULT_WAIT_TIMEOUT_MINUTES
      : Number(condition?.waitTimeoutMinutes),
  };
}

/**
 * Replaces {{orgUsername}} with the username of the org being initialized, escaped for a SOQL string
 * literal, so a condition can check the rows of that user only. Without a username (deployment
 * actions, deploymentWaitFor) the placeholder stays, and the condition fails before any query:
 * rows of another user never meet it.
 */
export function bindOrgUsername(soql: string, orgUsername?: string): string {
  if (!orgUsername?.trim()) {
    return soql;
  }
  const literal = orgUsername.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return soql.split(WAIT_FOR_ORG_USERNAME_PLACEHOLDER).join(literal);
}

/** Number of rows a query result stands for: totalSize also covers SELECT COUNT() queries. */
export function countQueryRows(result: { totalSize?: number; records?: any[] } | null | undefined): number {
  if (typeof result?.totalSize === 'number') {
    return result.totalSize;
  }
  return result?.records?.length || 0;
}

export function isWaitForConditionMet(until: WaitForUntil, rowCount: number): boolean {
  return until === 'no-rows' ? rowCount === 0 : rowCount > 0;
}

/** True when the query error cannot go away by waiting (wrong query, object or access). */
export function isPermanentQueryError(error: any): boolean {
  const code = String(error?.errorCode || error?.name || '');
  return WAIT_FOR_PERMANENT_ERROR_CODES.includes(code);
}

function listConditionErrors(condition: any): string[] {
  const errors: string[] = [];
  if (isMissing(condition.soql) || String(condition.soql).trim() === '') {
    errors.push(t('actionValidationWaitForNoSoql'));
  }
  if (!WAIT_FOR_UNTIL_VALUES.includes(condition.until as WaitForUntil)) {
    errors.push(t('actionValidationWaitForInvalidUntil', { until: condition.until ?? '' }));
  }
  if (!isMissing(condition.pollIntervalSeconds)) {
    const pollIntervalSeconds = Number(condition.pollIntervalSeconds);
    if (!Number.isInteger(pollIntervalSeconds) || pollIntervalSeconds < WAIT_FOR_MIN_POLL_INTERVAL_SECONDS) {
      errors.push(
        t('actionValidationWaitForInvalidPollInterval', { value: condition.pollIntervalSeconds, min: WAIT_FOR_MIN_POLL_INTERVAL_SECONDS })
      );
    }
  }
  if (!isMissing(condition.waitTimeoutMinutes)) {
    const waitTimeoutMinutes = Number(condition.waitTimeoutMinutes);
    if (!Number.isInteger(waitTimeoutMinutes) || waitTimeoutMinutes < 1) {
      errors.push(t('actionValidationWaitForInvalidWaitTimeout', { value: condition.waitTimeoutMinutes }));
    }
  }
  if (!isMissing(condition.useToolingApi) && typeof condition.useToolingApi !== 'boolean') {
    errors.push(t('actionValidationWaitForInvalidUseToolingApi', { value: condition.useToolingApi }));
  }
  return errors;
}

/** Checks the conditions in order, and stops at the first one not met (its message is the last). */
async function waitForConditions(
  conditions: WaitForCondition[],
  conn: Connection,
  logPrefix: string,
  pause: Pause = ms => new Promise(resolve => setTimeout(resolve, ms)),
  orgUsername?: string
): Promise<{ met: boolean; messages: string[] }> {
  const messages: string[] = [];
  for (const condition of conditions) {
    const options = resolveWaitForOptions(condition, orgUsername);
    const progress: WaitForProgress = { startedAt: Date.now() };
    let outcome = await waitForCondition(options, conn, logPrefix, progress);
    while (!outcome) {
      const remaining = progress.nextPollAt! - Date.now();
      if (remaining > 0) await pause(remaining);
      outcome = await waitForCondition(options, conn, logPrefix, progress);
    }
    messages.push(outcome.message);
    if (!outcome.met) {
      return { met: false, messages };
    }
  }
  return { met: true, messages };
}

export interface WaitForProgress {
  startedAt: number;
  nextPollAt?: number;
  lastCount?: number | null;
  pollFailures?: number;
  lastLogAt?: number;
}

/** A null result means that the caller must save progress and check again later. */
export function checkWaitForOnce(condition: WaitForCondition, conn: Connection, progress: WaitForProgress, orgUsername?: string) {
  return waitForCondition(resolveWaitForOptions(condition, orgUsername), conn, '[OrgInit]', progress, true);
}

/**
 * Runs the query until the condition is met or the timeout is reached. The first check is immediate.
 * A permanent query error stops at once; other errors are tolerated up to WAIT_FOR_MAX_POLL_FAILURES
 * in a row. Built like the wait of run-batch.
 */
type WaitOutcome = { met: boolean; message: string };
async function waitForCondition(options: WaitForOptions, conn: Connection, logPrefix: string, progress: WaitForProgress,
  resuming = false): Promise<WaitOutcome | null> {
  const startedAt = progress.startedAt;
  const deadline = startedAt + options.waitTimeoutMinutes * 60 * 1000;
  const intervalMs = options.pollIntervalSeconds * 1000;
  const elapsedSeconds = () => Math.round((Date.now() - startedAt) / 1000);
  const fail = (message: string) => {
    uxLog('error', this, c.red(`${logPrefix} ${message}`));
    return { met: false, message };
  };
  let lastCount = progress.lastCount ?? null;
  if (options.soql.includes(WAIT_FOR_ORG_USERNAME_PLACEHOLDER)) {
    return fail(t('waitForOrgUsernameUnbound', { placeholder: WAIT_FOR_ORG_USERNAME_PLACEHOLDER, soql: options.soql }));
  }
  const timeout = () => fail(t('waitForTimeout', { until: options.until, minutes: options.waitTimeoutMinutes, count: lastCount ?? '?', soql: options.soql }));
  // A scheduled final observation may wake a few milliseconds late. A separate resume
  // invocation, however, must never start another query after the deadline.
  if (resuming && Date.now() > deadline) return timeout();
  if (progress.nextPollAt && Date.now() < progress.nextPollAt) return null;
  if (!progress.nextPollAt) {
    uxLog('log', this, c.grey(
      `${logPrefix} ${t('waitForStart', { until: options.until, interval: options.pollIntervalSeconds, minutes: options.waitTimeoutMinutes, soql: options.soql })}`
    ));
  }
  let lastLogAt = progress.lastLogAt ?? 0;
  let pollFailures = progress.pollFailures ?? 0;
  try {
    const result = options.useToolingApi ? await soqlQueryTooling(options.soql, conn) : await soqlQuery(options.soql, conn);
    const rowCount = countQueryRows(result);
    pollFailures = 0;
    if (isWaitForConditionMet(options.until, rowCount)) {
      const message = t('waitForSuccess', { until: options.until, count: rowCount, elapsed: elapsedSeconds() });
      uxLog('success', this, c.green(`${logPrefix} ${message}`));
      return { met: true, message };
    }
    // One line each time the count moves, and at least one every few minutes
    if (rowCount !== lastCount || Date.now() - lastLogAt >= WAIT_FOR_HEARTBEAT_MS) {
      lastLogAt = Date.now();
      uxLog('log', this, c.grey(`${logPrefix} ${t('waitForProgress', { until: options.until, count: rowCount, elapsed: elapsedSeconds() })}`));
    }
    lastCount = rowCount;
  } catch (e: any) {
    // A SOQL error starts with the query on several lines: one line reads better in a results table
    const errorMessage = String(e?.message || e).replace(/\s+/g, ' ').trim();
    if (isPermanentQueryError(e)) {
      return fail(t('waitForQueryFailed', { message: errorMessage }));
    }
    pollFailures++;
    if (pollFailures >= WAIT_FOR_MAX_POLL_FAILURES) {
      return fail(t('waitForQueryFailedTooOften', { count: pollFailures, message: errorMessage }));
    }
    uxLog(
      'warning',
      this,
      c.yellow(`${logPrefix} ${t('waitForQueryRetry', { failures: pollFailures, max: WAIT_FOR_MAX_POLL_FAILURES, message: errorMessage })}`)
    );
  }
  // Never sleep past the deadline: the next check would come after the timeout
  const nextPollAt = Date.now() + intervalMs;
  if (nextPollAt > deadline) {
    return timeout();
  }
  Object.assign(progress, { nextPollAt, lastCount, pollFailures, lastLogAt });
  return null;
}

function joinOutput(parts: Array<string | undefined>): string {
  return parts.filter((part) => typeof part === 'string' && part.trim() !== '').join('\n');
}
