// How an external test result reads in the Pull Request comment and in the notification.
// Types only: the comment code imports it without loading any provider.
import type { ExternalTestGateResult, ExternalTestGateStatus } from './externalTestTypes.js';

/** The status does not prove the tests passed: failed, missing, still running, or an error. */
export function isExternalTestFailureStatus(status: ExternalTestGateStatus): boolean {
  return ['failed', 'missing', 'running', 'error'].includes(status);
}

export function externalTestStatusIcon(result: Pick<ExternalTestGateResult, 'status' | 'blocking'>): string {
  switch (result.status) {
    case 'passed':
      return '✅';
    case 'triggered':
      return '🚀';
    case 'skipped':
      return '⚪';
    default:
      // Not blocking: a warning, like the orange badge of a failed action that was allowed to fail
      return result.blocking ? '❌' : '⚠️';
  }
}

/** Short outcome of a gate: "3 passed", "1 failed, 1 never ran", "started", "skipped: ...". English, like the comments. */
export function describeExternalTestOutcome(result: ExternalTestGateResult): string {
  if (result.status === 'skipped') {
    return `skipped${result.skippedReason ? `: ${result.skippedReason}` : ''}`;
  }
  if (result.status === 'error') {
    return `error${result.message ? `: ${result.message}` : ''}`;
  }
  if (result.status === 'triggered') {
    if (result.runs.length === 0) {
      return `nothing started${result.message ? `: ${result.message}` : ''}`;
    }
    return result.runs.length > 1 ? `started (${result.runs.length} runs)` : 'started';
  }
  const counts: string[] = [];
  const count = (status: string) => result.tests.filter((test) => test.status === status).length;
  for (const [status, words] of [
    ['passed', 'passed'],
    ['failed', 'failed'],
    ['missing', 'never ran'],
    ['running', 'still running'],
    ['skipped', 'skipped'],
  ]) {
    if (count(status) > 0) {
      counts.push(`${count(status)} ${words}`);
    }
  }
  if (result.ticketsWithoutTests.length > 0) {
    counts.push(`no test for ${result.ticketsWithoutTests.join(', ')}`);
  }
  if (counts.length === 0) {
    return result.message || 'no test';
  }
  return counts.join(', ');
}

/** One line per gate that ran, for the deployment notification. Null when none did. */
export function buildExternalTestsNotificationText(results: ExternalTestGateResult[] | undefined, title: string): string | null {
  const shown = (results || []).filter((result) => result.status !== 'skipped');
  if (shown.length === 0) {
    return null;
  }
  const lines = shown.map((result) => {
    const link = result.runs.find((run) => run.url)?.url;
    const label = link ? `<${link}|${result.label}>` : result.label;
    return `• ${externalTestStatusIcon(result)} ${label} (${result.environment}): ${describeExternalTestOutcome(result)}`;
  });
  return `*${title}*\n${lines.join('\n')}`;
}
