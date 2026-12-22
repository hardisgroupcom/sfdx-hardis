// The tips analyzeDeployErrorLogs found for a component Salesforce refused, and their plain text.
// This module imports neither deployUtils nor gitProvider, so any deployment module can use it
// without an import cycle.
import { formatDeploymentActionHint } from './deployTipActions.js';
import { stripAnsi } from './index.js';

/** The entries of errorsAndTips about one component failure: an error can match several tips */
export function findTipsOfFailure(failure: { type: string; name: string; problem: string }, errorsAndTips: any[]): any[] {
  if (!failure.problem) {
    return [];
  }
  return (errorsAndTips || []).filter(
    (entry) =>
      String(entry?.error?.fullName || '') === failure.name &&
      String(entry?.error?.componentType || '') === failure.type &&
      String(entry?.error?.problem || '').trim() === failure.problem
  );
}

/** Plain text of an entry of errorsAndTips: the sfdx-hardis tip, then the AI answer. Empty when it has neither */
export function formatTipAsText(entry: any): string {
  const lines: string[] = [];
  if (entry?.tip) {
    // The console message has colors where the other one has markdown: without them it is plain text
    const message = stripAnsi(String(entry.tip.messageConsole || entry.tip.message || '')).trim();
    lines.push(entry.tip.label ? `${entry.tip.label}: ${message}` : message);
    if (entry.tip.docUrl) {
      lines.push(`Documentation: ${entry.tip.docUrl}`);
    }
    if (entry.tip.deploymentAction) {
      lines.push(...formatDeploymentActionHint(entry.tip.deploymentAction, 'text'));
    }
  }
  if (entry?.tipFromAi?.promptResponse) {
    lines.push(`[AI] ${String(entry.tipFromAi.promptResponse).trim()}`);
  }
  return lines.join('\n');
}
