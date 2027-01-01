// Logging to the console, the log file and the VS Code extension.
// PERF: keep this module light. It is loaded at startup by the cache and the init hooks: never import
// utils/index.ts here, nor a module that reaches it.
import c from 'chalk';
import { CommandLogLineQuery, LogType, WebSocketClient } from '../websocketClient.js';
import { t } from './i18n.js';
import { redactSecrets } from './secretMaskingUtils.js';

// Options for uxLog. `sensitive` obfuscates the value in log files; `alwaysVisible` keeps the
// enclosing VS Code UI section expanded by default; `query` describes the query this line is
// about (start, completion with its record count, or failure) so the VS Code extension can show
// its state next to the query text.
export interface UxLogOptions {
  sensitive?: boolean;
  alwaysVisible?: boolean;
  query?: CommandLogLineQuery;
}

export function uxLog(logType: LogType, commandThis: any, textInit: string, optionsOrSensitive: boolean | UxLogOptions = {}): void {
  // Backward compatibility: the 4th argument used to be a boolean "sensitive" flag.
  // uxLog can be called by external plugins, so keep accepting that legacy form.
  const options: UxLogOptions =
    typeof optionsOrSensitive === 'boolean' ? { sensitive: optionsOrSensitive } : (optionsOrSensitive || {});
  const sensitive = options.sensitive === true;
  const alwaysVisible = options.alwaysVisible === true;
  // Secret values (replacement rules) are replaced with *** in the console, the log file and VS Code
  textInit = redactSecrets(textInit);
  const text = textInit.includes('[sfdx-hardis]') ? textInit : '[sfdx-hardis]' + (textInit.startsWith('[') ? '' : ' ') + textInit;
  // Console log
  if (commandThis?.ux) {
    commandThis.ux.log(text);
  } else if (!(globalThis?.processArgv || process?.argv || "").includes('--json')) {
    console.log(text);
  }
  // File log
  if (globalThis.hardisLogFileStream) {
    if (sensitive) {
      globalThis.hardisLogFileStream.write('OBFUSCATED LOG LINE\n');
    }
    else {
      globalThis.hardisLogFileStream.write(stripAnsi(text) + '\n');
    }
  }
  // VS Code sfdx-hardis log
  if (WebSocketClient.isAlive() && !text.includes('[command]') && !text.includes('[NotifProvider]')) {
    // <copy> marks a value the user must copy from the VS Code UI: show it there but keep it obfuscated in the log file (handled above)
    if (sensitive && !text.includes('<copy>') && !text.includes('SFDX_CLIENT_ID_') && !text.includes('SFDX_CLIENT_KEY_') && !text.includes('SFDX_CLIENT_CERT_')) {
      WebSocketClient.sendCommandLogLineMessage('OBFUSCATED LOG LINE');
    }
    else {
      let isQuestion = false;
      let textToSend = textInit;
      if (textInit.includes("Look up in VS Code")) {
        // Remove "Look up in VS Code" and everything after
        textToSend = textInit.split("Look up in VS Code")[0].trim();
        isQuestion = true;
      }

      // Send message to WebSocket client
      if (logType !== "other") {
        WebSocketClient.sendCommandLogLineMessage(textToSend, logType, isQuestion, alwaysVisible, options.query);
      }
    }
  }
}

const ansiPattern = [
  '[\\u001B\\u009B][[\\]()#;?]*(?:(?:(?:(?:;[-a-zA-Z\\d\\/#&.:=?%@~_]+)*|[a-zA-Z\\d]+(?:;[-a-zA-Z\\d\\/#&.:=?%@~_]*)*)?\\u0007)',
  '(?:(?:\\d{1,4}(?:;\\d{0,4})*)?[\\dA-PR-TZcf-nq-uy=><~]))',
].join('|');
const ansiRegex = new RegExp(ansiPattern, 'g');

export function stripAnsi(str: string) {
  if (typeof str !== 'string') {
    uxLog("warning", this, c.yellow(t('warningStripansiExpectsString')));
    return '';
  }
  return str.replace(ansiRegex, '');
}
