import type { ArchiveProject, Deliverable } from './archive';
import { buildDocumentContent, type ContentTable, type DocumentContent } from './documentContent';

/**
 * 归档交付物的在线预览 / 下载内容层。
 *
 * 集成边界（开发者说明，不进入页面文案）：归档档案服务尚未接入，交付物没有后端
 * 文件地址。这里按交付物的业务类型在浏览器内生成与名称相符、可阅读的完整文档，
 * 使第三方预览组件拿到的是合法文件；接入档案服务后，只需把 createArchiveFile /
 * previewKind 的调用替换为服务返回的文件地址即可，页面与预览组件的分派逻辑无需改动。
 */

export type PreviewKind = 'pdf' | 'docx' | 'excel' | 'text';

export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

/** 扩展名 → 预览器。docx / xlsx / pdf 交给第三方组件，其余按纯文本呈现。 */
export function previewKind(fileName: string): PreviewKind {
  const ext = fileExtension(fileName);
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx' || ext === 'doc') return 'docx';
  if (ext === 'xlsx' || ext === 'xls') return 'excel';
  return 'text';
}

export function previewMime(fileName: string): string {
  switch (previewKind(fileName)) {
    case 'pdf': return 'application/pdf';
    case 'docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'excel': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    default: return fileExtension(fileName) === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8';
  }
}

/**
 * 下载名规范化：生成内容的真实格式与扩展名保持一致。
 * .doc → .docx、.xls → .xlsx，避免下载后因扩展名与内容格式不符而无法打开。
 */
export function downloadFileName(fileName: string): string {
  const ext = fileExtension(fileName);
  if (ext !== 'doc' && ext !== 'xls') return fileName;
  const dot = fileName.lastIndexOf('.');
  return `${fileName.slice(0, dot)}.${ext === 'doc' ? 'docx' : 'xlsx'}`;
}

function xmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 用 DOM 渲染结构化正文为离屏页面，交给 html2canvas 截图后由 jsPDF 生成中文可读 PDF。 */
async function makePdf(content: DocumentContent): Promise<Blob> {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:760px;padding:40px;background:#fff;color:#1d2129;font-family:"PingFang SC","Microsoft YaHei",sans-serif;font-size:14px;line-height:1.7;pointer-events:none';
  const tableHtml = (table: ContentTable) => `<table style="width:100%;border-collapse:collapse;margin:12px 0 20px;font-size:12px"><thead><tr>${table.headers.map(h => `<th style="border:1px solid #d0d3d6;background:#f2f3f5;padding:6px 8px;text-align:left">${xmlText(h)}</th>`).join('')}</tr></thead><tbody>${table.rows.map(row => `<tr>${row.map(cell => `<td style="border:1px solid #d0d3d6;padding:6px 8px;vertical-align:top">${xmlText(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  host.innerHTML = [
    `<h1 style="font-size:24px;margin:0 0 20px">${xmlText(content.title)}</h1>`,
    `<table style="width:100%;border-collapse:collapse;margin:0 0 24px;font-size:12px">${content.meta.map(item => `<tr><td style="border:1px solid #d0d3d6;background:#f7f8fa;padding:6px 8px;width:110px">${xmlText(item.label)}</td><td style="border:1px solid #d0d3d6;padding:6px 8px">${xmlText(item.value)}</td></tr>`).join('')}</table>`,
    ...content.sections.map(sec => [
      `<h2 style="font-size:17px;margin:22px 0 8px;border-bottom:1px solid #e5e6eb;padding-bottom:6px">${xmlText(sec.heading)}</h2>`,
      ...sec.paragraphs.map(p => `<p style="margin:0 0 10px">${xmlText(p)}</p>`),
      sec.table ? tableHtml(sec.table) : '',
    ].join('')),
  ].join('');
  document.body.append(host);
  let canvas: HTMLCanvasElement | undefined;
  try {
    await document.fonts.ready;
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    canvas = await html2canvas(host, { width, height, scale: 2, logging: false, backgroundColor: '#ffffff' });
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 24;
    const contentWidth = pageWidth - margin * 2;
    const contentHeight = pageHeight - margin * 2;
    // 按内容高度把长画布切成多页，逐页单独贴图，避免整图重复叠印导致文字截断。
    const pxPerPt = width / contentWidth;
    const sliceHeightPt = contentHeight;
    const totalPages = Math.max(1, Math.ceil(height / pxPerPt / sliceHeightPt));
    const pageCanvas = document.createElement('canvas');
    const pageCtx = pageCanvas.getContext('2d');
    if (!pageCtx) throw new Error('Canvas 2D context is unavailable');
    for (let index = 0; index < totalPages; index += 1) {
      const sliceTopPx = Math.round(index * sliceHeightPt * pxPerPt);
      const sliceHeightPx = Math.min(Math.round(sliceHeightPt * pxPerPt), height - sliceTopPx);
      if (sliceHeightPx <= 0) break;
      pageCanvas.width = canvas.width;
      pageCanvas.height = sliceHeightPx * 2;
      pageCtx.fillStyle = '#ffffff';
      pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      pageCtx.drawImage(canvas, 0, sliceTopPx * 2, canvas.width, sliceHeightPx * 2, 0, 0, canvas.width, sliceHeightPx * 2);
      if (index > 0) pdf.addPage();
      const drawnHeight = sliceHeightPx / 2 / pxPerPt;
      pdf.addImage(pageCanvas.toDataURL('image/png'), 'PNG', margin, margin, contentWidth, drawnHeight, undefined, 'FAST');
    }
    return pdf.output('blob');
  } finally {
    if (canvas) canvas.width = canvas.height = 0;
    host.remove();
  }
}

/** 生成最小 OOXML 文档：内容类型、包关系与带标题 / 段落 / 表格的 document.xml。 */
async function makeDocx(content: DocumentContent): Promise<Blob> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`);

  const para = (text: string, bold = false) => `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${xmlText(text)}</w:t></w:r></w:p>`;
  const table = (data: ContentTable) => `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>${[data.headers, ...data.rows].map(cells => `<w:tr>${cells.map(cell => `<w:tc><w:p><w:r><w:t xml:space="preserve">${xmlText(cell)}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
  const body = [
    para(content.title, true),
    ...content.meta.map(item => para(`${item.label}：${item.value}`)),
    ...content.sections.flatMap(sec => [para(sec.heading, true), ...sec.paragraphs.map(p => para(p)), ...(sec.table ? [table(sec.table)] : [])]),
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>',
  ].join('');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/** 用 exceljs 生成带表头和工作表明细的工作簿。 */
async function makeXlsx(content: DocumentContent, row: Deliverable): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(titleOfSheet(content.title));
  sheet.columns = [{ width: 22 }, { width: 46 }, { width: 22 }, { width: 28 }, { width: 18 }, { width: 30 }];
  sheet.addRow([content.title]);
  sheet.getRow(1).font = { bold: true, size: 14 };
  sheet.addRow([]);
  for (const item of content.meta) {
    sheet.addRow([item.label, item.value]);
  }
  sheet.addRow([]);
  for (const sec of content.sections) {
    sheet.addRow([sec.heading]);
    sheet.getRow(sheet.rowCount).font = { bold: true };
    for (const p of sec.paragraphs) sheet.addRow(['', p]);
    if (sec.table) {
      sheet.addRow(sec.table.headers);
      sheet.getRow(sheet.rowCount).font = { bold: true };
      for (const cells of sec.table.rows) sheet.addRow(cells);
    }
    sheet.addRow([]);
  }
  sheet.addRow(['交付物文件名', row.name]);
  return new Blob([await workbook.xlsx.writeBuffer() as BlobPart], { type: previewMime('file.xlsx') });
}

function titleOfSheet(title: string): string {
  return title.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Archive';
}

function textContent(content: DocumentContent, fileName: string): string {
  const lines = [
    content.title,
    '='.repeat(content.title.length),
    ...content.meta.map(item => `${item.label}：${item.value}`),
    '',
    ...content.sections.flatMap(sec => [
      sec.heading,
      ...sec.paragraphs,
      ...(sec.table ? [
        sec.table.headers.join('\t'),
        ...sec.table.rows.map(row => row.join('\t')),
      ] : []),
      '',
    ]),
  ];
  return fileExtension(fileName) === 'json'
    ? JSON.stringify({
      title: content.title,
      meta: Object.fromEntries(content.meta.map(item => [item.label, item.value])),
      sections: content.sections,
    }, null, 2)
    : lines.join('\n');
}

/** 生成与交付物业务类型一致的可读文件，供预览组件与下载任务共用。 */
export async function createArchiveFile(row: Deliverable, project: ArchiveProject): Promise<Blob> {
  if (row.content !== undefined) return new Blob([row.content], { type: 'application/json;charset=utf-8' });
  const content = buildDocumentContent(project, row);
  switch (previewKind(row.name)) {
    case 'pdf': return makePdf(content);
    case 'docx': return makeDocx(content);
    case 'excel': return makeXlsx(content, row);
    default: return new Blob([textContent(content, row.name)], { type: previewMime(row.name) });
  }
}
