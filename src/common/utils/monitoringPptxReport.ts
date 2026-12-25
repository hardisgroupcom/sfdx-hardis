import * as path from 'path';
import c from 'chalk';
import fs from './fsUtils.js';
import { findJsonInString, uxLog } from './index.js';
import { t } from './i18n.js';
import { AiProvider } from '../aiProvider/index.js';
import { getMetricNumber } from '../monitoring/healthScore.js';
import { getTitleI18nKey } from '../monitoring/monitoringDefaults.js';
import { convertMarkdownToPlainText } from '../notifProvider/utils/markdownToPlainText.js';

/** The slides content written by the AI. Everything else comes from the notifications. */
export interface MonitoringPptxAiContent {
  executiveSummary: string[];
  recommendations: MonitoringPptxRecommendation[];
}

export interface MonitoringPptxRecommendation {
  urgency: MonitoringPptxUrgency;
  detected: string;
  risk: string;
  action: string;
}

// The library is loaded on demand: only its types are read here
type Presentation = InstanceType<typeof import('pptxgenjs').default>;
type Slide = ReturnType<Presentation['addSlide']>;

type MonitoringPptxUrgency = 'now' | 'week' | 'later';

const URGENCIES: MonitoringPptxUrgency[] = ['now', 'week', 'later'];
const MAX_SUMMARY_BULLETS = 8;
const MAX_RECOMMENDATIONS = 10;
const MAX_FINDING_LENGTH = 300;
const MAX_AI_TEXT_LENGTH = 180;

const FONT = 'Arial';
const COLOR_TITLE_BACKGROUND = '001135';
const COLOR_BLUE = '0053FF';
const COLOR_RED = 'D32F2F';
const COLOR_ORANGE = 'F9A825';
const COLOR_GREEN = '2E7D32';
const COLOR_TEXT = '222222';
const COLOR_WHITE = 'FFFFFF';

interface TableSlidesOptions {
  title: string;
  color: string;
  headers: string[];
  rows: string[][];
  /** Column widths in inches, 9 in total */
  columnWidths: number[];
  rowsPerSlide: number;
}

/**
 * Generate the PowerPoint monitoring report.
 *
 * The slides are drawn here from the notifications. The AI only writes the text of the executive
 * summary and of the recommendations, through a plain prompt call: the notifications hold text that
 * people outside the org can influence (names of connected apps, error messages), so they must never
 * be sent to an agent able to run commands.
 *
 * Returns the path to the generated .pptx file.
 */
export async function generateMonitoringPptxReport(
  notifications: any[],
  aiSummary: string | null,
  orgUrl: string,
  reportDir: string,
): Promise<string> {
  uxLog("action", null, c.cyan(t('monitoringPptxReportGenerating')));
  const date = new Date().toISOString().split('T')[0];
  const filePath = path.resolve(reportDir, `MonitoringReport_${date}.pptx`);
  await fs.ensureDir(reportDir);

  const aiContent = await promptAiContent(notifications, aiSummary, orgUrl);
  if (!aiContent) {
    uxLog("warning", null, c.yellow(t('monitoringPptxNoAiContent')));
  }
  await writePptxFile(notifications, aiContent, orgUrl, date, filePath);
  return filePath;
}

/** Read the JSON answered by the AI, keeping only the expected fields. Null when nothing is usable. */
export function parseMonitoringPptxAiContent(aiResponse: string): MonitoringPptxAiContent | null {
  const parsed = findJsonInString(aiResponse);
  const executiveSummary = asArray(parsed?.executiveSummary)
    .map((bullet) => toCellText(bullet, MAX_AI_TEXT_LENGTH))
    .filter((bullet) => bullet !== '')
    .slice(0, MAX_SUMMARY_BULLETS);
  const recommendations = asArray(parsed?.recommendations)
    .map((item) => ({
      urgency: URGENCIES.includes(item?.urgency) ? item.urgency : 'later',
      detected: toCellText(item?.detected, MAX_AI_TEXT_LENGTH),
      risk: toCellText(item?.risk, MAX_AI_TEXT_LENGTH),
      action: toCellText(item?.action, MAX_AI_TEXT_LENGTH),
    }))
    .filter((item) => item.detected !== '' && item.action !== '')
    .sort((a, b) => URGENCIES.indexOf(a.urgency) - URGENCIES.indexOf(b.urgency))
    .slice(0, MAX_RECOMMENDATIONS);
  if (executiveSummary.length === 0 && recommendations.length === 0) {
    return null;
  }
  return { executiveSummary, recommendations };
}

/** Table rows (check, severity, finding) of the notifications having one of the severities */
export function buildFindingRows(notifications: any[], severities: string[]): string[][] {
  return severities.flatMap((severity) =>
    notifications
      .filter((notif) => notif?.severity === severity)
      .map((notif) => {
        const details = asArray(notif.textDetails).map((detail) => detail?.text || '');
        return [getCheckTitle(notif.type), severity, toCellText([notif.text, ...details].join('\n'), MAX_FINDING_LENGTH)];
      })
  );
}

/** Table rows (check, metric, value) of the numeric metrics of the notifications */
export function buildMetricRows(notifications: any[]): string[][] {
  return notifications.flatMap((notif) =>
    Object.keys(notif?.metrics || {}).flatMap((metricName) => {
      const value = getMetricNumber(notif.metrics, metricName);
      if (value === null) {
        return [];
      }
      const { max, percent } = notif.metrics[metricName] ?? {};
      const maxText = typeof max === 'number' ? ` / ${max}` : '';
      const percentText = typeof percent === 'number' ? ` (${Math.round(percent)}%)` : '';
      return [[getCheckTitle(notif.type), metricName, `${value}${maxText}${percentText}`]];
    })
  );
}

async function promptAiContent(notifications: any[], aiSummary: string | null, orgUrl: string): Promise<MonitoringPptxAiContent | null> {
  if (notifications.length === 0 || !(await AiProvider.isAiAvailable())) {
    return null;
  }
  const prompt = await AiProvider.buildPrompt("PROMPT_MONITORING_PPTX_REPORT", {
    NOTIFICATIONS_JSON: JSON.stringify(notifications),
    AI_SUMMARY: aiSummary || "No AI summary available.",
    ORG_URL: orgUrl,
  });
  const aiResponse = await AiProvider.promptAi(prompt, "PROMPT_MONITORING_PPTX_REPORT");
  return aiResponse?.success && aiResponse.promptResponse ? parseMonitoringPptxAiContent(aiResponse.promptResponse) : null;
}

async function writePptxFile(
  notifications: any[],
  aiContent: MonitoringPptxAiContent | null,
  orgUrl: string,
  date: string,
  filePath: string,
): Promise<void> {
  const pptx = await createPresentation();
  addTitleSlide(pptx, orgUrl, date);
  if (aiContent && aiContent.executiveSummary.length > 0) {
    addBulletsSlide(pptx, t('monitoringPptxExecutiveSummary'), aiContent.executiveSummary);
  }
  addFindingsSlides(pptx, t('monitoringPptxCriticalFindings'), COLOR_RED, buildFindingRows(notifications, ['critical', 'error']));
  addFindingsSlides(pptx, t('monitoringPptxWarnings'), COLOR_ORANGE, buildFindingRows(notifications, ['warning']));
  addFindingsSlides(pptx, t('monitoringPptxInfoSuccess'), COLOR_GREEN, buildFindingRows(notifications, ['info', 'success']));
  if (aiContent && aiContent.recommendations.length > 0) {
    addRecommendationsSlides(pptx, aiContent.recommendations);
  }
  const metricRows = buildMetricRows(notifications);
  if (metricRows.length > 0) {
    addTableSlides(pptx, {
      title: t('monitoringPptxKeyMetrics'),
      color: COLOR_BLUE,
      headers: [t('monitoringPptxColumnCheck'), t('monitoringPptxColumnMetric'), t('monitoringPptxColumnValue')],
      rows: metricRows,
      columnWidths: [3.5, 3.5, 2],
      rowsPerSlide: 16,
    });
  }
  await pptx.writeFile({ fileName: filePath });
}

// Loaded on demand: only the weekly monitoring runs that ask for the report need the library
async function createPresentation(): Promise<Presentation> {
  const pptxModule: any = await import('pptxgenjs');
  const PptxGenJSClass = pptxModule.default?.default ?? pptxModule.default;
  const pptx: Presentation = new PptxGenJSClass();
  pptx.defineLayout({ name: 'MONITORING', width: 10, height: 7.5 });
  pptx.layout = 'MONITORING';
  return pptx;
}

function addTitleSlide(pptx: Presentation, orgUrl: string, date: string): void {
  const slide = pptx.addSlide();
  slide.background = { color: COLOR_TITLE_BACKGROUND };
  slide.addText(t('monitoringPptxSlideTitle'), {
    x: 0.5, y: 2.6, w: 9, h: 1, fontFace: FONT, fontSize: 32, bold: true, color: COLOR_WHITE, align: 'center',
  });
  slide.addText(t('monitoringPptxSlideSubtitle', { orgUrl, date }), {
    x: 0.5, y: 3.7, w: 9, h: 0.6, fontFace: FONT, fontSize: 16, color: COLOR_WHITE, align: 'center',
  });
}

function addBulletsSlide(pptx: Presentation, title: string, bullets: string[]): void {
  const slide = addSlideWithHeader(pptx, title, COLOR_BLUE);
  slide.addText(
    bullets.map((bullet) => ({ text: bullet, options: { bullet: true, breakLine: true, paraSpaceAfter: 8 } })),
    { x: 0.5, y: 1.1, w: 9, h: 6, fontFace: FONT, fontSize: 13, color: COLOR_TEXT, valign: 'top' },
  );
}

function addFindingsSlides(pptx: Presentation, title: string, color: string, rows: string[][]): void {
  addTableSlides(pptx, {
    title,
    color,
    headers: [t('monitoringPptxColumnCheck'), t('monitoringPptxColumnSeverity'), t('monitoringPptxColumnFinding')],
    rows,
    columnWidths: [2.2, 1, 5.8],
    rowsPerSlide: 5,
  });
}

function addRecommendationsSlides(pptx: Presentation, recommendations: MonitoringPptxRecommendation[]): void {
  const urgencyLabels: Record<MonitoringPptxUrgency, string> = {
    now: t('monitoringPptxUrgencyNow'),
    week: t('monitoringPptxUrgencyWeek'),
    later: t('monitoringPptxUrgencyLater'),
  };
  addTableSlides(pptx, {
    title: t('monitoringPptxRecommendations'),
    color: COLOR_BLUE,
    headers: [
      t('monitoringPptxColumnUrgency'),
      t('monitoringPptxColumnDetected'),
      t('monitoringPptxColumnRisk'),
      t('monitoringPptxColumnAction'),
    ],
    rows: recommendations.map((item) => [urgencyLabels[item.urgency], item.detected, item.risk, item.action]),
    columnWidths: [1.2, 2.6, 2.6, 2.6],
    rowsPerSlide: 5,
  });
}

// One slide per page of rows: the automatic paging of pptxgenjs does not repeat the slide header
function addTableSlides(pptx: Presentation, options: TableSlidesOptions): void {
  if (options.rows.length === 0) {
    const slide = addSlideWithHeader(pptx, options.title, options.color);
    slide.addText(t('monitoringPptxNoFindings'), { x: 0.5, y: 1.2, w: 9, h: 0.5, fontFace: FONT, fontSize: 14, color: COLOR_TEXT });
    return;
  }
  const headerRow = options.headers.map((header) => ({
    text: header,
    options: { bold: true, color: COLOR_WHITE, fill: { color: options.color } },
  }));
  const pagesNumber = Math.ceil(options.rows.length / options.rowsPerSlide);
  for (let page = 0; page < pagesNumber; page++) {
    const title = pagesNumber > 1 ? `${options.title} (${page + 1}/${pagesNumber})` : options.title;
    const slide = addSlideWithHeader(pptx, title, options.color);
    const pageRows = options.rows.slice(page * options.rowsPerSlide, (page + 1) * options.rowsPerSlide);
    slide.addTable([headerRow, ...pageRows.map((row) => row.map((text) => ({ text })))], {
      x: 0.5, y: 1.1, w: 9, colW: options.columnWidths, fontFace: FONT, fontSize: 11, color: COLOR_TEXT,
      valign: 'top', border: { type: 'solid', pt: 0.5, color: 'CCCCCC' },
    });
  }
}

function addSlideWithHeader(pptx: Presentation, title: string, color: string): Slide {
  const slide = pptx.addSlide();
  slide.addShape('rect', { x: 0, y: 0, w: 10, h: 0.8, fill: { color } });
  slide.addText(title, { x: 0.4, y: 0, w: 9.2, h: 0.8, fontFace: FONT, fontSize: 24, bold: true, color: COLOR_WHITE, valign: 'middle' });
  return slide;
}

function getCheckTitle(notificationType: string): string {
  const titleKey = getTitleI18nKey(notificationType);
  const title = t(titleKey);
  return title === titleKey ? notificationType : convertMarkdownToPlainText(title);
}

function toCellText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  const text = convertMarkdownToPlainText(value).replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? text.slice(0, maxLength - 3).trimEnd() + '...' : text;
}

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}
