// Analyze deployment errors to provide tips to user 😊
import c from "chalk";
import { getAllTips } from "./deployTipsList.js";
import { addTipsToFailedTests, buildTipFromMatch, findTipsForMessage, formatMatchedMessage } from "./deployTipMatch.js";
import { deployErrorsToMarkdown, testFailuresToMarkdown } from "../gitProvider/utils/utilsMarkdown.js";
import { findJsonInString, stripAnsi, uxLog } from "./index.js";
import { AiProvider, AiResponse } from "../aiProvider/index.js";
import { analyzeDeployErrorLogsJson, buildNetworkErrorAndTip, extractShortNetworkCause, isNetworkFailureText } from "./deployTipJson.js";
import { PullRequestData } from "../gitProvider/index.js";
import { setPullRequestData } from "./gitUtils.js";
import { t } from './i18n.js';
import { formatDeploymentActionHint, getSolveDeploymentErrorPromptVariables } from "./deployTipActions.js";

let logRes: string | null = null;
let errorsAndTips: any[] = [];
let alreadyProcessedErrors: any[] = [];
// Error lines of the text log that got a tip: they need no AI prompt
let linesWithTip = new Set<string>();
const firstYellowChar = c.yellow("*")[0];

// Checks for deploy tips in a log string
// returns formatted and completed error log
export async function analyzeDeployErrorLogs(log: string, includeInLog = true, options: any): Promise<any> {
  // New way using json: should be always be used
  const jsonResult = findJsonInString(log);
  if (jsonResult) {
    const resultsFromJson = await analyzeDeployErrorLogsJson(jsonResult, log, includeInLog, options);
    if (resultsFromJson && (resultsFromJson?.errorsAndTips.length > 0 || resultsFromJson?.failedTests?.length > 0)) {
      return resultsFromJson;
    }
  }
  errorsAndTips = []; // reset
  alreadyProcessedErrors = []; // reset
  linesWithTip = new Set<string>(); // reset
  logRes = returnErrorLines(log).join("\n"); // reset
  const tips = await addTipsUnderErrorLines(includeInLog);
  // Add default error messages for errors without tips
  const logResLines: any[] = [];
  const updatedLogLines = returnErrorLines(logRes);
  let index = 0;
  for (const logLine of updatedLogLines) {
    logResLines.push(logLine.trim());
    if (logLine.includes("Deploy failed.")) {
      index++;
      continue;
    }
    if (isErrorLine(logLine) && !linesWithTip.has(logLine) &&
      (updatedLogLines[index + 1] && isErrorLine(updatedLogLines[index + 1]) || !updatedLogLines[index + 1])
    ) {
      const aiTip = await findAiTip(logLine.trim());
      // Complete with AI if possible
      if (aiTip && aiTip.success) {
        logResLines.push(c.yellow(`[AI] ${aiTip.model} suggested the following tip ${c.bold(c.bgRed("(can be good or stupid, this is AI !)"))}:`));
        logResLines.push(c.magenta(c.italic(aiTip.promptResponse)));
        logResLines.push(c.yellow(""));
        errorsAndTips.push({
          error: { message: stripAnsi(logLine.trim()) },
          tipFromAi: {
            promptResponse: aiTip.promptResponse,
          },
        });
      } else {
        const promptText = await AiProvider.buildPrompt("PROMPT_SOLVE_DEPLOYMENT_ERROR", await getSolveDeploymentErrorPromptVariables(logLine.trim()));
        // No tip found, give the user an AI prompt
        logResLines.push(c.yellow("No sfdx-hardis tip to solve this error. You can try the following prompt:"));
        logResLines.push(c.yellow(promptText));
        logResLines.push(c.yellow(""));
        errorsAndTips.push({
          error: { message: stripAnsi(logLine.trim()) },
          tipFromAi: {
            promptText: promptText,
          },
        });
      }
    }
    index++;
  }

  // Extract failed test classes
  const logRaw = stripAnsi(log);
  const failedTests: any[] = [];
  // sf project deploy output
  extractFailedTestsInfoForSfCommand(logRaw, failedTests);
  if (failedTests.length === 0) {
    // Legacy sfdx force:source:deploy output
    extractFailedTestsInfoForSfdxCommand(logRaw, failedTests);
  }
  await addTipsToFailedTests(failedTests);
  // A command that lost its connection to Salesforce prints no JSON when it was not run with --json:
  // its only error lines ("Error (TypeError): fetch failed") are the network failure, not a metadata error.
  // "read ECONNRESET" also matches the "Network issue" tip: the same failure, reported the same way.
  const onlyNetworkErrors = errorsAndTips.length > 0
    ? errorsAndTips.every((err) => (!err.tip || err.tip.label === "Network issue") && isNetworkFailureText(err.error.message))
    : isNetworkFailureText(logRaw);
  if (failedTests.length === 0 && onlyNetworkErrors) {
    const networkErrorLine = logRaw.split(/\r?\n/).find((line) => isNetworkFailureText(line)) || "";
    const networkError = buildNetworkErrorAndTip(extractShortNetworkCause(networkErrorLine.trim().replace(/^.*?Error(\s*\([^)]*\))?:\s*/, ""), logRaw));
    errorsAndTips = [networkError];
    logResLines.push(c.red(c.bold(networkError.error.message)), c.yellow(networkError.tip.message));
  }
  // Fallback in case we have not been able to identify errors
  if (errorsAndTips.length === 0 && failedTests.length === 0) {
    errorsAndTips.push(({
      error: { message: t('thereHasBeenAnIssueParsingErrors2') },
      tip: {
        label: "SfdxHardisParseError",
        message: t('ifYouAreInCiCdPlease'),
      },
    }))
  }

  await updatePullRequestResult(errorsAndTips, failedTests, options);
  return { tips, errorsAndTips, failedTests, errLog: logResLines.join("\n") };
}

function isErrorLine(str: string) {
  const strTrim = str.trim();
  if (strTrim.startsWith("Error") || strTrim.startsWith("| Error")) {
    return true;
  }
  return false;
}

function extractFailedTestsInfoForSfdxCommand(logRaw: string, failedTests: any[]) {
  const regexFailedTests = /Test Failures([\S\s]*?)Test Success/gm;
  if (logRaw.match(regexFailedTests)) {
    const failedTestsLines = (regexFailedTests
      .exec(logRaw) || [])[1]
      .split("\n")
      .map((s) => s.trim());
    let failedTest: any = null;
    // Parse strings to extract main error line then stack
    for (const line of failedTestsLines) {
      const regex = /^(\w+[\d_]*)\s+(\w+[\d_]*)\s*(.*)$/;
      const match = line.match(regex);
      if (match) {
        if (match[1] === "Name") {
          // header column
          continue;
        }
        const errSplit = match[3].split("Class.");
        failedTest = {
          class: match[1],
          method: match[2],
          error: (errSplit.shift() || "").trim(),
        };
        if (errSplit.length > 0) {
          failedTest.stack = "Class." + errSplit.join("\nClass.");
        }
        failedTests.push(failedTest);
      }
    }
  }
}

function extractFailedTestsInfoForSfCommand(logRaw: string, failedTests: any[]) {
  const regexFailedTests = /Test Failures([\S\s]*?)Test Success/gm;
  if (logRaw.match(regexFailedTests)) {
    const failedTestsString = (regexFailedTests.exec(logRaw) || [])[1].split(/\r?\n/).join("\n") + "\n•";
    // Parse strings to extract main error line then stack
    // eslint-disable-next-line no-regex-spaces, no-useless-escape
    const regex = /^• (.*)\n  message: (.*)\n  stacktrace: ([\s\S]*?)(?=\n•|\z)/gm;
    const matches = [...failedTestsString.matchAll(regex)];
    for (const match of matches || []) {
      const failedTest: any = {
        class: match[1].split(".")[0],
        method: match[1].split(".")[1],
        error: match[2].trim(),
      };
      if (match[3]) {
        failedTest.stack = match[3];
      }
      failedTests.push(failedTest);
    }
  }
}

// Finds the tips of each error line of the log, and adds them under the line if includeInLog is true.
// Returns the definitions of the tips found.
async function addTipsUnderErrorLines(includeInLog = true): Promise<any[]> {
  const allTips = getAllTips();
  const tips: any[] = [];
  const newLogLines: string[] = [];
  for (const line of returnErrorLines(logRes)) {
    newLogLines.push(line);
    // A colored line starts with its color code. A text log mixes component errors and deployment
    // level errors (ALREADY_IN_PROCESS...): the tips of the deployment are looked for when no
    // component tip matches the line.
    const componentMatches = isErrorLine(stripAnsi(line)) ? findTipsForMessage(line, "component", allTips) : null;
    const matches = !componentMatches ? [] : componentMatches.length > 0 ? componentMatches : findTipsForMessage(line, "deployment", allTips);
    for (const match of matches) {
      if (!tips.includes(match.definition)) {
        tips.push(match.definition);
      }
      if (!includeInLog) {
        continue;
      }
      const tip = await buildTipFromMatch(match);
      newLogLines.push(c.yellow(c.italic("Tip for " + tip.label + ":")));
      newLogLines.push(...tip.messageConsole.split(/\r?\n/).map((str: string) => c.yellow(str)));
      if (tip.deploymentAction) {
        newLogLines.push(...formatDeploymentActionHint(tip.deploymentAction, "console"));
      }
      newLogLines.push(c.yellow(" "));
      errorsAndTips.push({ error: { message: formatMatchedMessage(line, match.groups) }, tip });
      linesWithTip.add(line);
    }
    if (includeInLog && matches.length > 0) {
      const aiTip = await findAiTip(line.trim());
      // Complete with AI if possible
      if (aiTip && aiTip.success) {
        newLogLines.push(c.yellow(`[AI] ${aiTip.model} suggested the following tip ${c.bold(c.bgRed("(can be good or stupid, this is AI !)"))}:`));
        newLogLines.push(c.magenta(c.italic(aiTip.promptResponse)));
        newLogLines.push(c.yellow(""));
        errorsAndTips[errorsAndTips.length - 1].tipFromAi = { promptResponse: aiTip.promptResponse };
      }
    }
  }
  if (includeInLog) {
    logRes = newLogLines.join("\n");
  }
  return tips;
}

function returnErrorLines(strIn) {
  return strIn.split(/\r?\n/).filter((str) => isErrorLine(str) || str.startsWith(firstYellowChar));
}

// This data will be caught later to build a pull request message
export async function updatePullRequestResult(errorsAndTips: Array<any>, failedTests: Array<any>, options: any) {
  const prData: Partial<PullRequestData> = {
    messageKey: "deployment",
    title: options.check ? "✅ Deployment check success" : "✅ Deployment success",
    deployErrorsMarkdownBody: "No error has been found during the deployment",
    deployStatus: "valid",
    // Also set the comment status, otherwise it stays "tovalidate" and the comment displays no banner
    status: "valid",
    errorCount: errorsAndTips.length,
    failedTestsCount: failedTests.length,
    // Salesforce refuses a deployment whose Apex classes are not covered enough: an error of the
    // tests, not of the metadata
    coverageWarningsCount: errorsAndTips.filter((err) => err?.tip?.label === "CodeCoverageWarning").length,
    // The connection to Salesforce was lost: nothing to fix in the metadata, the job must run again
    networkErrorsCount: errorsAndTips.filter((err) => err?.tip?.label === "NetworkError").length,
  };
  if (errorsAndTips.length > 0) {
    prData.title = options.check ? "❌ Deployment check failure" : "❌ Deployment failure";
    prData.deployErrorsMarkdownBody = deployErrorsToMarkdown(errorsAndTips);
    prData.status = "invalid";
  } else if (failedTests.length > 0) {
    prData.title = options.check ? "❌ Deployment check ok, but failing test classes" : "❌ Deployment check ok, but failing test classes";
    prData.deployErrorsMarkdownBody = testFailuresToMarkdown(failedTests);
    prData.status = "invalid";
  }
  setPullRequestData(prData);
}

async function findAiTip(errorLine: any): Promise<AiResponse | null> {
  if (alreadyProcessedErrors.includes(errorLine)) {
    return null;
  }
  alreadyProcessedErrors.push(errorLine);
  if (await AiProvider.isAiAvailable()) {
    if (alreadyProcessedErrors.length > parseInt(process.env.MAX_DEPLOYMENT_TIPS_AI_CALLS || "20")) {
      uxLog("warning", this, c.yellow(`[AI] Maximum number of AI calls for deployment tips reached. Increase with env var MAX_DEPLOYMENT_TIPS_AI_CALLS`));
      return null;
    }
    const prompt = await AiProvider.buildPrompt("PROMPT_SOLVE_DEPLOYMENT_ERROR", await getSolveDeploymentErrorPromptVariables(errorLine));
    try {
      const aiResponse = await AiProvider.promptAi(prompt, "PROMPT_SOLVE_DEPLOYMENT_ERROR");
      return aiResponse;
    } catch (e) {
      uxLog("warning", this, c.yellow("[AI] Error while calling OpenAI: " + (e as Error).message));
    }
  }
  return null;
}

