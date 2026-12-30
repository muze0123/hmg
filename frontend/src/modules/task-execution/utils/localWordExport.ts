import type { Vehicle } from '../../vehicle/data/vehicle';
import { exportTemplateDrafts, exportTemplateFile, loadExportTemplates } from '../../templates/data/exportTemplateDrafts';
import { paragraphTextNodes, WORD, WORD_PARTS } from '../../templates/data/exportTemplateDocs';
import type { TaskExportSource } from '../components/TaskExportDialog.vue';

const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const escapeXml = (text: string) => text.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[char]!);

function nativeRun(text: string) {
  return '<w:r>' + text.split('\n').map(line => '<w:t xml:space="preserve">' + escapeXml(line) + '</w:t>').join('<w:br/>') + '</w:r>';
}

function replaceText(nodes: Element[], start: number, end: number, replacement: string) {
  let offset = 0;
  for (const node of nodes) {
    const text = node.textContent ?? '';
    const limit = offset + text.length;
    if (start < limit && end > offset) {
      const left = Math.max(start - offset, 0);
      const right = Math.min(end - offset, text.length);
      node.textContent = text.slice(0, left) + (start >= offset ? replacement : '') + text.slice(right);
      node.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    }
    offset = limit;
  }
}

function measurement(imageData: string): Promise<[number, number]> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 500 / image.naturalWidth, 650 / image.naturalHeight);
      resolve([Math.round(image.naturalWidth * scale * 9525), Math.round(image.naturalHeight * scale * 9525)]);
    };
    image.onerror = reject;
    image.src = imageData;
  });
}

async function renderLocal(template: File, task: Vehicle) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await template.arrayBuffer());
  const parser = new DOMParser();
  const xml = new XMLSerializer();
  const types = parser.parseFromString(await zip.file('[Content_Types].xml')!.async('string'), 'application/xml');
  const byId = new Map(task.entries.map(entry => [entry.id, entry]));
  let imageNumber = 0;

  for (const part of zip.file(WORD_PARTS)) {
    const doc = parser.parseFromString(await part.async('string'), 'application/xml');
    const relationshipPath = `word/_rels/${part.name.split('/').at(-1)}.rels`;
    const rel = zip.file(relationshipPath);
    const relationships = parser.parseFromString(rel ? await rel.async('string') : `<Relationships xmlns="${RELS}"/>`, 'application/xml');
    let newImages = false;

    async function richContent(html: string) {
      const tree = document.createElement('template');
      tree.innerHTML = html;
      let output = '';
      async function visit(node: Node) {
        if (node.nodeType === Node.TEXT_NODE) {
          output += nativeRun(node.textContent ?? '');
          return;
        }
        if (!(node instanceof HTMLElement) || ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(node.tagName)) return;
        if (node.tagName === 'IMG') {
          const source = node.getAttribute('src') ?? '';
          const match = /^data:image\/(png|jpeg|gif|webp);base64,([\w+/=]+)$/.exec(source);
          if (!match) throw new Error('Image is not embedded in the saved task');
          const [, type, data] = match;
          const [width, height] = await measurement(source);
          const uuid = crypto.randomUUID();
          const target = `hmg-${uuid}.${type}`;
          const id = `rIdHmg${uuid.replaceAll('-', '')}`;
          const relation = relationships.createElementNS(RELS, 'Relationship');
          relation.setAttribute('Id', id);
          relation.setAttribute('Type', OFFICE_RELS + '/image');
          relation.setAttribute('Target', 'media/' + target);
          relationships.documentElement.append(relation);
          const content = types.createElementNS(TYPES, 'Override');
          content.setAttribute('PartName', '/word/media/' + target);
          content.setAttribute('ContentType', 'image/' + type);
          types.documentElement.append(content);
          zip.file('word/media/' + target, data!, { base64: true });
          newImages = true;
          output += `<w:r><w:drawing><wp:inline><wp:extent cx="${width}" cy="${height}"/><wp:docPr id="${10000 + ++imageNumber}" name="Task image"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Task image"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
          return;
        }
        if (node.tagName === 'BR') output += '<w:r><w:br/></w:r>';
        for (const child of Array.from(node.childNodes)) await visit(child);
        if (['P', 'DIV', 'LI', 'H1', 'H2', 'H3'].includes(node.tagName) && node.nextElementSibling) {
          output += '<w:r><w:br/></w:r>';
        }
      }
      for (const child of Array.from(tree.content.childNodes)) await visit(child);
      return '<w:p>' + output + '</w:p>';
    }

    function appendBlock(paragraph: Element, content: string) {
      const fragment = parser.parseFromString(`<root xmlns:w="${WORD}" xmlns:r="${OFFICE_RELS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">${content}</root>`, 'application/xml');
      const replacement = fragment.documentElement.firstElementChild;
      if (fragment.querySelector('parsererror') || !replacement) throw new Error('Invalid Word field output');
      if (replacement.localName === 'p') {
        const properties = Array.from(paragraph.children).find(child => child.localName === 'pPr');
        if (properties) replacement.prepend(fragment.importNode(properties, true));
      }
      if (replacement.localName === 'tbl' && paragraph.parentElement?.localName === 'tc') {
        paragraph.after(doc.createElementNS(WORD, 'w:p'));
      }
      paragraph.replaceWith(doc.importNode(replacement, true));
    }

    for (const paragraph of Array.from(doc.getElementsByTagNameNS(WORD, 'p'))) {
      const nodes = paragraphTextNodes(paragraph);
      const value = nodes.map(node => node.textContent ?? '').join('');
      for (const match of [...value.matchAll(/\{\{([^{}]+)\}\}/g)].reverse()) {
        const key = match[1]!;
        const field = byId.get(key.replace(/^(?:rich|table):/, ''));
        if (!field) throw new Error('The completed task is missing a template field');
        if (key.startsWith('rich:')) {
          await appendBlock(paragraph, await richContent(field.values.filter(Boolean).join('<br>')));
        } else if (key.startsWith('table:')) {
          const rows = field.values.filter(Boolean).flatMap(text => text.split('\n').map(line => line.split('\t')));
          if (field.columns?.length) rows.unshift(field.columns);
          const body = rows.map(row => '<w:tr>' + row.map(cell => '<w:tc><w:p>' + nativeRun(cell) + '</w:p></w:tc>').join('') + '</w:tr>').join('');
          appendBlock(paragraph, body ? '<w:tbl><w:tblPr/><w:tblGrid/>' + body + '</w:tbl>' : '<w:p/>');
        } else {
          replaceText(nodes, match.index!, match.index! + match[0].length, field.values.filter(value => value !== '').join(' / '));
        }
      }
    }
    zip.file(part.name, xml.serializeToString(doc));
    if (newImages) zip.file(relationshipPath, xml.serializeToString(relationships));
  }
  zip.file('[Content_Types].xml', xml.serializeToString(types));
  return zip.generateAsync({ type: 'blob', mimeType: DOCX });
}

export function localWordExportSource(task: Vehicle, module: TaskExportSource['module'], regulation?: string, purpose: 'download' | 'externalReview' = 'download'): TaskExportSource {
  const kindByModule = {
    vehicle: 'VEHICLE', technical: 'TECHNICAL', testing: 'TESTING', reports: 'REPORT', certificates: 'CERTIFICATE',
  } as const;
  const choices = () => exportTemplateDrafts.value.filter(template =>
    template.status === 'COMPLETED' && template.kind === kindByModule[module] && template.fileName && task.templateSnapshot
    && template.versionKey === JSON.stringify([task.templateSnapshot.id, task.templateSnapshot.version])
    && (regulation === undefined || template.regulation === regulation),
  );
  return {
    id: task.id,
    module,
    choices: async () => {
      await loadExportTemplates();
      return choices();
    },
    generate: async (id, format) => {
      await loadExportTemplates();
      const selected = choices().find(template => template.id === id);
      const file = selected && await exportTemplateFile(selected);
      if (!file || (purpose === 'externalReview' ? module !== 'technical' || !regulation : task.status !== 'completed')) throw new Error('The task or template is no longer available');
      const word = await renderLocal(file, task);
      if (format === 'docx') return word;
      const { convertLocalWordToPdf } = await import('./localWordPdf');
      return convertLocalWordToPdf(word);
    },
  };
}
