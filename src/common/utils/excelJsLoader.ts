// The Excel library, in one place: a small module, so that the modules writing or reading a workbook
// do not have to import filesUtils.ts for it.
import type ExcelJS from 'devextreme-exceljs-fork';

export type { ExcelJS };

/** Loaded only when an Excel file is written or read: loading it costs a third of a second to every command */
export async function loadExcelJs(): Promise<typeof ExcelJS> {
  return (await import('devextreme-exceljs-fork')).default;
}
