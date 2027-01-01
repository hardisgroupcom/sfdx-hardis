// What is logged besides a plain line: tables, their cells, and the elapsed time of a step.
import c from 'chalk';
import { WebSocketClient } from '../websocketClient.js';
import { formatElapsedMs } from './dateHelper.js';
import { t } from './i18n.js';
import { anonymizeRows, getChannelAnonymizationLevelSync } from './anonymizeUtils.js';
import { redactSecretsDeep } from './secretMaskingUtils.js';
import { uxLog } from './uxLog.js';

export function uxLogTable(commandThis: any, tableData: any[], columnsOrder: string[] = []) {
  // Build a table string as tableData is an array of objects compliant with console.table
  // This string will be used to display the table in the console
  if (!tableData || tableData.length === 0) {
    return;
  }
  // Anonymize sensitive data in CI console logs (retained artifacts) and strip row markers.
  // Sync best-effort level resolution: the async chokepoints (files, notifications) are exact.
  tableData = redactSecretsDeep(anonymizeRows(tableData, getChannelAnonymizationLevelSync('files')));
  let columns: string[];
  let displayData = tableData;
  if (columnsOrder && columnsOrder.length > 0) {
    columns = columnsOrder;
    // Rebuild each row to contain only the columns in columnsOrder, in order
    displayData = tableData.map(row => {
      const newRow: any = {};
      for (const col of columnsOrder) {
        newRow[col] = row[col] ?? '';
      }
      return newRow;
    });
  } else {
    columns = Object.keys(tableData[0]);
    displayData = tableData;
  }
  // Compute column widths based on the longest value in each column
  const colWidths = columns.map(col =>
    Math.max(
      col.length,
      ...displayData.map(row => String(row[col] ?? '').replace(/\n/g, ' ').length)
    )
  );
  // Build header
  const header = columns
    .map((col, i) => c.bold(col.padEnd(colWidths[i])))
    .join(' | ');
  // Build separator
  const separator = colWidths.map(w => '-'.repeat(w)).join('-|-');
  // Build rows
  const rows = displayData.map(row =>
    columns
      .map((col, i) => {
        let val = row[col] ?? '';
        if (typeof val === 'boolean') {
          val = bool2emoji(val);
        }
        return String(val).replace(/\n/g, ' ').padEnd(colWidths[i]);
      })
      .join(' | ')
  );
  const tableString = [header, separator, ...rows].join('\n');
  uxLog("other", commandThis, c.italic("\n" + tableString));
  // Send table to WebSocket client
  if (WebSocketClient.isAliveWithLwcUI()) {
    const maxLen = 20;
    let sendRows = displayData;
    if (displayData.length > maxLen) {
      sendRows = displayData.slice(0, maxLen);
      sendRows.push({
        sfdxHardisTruncatedMessage: t('sfdxHardisTruncatedMessage', { maxLen, total: displayData.length }),
        returnedNumber: maxLen,
        totalNumber: displayData.length
      });
    }
    WebSocketClient.sendCommandLogLineMessage(JSON.stringify(sendRows), 'table');
  }

}

export function humanizeObjectKeys(obj: object) {
  const objWithHumanizedKeys = Object.keys(obj || {}).map(key => {
    const keyTitle = key
      .replace(/([A-Z])/g, ' $1') // Add space before capital letters
      .replace(/^./, str => str.toUpperCase()); // Capitalize the first letter
    return { Key: keyTitle, Value: obj[key] };
  });
  return objWithHumanizedKeys;
}

export function bool2emoji(bool: boolean): string {
  return bool ? "✅" : "⬜"
}

const elapseAll = {};
export function elapseStart(text) {
  elapseAll[text] = process.hrtime.bigint();
}
export function elapseEnd(text: string, commandThis: any = this) {
  if (elapseAll[text]) {
    const elapsed = Number(process.hrtime.bigint() - elapseAll[text]);
    const ms = elapsed / 1000000;
    uxLog("log", commandThis, c.grey(c.italic(text + ' ' + formatElapsedMs(ms))));
    delete elapseAll[text];
  }
}
