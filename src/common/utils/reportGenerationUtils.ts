// CSV and XLSX reports built from a list of results.
import c from 'chalk';
import { stringifyCsv } from './csvUtils.js';
import fs from './fsUtils.js';
import * as path from 'path';
import { getReportDirectory } from '../../config/index.js';
import { WebSocketClient } from '../websocketClient.js';
import { t } from './i18n.js';
import { anonymizeRows, getChannelAnonymizationLevel } from './anonymizeUtils.js';
import { uxLog } from './uxLog.js';

// Generate output files
export async function generateReports(
  resultSorted: any[],
  columns: any[],
  commandThis: any,
  options: any = { logFileName: null, logLabel: 'Report' }
): Promise<any[]> {
  const logLabel = options.logLabel || 'Report';
  let logFileName = options.logFileName || null;
  if (!logFileName) {
    logFileName = 'sfdx-hardis-' + commandThis.id.substr(commandThis.id.lastIndexOf(':') + 1);
  }
  const dateSuffix = new Date().toJSON().slice(0, 10);
  const reportDir = await getReportDirectory();
  const reportFile = path.resolve(`${reportDir}/${logFileName}-${dateSuffix}.csv`);
  const reportFileExcel = path.resolve(`${reportDir}/${logFileName}-${dateSuffix}.xls`);
  await fs.ensureDir(path.dirname(reportFile));
  // Anonymize sensitive data in the written files (CI artifacts, email attachments)
  resultSorted = anonymizeRows(resultSorted, await getChannelAnonymizationLevel('files'));
  const csv = stringifyCsv(resultSorted, {
    delimiter: ';',
    columns,
  });
  await fs.writeFile(reportFile, csv, 'utf8');
  // Trigger command to open CSV file in VS Code extension
  try {
    if (!WebSocketClient.isAliveWithLwcUI()) {
      WebSocketClient.requestOpenFile(reportFile);
    }
    WebSocketClient.sendReportFileMessage(reportFile, t('labelCsvReport', { label: logLabel }), "report");
  } catch (e: any) {
    uxLog("warning", commandThis, c.yellow(`[sfdx-hardis] Error opening file in VS Code: ${e.message}`));
  }
  const excel = stringifyCsv(resultSorted, {
    delimiter: '\t',
    columns,
  });
  await fs.writeFile(reportFileExcel, excel, 'utf8');
  WebSocketClient.sendReportFileMessage(reportFileExcel, t('labelCsvReport', { label: logLabel }), "report");
  uxLog("action", commandThis, c.cyan(logLabel));
  uxLog("log", commandThis, c.grey(c.cyan(`- CSV: ${reportFile}`)));
  uxLog("log", commandThis, c.grey(c.cyan(`- XLS: ${reportFileExcel}`)));
  return [
    { type: 'csv', file: reportFile },
    { type: 'xls', file: reportFileExcel },
  ];
}
