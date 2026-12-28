// Matching of a deployment error message with the tips of deployTipsList.ts: one place for the JSON
// results, the text logs, the deployment level errors and the failed Apex tests.
import c from "chalk";
import { formatTemplate as format } from "./stringUtils.js";
import { stripAnsi } from "./index.js";
import { DeployTipDefinition, DeployTipScope, getAllTips } from "./deployTipsList.js";
import { buildTipDeploymentAction, DeployTipActionHint } from "./deployTipActions.js";

/**
 * A tip whose expression matched a message: groups holds the regex match, empty for a string tip.
 * A group that took no part in the match stays undefined, so its placeholder is left as it is.
 */
export interface MatchedTip {
  definition: DeployTipDefinition;
  groups: string[];
}

/** The tip attached to an error or a failed test */
export interface DeployTipFound {
  label: string;
  docUrl?: string;
  message: string;
  messageConsole: string;
  deploymentAction?: DeployTipActionHint;
}

/** Adds to each failed Apex test the first tip its message matches */
export async function addTipsToFailedTests(failedTests: any[]): Promise<any[]> {
  const tips = getAllTips();
  for (const failedTest of failedTests) {
    const [match] = findTipsForMessage(String(failedTest?.error || ""), "test", tips);
    if (match) {
      failedTest.tip = await buildTipFromMatch(match);
    }
  }
  return failedTests;
}

/**
 * The tips of a scope that match a message, once the generic tips replaced by a more specific one
 * are dropped. A regex tip gives one entry per match of its first matching expression.
 */
export function findTipsForMessage(message: string, scope: DeployTipScope = "component", tips: DeployTipDefinition[] = getAllTips()): MatchedTip[] {
  const matched: MatchedTip[] = [];
  for (const definition of tips) {
    if (getTipScopes(definition).includes(scope)) {
      matched.push(...matchTip(definition, message || ""));
    }
  }
  return applyReplacements(matched);
}

/** Where a tip is matched: component errors unless it says otherwise */
export function getTipScopes(definition: DeployTipDefinition): DeployTipScope[] {
  return definition.appliesTo && definition.appliesTo.length > 0 ? definition.appliesTo : ["component"];
}

/** The tip of a match, with its placeholders filled in bold for markdown and for the console */
export async function buildTipFromMatch(match: MatchedTip): Promise<DeployTipFound> {
  const { definition, groups } = match;
  const deploymentAction = await buildTipDeploymentAction(definition, groups);
  const actionPart = deploymentAction ? { deploymentAction } : {};
  if (groups.length === 0) {
    return { label: definition.label, docUrl: definition.docUrl, message: definition.tip, messageConsole: definition.tip, ...actionPart };
  }
  const replacements = groups.map((str) => (str == null ? str : c.bold(cleanGroup(str))));
  return {
    label: definition.label,
    docUrl: definition.docUrl,
    message: stripAnsi(format(definition.tip, markdownReplacements(groups)).replace(/\*\*\.\*\*/gm, ".")),
    messageConsole: definition.tip.split(/\r?\n/).map((str) => format(str, replacements)).join("\n"),
    ...actionPart,
  };
}

/** The error message with the groups of its match in bold, as the Pull Request comments show it */
export function formatMatchedMessage(message: string, groups: string[]): string {
  if (groups.length === 0) {
    return stripAnsi(message);
  }
  return stripAnsi(format(message, markdownReplacements(groups))).replace(/\*\*\.\*\*/gm, ".");
}

function matchTip(definition: DeployTipDefinition, message: string): MatchedTip[] {
  if ((definition.expressionString || []).some((expressionString) => message.includes(expressionString))) {
    return [{ definition, groups: [] }];
  }
  const regex = (definition.expressionRegex || []).find((expressionRegex) => {
    expressionRegex.lastIndex = 0; // the regexes are global: reset them to reuse them
    return expressionRegex.test(message);
  });
  if (!regex) {
    return [];
  }
  regex.lastIndex = 0;
  const flags = regex.flags.includes("g") ? regex.flags : regex.flags + "g";
  return [...message.matchAll(new RegExp(regex.source, flags))].map((m) => ({ definition, groups: [...m] }));
}

// A specific tip hides the generic tips it names, when both match the same message
function applyReplacements(matched: MatchedTip[]): MatchedTip[] {
  const replaced = new Set(matched.flatMap((match) => match.definition.replaces || []));
  return matched.filter((match) => !replaced.has(match.definition.name));
}

function markdownReplacements(groups: string[]): string[] {
  return groups.map((str) => (str == null ? str : `**${cleanGroup(str)}**`));
}

function cleanGroup(str: string): string {
  return (str || "").trim().replace(/'/gm, "");
}
