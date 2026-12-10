/**
 * Builds a small, valid single-page PDF entirely in the browser.
 * Used only to seed the offline demo digital library so that the PDF viewer,
 * download permissions and usage counters can be tested without real files.
 */
const enc = new TextEncoder();

function ascii(text) {
  return String(text)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, '?');
}

function pdfString(text) {
  return ascii(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Wrap a line into ~86 character chunks for Helvetica 11pt on A4. */
function wrap(text, width = 86) {
  const words = ascii(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > width) {
      if (line) lines.push(line.trim());
      line = word;
    } else {
      line = `${line} ${word}`;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

/**
 * @param {{title: string, subtitle?: string, paragraphs?: string[], footer?: string}} doc
 * @returns {Uint8Array} PDF bytes
 */
export function createDemoPdf(doc) {
  const { title = 'TSS Library', subtitle = 'Tema Secondary School', paragraphs = [], footer = '' } = doc;
  let text = 'BT\n/F1 20 Tf\n72 770 Td\n(' + pdfString(title) + ') Tj\nET\n';
  text += 'BT\n/F1 11 Tf\n72 748 Td\n(' + pdfString(subtitle) + ') Tj\nET\n';
  text += '0.06 0.15 0.27 RG\n1.2 w\n72 738 m 523 738 l S\n';
  let y = 712;
  for (const para of paragraphs) {
    for (const line of wrap(para, 92)) {
      text += `BT\n/F1 11 Tf\n72 ${y} Td\n(${pdfString(line)}) Tj\nET\n`;
      y -= 16;
      if (y < 90) break;
    }
    y -= 10;
    if (y < 90) break;
  }
  if (footer) {
    text += `BT\n/F1 9 Tf\n72 60 Td\n(${pdfString(footer)}) Tj\nET\n`;
  }

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${enc.encode(text).length} >>\nstream\n${text}endstream`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(enc.encode(pdf).length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = enc.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return enc.encode(pdf);
}
