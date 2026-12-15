import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

export async function convertLocalWordToPdf(word: Blob): Promise<Blob> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-1200px;top:0;width:1200px;height:800px;border:0;pointer-events:none';
  document.body.append(frame);

  try {
    const printDocument = frame.contentDocument;
    if (!printDocument) throw new Error('Could not open the document renderer');
    printDocument.body.style.margin = '0';
    const content = printDocument.createElement('div');
    printDocument.body.append(content);
    await renderAsync(await word.arrayBuffer(), content, printDocument.head, {
      inWrapper: false,
      className: 'hmg-word-export',
      ignoreLastRenderedPageBreak: false,
      renderAltChunks: false,
      useBase64URL: true,
    });
    await Promise.all(Array.from(content.querySelectorAll('img'), image =>
      image.hasAttribute('src') ? image.decode() : Promise.resolve(),
    ));
    await printDocument.fonts.ready;

    const pages = Array.from(content.querySelectorAll<HTMLElement>('section.hmg-word-export'));
    if (!pages.length) throw new Error('The Word document has no renderable pages');

    let pdf: jsPDF | undefined;
    for (const page of pages) {
      // Word files without page settings fall back to A4 at 96 CSS px per inch.
      if (!page.style.width) page.style.width = '21cm';
      if (!page.style.minHeight) page.style.minHeight = '29.7cm';
      const width = Math.max(page.offsetWidth, page.scrollWidth);
      const height = Math.max(page.offsetHeight, page.scrollHeight);
      const size: [number, number] = [width * 0.75, height * 0.75];
      const orientation = width > height ? 'landscape' : 'portrait';
      const canvas = await html2canvas(page, { width, height, scale: 2, logging: false });
      if (!pdf) pdf = new jsPDF({ unit: 'pt', format: size, orientation, compress: true });
      else pdf.addPage(size, orientation);
      pdf.addImage(canvas, 'PNG', 0, 0, size[0], size[1]);
      canvas.width = canvas.height = 0;
    }
    return pdf!.output('blob');
  } finally {
    frame.remove();
  }
}
