import type { ApprovalFlow } from '../../../shared/approvalFlow';
import type { Kind } from '../../../shared/api/hmg';

export const exportTemplateStatuses = ['DRAFT', 'REVIEWING', 'COMPLETED', 'REJECTED', 'WITHDRAWN'] as const;
export type ExportTemplateStatus = typeof exportTemplateStatuses[number];

export interface ExportTemplateEvent {
  action: 'draft' | 'workflow-not-required' | 'submit' | 'withdraw' | 'approve' | 'reject';
  actor: string | null;
  time: string;
  opinion?: string | null;
}

export interface ExportTemplateDocument {
  approvalFlow?: ApprovalFlow;
  id: string;
  name: string;
  versionId: string;
  kind: Kind;
  regulation: string | null;
  versionName: string;
  revision: string;
  fileName: string | null;
  status: ExportTemplateStatus;
  submitter?: string | null;
  reviewer: string | null;
  opinion: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  history: ExportTemplateEvent[];
}

export const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const WORD_PARTS = /^word\/(?:document|(?:header|footer)\d+)\.xml$/;
export function paragraphTextNodes(paragraph: Element) {
  return Array.from(paragraph.getElementsByTagNameNS(WORD, 't')).filter(node => {
    let parent = node.parentElement;
    while (parent && !(parent.namespaceURI === WORD && parent.localName === 'p')) parent = parent.parentElement;
    return parent === paragraph;
  });
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export class WordTemplateError extends Error {
  constructor(readonly code: 'wordInvalid' | 'wordNoMarkers' | 'wordUnknownMarker' | 'wordBlockMarker', readonly marker = '') {
    super(code);
  }
}

export async function readWordMarkers(file: File) {
  if (!/\.docx$/i.test(file.name) || !file.size || file.size > MAX_FILE_BYTES) {
    throw new WordTemplateError('wordInvalid');
  }
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => {
    throw new WordTemplateError('wordInvalid');
  });
  if (!zip.file('word/document.xml')) throw new WordTemplateError('wordInvalid');

  const parts = zip.file(WORD_PARTS);
  const markers = new Set<string>();
  for (const part of parts) {
    const xml = await part.async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw new WordTemplateError('wordInvalid');
    for (const paragraph of Array.from(doc.getElementsByTagNameNS(WORD, 'p'))) {
      const text = paragraphTextNodes(paragraph).map(node => node.textContent).join('');
      for (const match of text.matchAll(/\{\{([^{}]+)\}\}/g)) {
        if (/^(rich|table):/.test(match[1]!) && text.trim() !== match[0]) {
          throw new WordTemplateError('wordBlockMarker', match[0]);
        }
        markers.add(match[0]);
      }
    }
  }
  if (!markers.size) throw new WordTemplateError('wordNoMarkers');
  return Array.from(markers);
}

export function downloadFile(contents: Blob, fileName: string) {
  const url = URL.createObjectURL(contents);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
