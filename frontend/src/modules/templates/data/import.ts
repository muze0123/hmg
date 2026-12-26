import ExcelJS from 'exceljs';

/**
 * 模版配置批量导入（DESIGN.md · Batch import baseline，2026-12-25 字段对齐裁决）。
 *
 * 双工作表结构，且字段与「新增模版」表单逐列对齐：
 * - 「模版信息」：一行一个模版，列为当前页签类型 basicKeys 的全部字段（顺序、标签、必填星号与表单一致）；
 * - 「配置信息」：一行一条配置项，列为「模版名称」关联列 + 编辑器固定列 + 当前类型 extraKeys 列 + 表头字段辅助列。
 *
 * 本文件只负责文件结构与单元格解析，不依赖 i18n，也不决定跨表业务关联
 * （法规联动、标签库匹配、引用模版可用性等）——由页面层结合当前页签类型完成。
 */
export interface TemplateImportSheetLabels {
  /** 工作表名称 */
  sheetBasic: string;
  sheetEntries: string;
  /** 模版信息表：列 key（与新增表单字段 key 一致）与表头标签一一对应 */
  basicKeys: readonly string[];
  basic: readonly string[];
  /** 配置信息表：列 key 与表头标签一一对应 */
  entryKeys: readonly string[];
  entries: readonly string[];
  /** 灰色示例行（与对应 keys 同序），可省略 */
  basicSample?: readonly string[];
  entrySample?: readonly string[];
}

/** 配置信息表的一行：key → 单元格文本（key 与 labels.entryKeys 一致）。 */
export interface TemplateImportEntryRow {
  row: number;
  template: string;
  cells: Record<string, string>;
}

/** 模版信息表的一行：key → 单元格文本（key 与 labels.basicKeys 一致）。 */
export interface TemplateImportRow {
  row: number;
  name: string;
  cells: Record<string, string>;
  entries: TemplateImportEntryRow[];
}

/** 配置信息表中关联不到「模版信息」表的行，页面层应计入错误数据而非静默丢弃。 */
export interface TemplateImportResult {
  rows: TemplateImportRow[];
  orphanEntries: TemplateImportEntryRow[];
}

/** 导出模板的列宽（按列序；超出部分用默认值）。 */
const BASIC_WIDTHS = [26, 18, 20, 16, 16, 20, 18, 24, 26, 30, 30];
const ENTRY_WIDTHS = [26, 16, 24, 18, 18, 18, 18, 26, 26, 26, 26, 24, 24];

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 去掉表头末尾的必填星号与首尾空白，便于按列标签匹配（列顺序可自由调整，按标签解析）。 */
export function normalizeHeaderLabel(text: string): string {
  return String(text ?? '').replace(/\s*\*+$/, '').trim();
}

export async function makeTemplateImportTemplate(labels: TemplateImportSheetLabels): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'app';

  const basic = workbook.addWorksheet(labels.sheetBasic);
  basic.addRow([...labels.basic]);
  basic.getRow(1).font = { bold: true };
  basic.getRow(1).height = 26;
  basic.columns = labels.basic.map((_, index) => ({ width: BASIC_WIDTHS[index] ?? 22 }));
  if (labels.basicSample?.length) {
    basic.addRow([...labels.basicSample]);
    basic.getRow(2).font = { color: { argb: 'FF999999' } };
  }

  const entries = workbook.addWorksheet(labels.sheetEntries);
  entries.addRow([...labels.entries]);
  entries.getRow(1).font = { bold: true };
  entries.getRow(1).height = 26;
  entries.columns = labels.entries.map((_, index) => ({ width: ENTRY_WIDTHS[index] ?? 20 }));
  if (labels.entrySample?.length) {
    entries.addRow([...labels.entrySample]);
    entries.getRow(2).font = { color: { argb: 'FF999999' } };
  }

  return new Blob([await workbook.xlsx.writeBuffer() as BlobPart], { type: XLSX_MIME });
}

function cellText(row: ExcelJS.Row, index: number): string {
  return index > 0 ? String(row.getCell(index).text ?? '').trim() : '';
}

/**
 * 解析导入文件为「模版 + 配置项行」结构。
 * - 按工作表名称识别（模版信息 / 配置信息）；缺配置信息表时仅解析模版信息。
 * - 表头按 (key, 标签) 对匹配，忽略必填星号与列顺序；必需列缺失抛 missing-*-header。
 */
export async function parseTemplateImportFile(file: File, labels: TemplateImportSheetLabels): Promise<TemplateImportResult> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());

  const basicSheet = workbook.getWorksheet(labels.sheetBasic) ?? workbook.worksheets[0];
  if (!basicSheet) return { rows: [], orphanEntries: [] };
  const basicIndex = columnMap(basicSheet.getRow(1), labels.basicKeys, labels.basic);
  if (!basicIndex.name) throw new Error('missing-basic-header');

  const rows: TemplateImportRow[] = [];
  const byName = new Map<string, TemplateImportRow>();
  basicSheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells = readCells(row, labels.basicKeys, basicIndex);
    const name = cells.name ?? '';
    if (!name || isSampleTemplateName(name)) return;
    const record: TemplateImportRow = { row: rowNumber, name, cells, entries: [] };
    rows.push(record);
    if (!byName.has(name)) byName.set(name, record);
  });

  const orphanEntries: TemplateImportEntryRow[] = [];
  const entriesSheet = workbook.getWorksheet(labels.sheetEntries);
  if (entriesSheet) {
    const entryIndex = columnMap(entriesSheet.getRow(1), labels.entryKeys, labels.entries);
    if (!entryIndex.template) throw new Error('missing-entry-header');
    entriesSheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const cells = readCells(row, labels.entryKeys, entryIndex);
      const template = cells.template ?? '';
      if (!template || isSampleTemplateName(template)) return;
      const entry: TemplateImportEntryRow = { row: rowNumber, template, cells };
      const owner = byName.get(template);
      if (owner) owner.entries.push(entry);
      else orphanEntries.push(entry);
    });
  }

  return { rows, orphanEntries };
}

/** 模板示例行判定：模版名称以「示例模版」开头（中英文模板同名）。 */
function isSampleTemplateName(name: string): boolean {
  return /^示例模版/.test(name.trim());
}

/** 列标签 → 列号（1 起）；按调用方给出的 (key, label) 对匹配，避免依赖固定列数。 */
function columnMap(header: ExcelJS.Row, keys: readonly string[], labels: readonly string[]): Record<string, number> {
  const result: Record<string, number> = {};
  keys.forEach((key, i) => {
    const label = normalizeHeaderLabel(labels[i] ?? '');
    if (!label) return;
    for (let c = 1; c <= header.cellCount; c += 1) {
      if (normalizeHeaderLabel(header.getCell(c).text) === label) { result[key] = c; break; }
    }
  });
  return result;
}

function readCells(row: ExcelJS.Row, keys: readonly string[], index: Record<string, number>): Record<string, string> {
  const cells: Record<string, string> = {};
  for (const key of keys) cells[key] = cellText(row, index[key] ?? 0);
  return cells;
}
