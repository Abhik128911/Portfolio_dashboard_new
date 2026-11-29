import { buildZipBlob } from './memory-manager.js';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Normalize Unicode punctuation so pdf-lib WinAnsi StandardFonts never throw. */
export function sanitizeWinAnsi(str) {
  return String(str)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

/** Create a genuine Microsoft Word (.docx) Blob from plain text / Markdown lines. */
export function textToDocxBlob(text, title = 'Document') {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const paragraphsXml = lines.map((raw) => {
    const trimmed = raw.trim();
    if (!trimmed) return '<w:p/>';
    let styleId = null;
    let content = raw;
    if (trimmed.startsWith('## ')) {
      styleId = 'Heading2';
      content = trimmed.slice(3);
    } else if (trimmed.startsWith('# ')) {
      styleId = 'Heading1';
      content = trimmed.slice(2);
    }
    const pPr = styleId ? `<w:pPr><w:pStyle w:val="${styleId}"/></w:pPr>` : '';
    return `<w:p>${pPr}<w:r><w:t xml:space="preserve">${escapeXml(content)}</w:t></w:r></w:p>`;
  }).join('');

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
  </w:style>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

  const enc = new TextEncoder();
  return buildZipBlob([
    { name: '[Content_Types].xml', bytes: enc.encode(contentTypes) },
    { name: '_rels/.rels', bytes: enc.encode(rels) },
    { name: 'word/_rels/document.xml.rels', bytes: enc.encode(docRels) },
    { name: 'word/styles.xml', bytes: enc.encode(stylesXml) },
    { name: 'word/document.xml', bytes: enc.encode(documentXml) },
  ]);
}

function loadMammoth() {
  if (window.mammoth) return Promise.resolve(window.mammoth);
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js';
    s.async = true;
    s.onload = () => resolve(window.mammoth || null);
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  });
}

/** Pure-JS fallback ZIP entry reader for word/document.xml using DecompressionStream. */
async function fallbackExtractDocxXml(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  // Locate Central Directory via End of Central Directory record
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) throw new Error('Invalid DOCX archive.');

  const cdOffset = view.getUint32(eocdPos + 16, true);
  const totalEntries = view.getUint16(eocdPos + 10, true);
  const dec = new TextDecoder();

  let pos = cdOffset;
  for (let n = 0; n < totalEntries; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const compMethod = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const fileName = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

    if (fileName === 'word/document.xml') {
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const compressed = bytes.subarray(dataStart, dataStart + compSize);

      if (compMethod === 0) return dec.decode(compressed);
      if (compMethod === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(compressed);
        writer.close();
        const out = await new Response(ds.readable).arrayBuffer();
        return dec.decode(out);
      }
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('Could not read word/document.xml from DOCX.');
}

/** Extract structured blocks & plain text from a .docx File. */
export async function parseDocxFile(file) {
  const buf = await file.arrayBuffer();
  const mammoth = await loadMammoth();

  if (mammoth) {
    const htmlRes = await mammoth.convertToHtml({ arrayBuffer: buf });
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlRes.value, 'text/html');
    const blocks = [];
    for (const el of doc.body.children) {
      const tag = el.tagName.toLowerCase();
      const text = (el.textContent || '').trim();
      if (!text) continue;
      if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
        blocks.push({ kind: tag, text });
      } else if (tag === 'ul' || tag === 'ol') {
        Array.from(el.querySelectorAll('li')).forEach((li, idx) => {
          blocks.push({ kind: 'p', text: `${tag === 'ol' ? `${idx + 1}.` : '•'} ${li.textContent.trim()}` });
        });
      } else if (tag === 'table') {
        Array.from(el.querySelectorAll('tr')).forEach((tr) => {
          const cells = Array.from(tr.querySelectorAll('th,td')).map((c) => c.textContent.trim());
          blocks.push({ kind: 'p', text: cells.join('  |  ') });
        });
      } else {
        blocks.push({ kind: 'p', text });
      }
    }
    const plainText = blocks.map((b) => (b.kind.startsWith('h') ? `# ${b.text}` : b.text)).join('\n\n');
    return { html: htmlRes.value, blocks, plainText };
  }

  // Offline / no-CDN fallback
  const xmlStr = await fallbackExtractDocxXml(buf);
  const xmlDoc = new DOMParser().parseFromString(xmlStr, 'application/xml');
  const pNodes = Array.from(xmlDoc.getElementsByTagName('w:p'));
  const blocks = [];
  for (const p of pNodes) {
    const tNodes = Array.from(p.getElementsByTagName('w:t'));
    const text = tNodes.map((t) => t.textContent).join('').trim();
    if (!text) continue;
    const styleEl = p.getElementsByTagName('w:pStyle')[0];
    const styleVal = styleEl?.getAttribute('w:val') || '';
    const kind = /Heading1/i.test(styleVal) ? 'h1' : /Heading2/i.test(styleVal) ? 'h2' : 'p';
    blocks.push({ kind, text });
  }
  const plainText = blocks.map((b) => (b.kind.startsWith('h') ? `# ${b.text}` : b.text)).join('\n\n');
  const html = blocks.map((b) => `<${b.kind}>${escapeXml(b.text)}</${b.kind}>`).join('\n');
  return { html, blocks, plainText };
}

/** Render structured blocks or plain text into a paginated A4 PDF Blob. */
export async function blocksToPdfBlob(blocksOrText) {
  if (!window.PDFLib) throw new Error('pdf-lib is unavailable.');
  const { PDFDocument, StandardFonts } = window.PDFLib;
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageW = 595.28;
  const pageH = 841.89;
  const margin = 50;
  const maxWidth = pageW - margin * 2;

  const blocks = Array.isArray(blocksOrText)
    ? blocksOrText
    : String(blocksOrText || '')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => {
          const t = line.trim();
          if (t.startsWith('## ')) return { kind: 'h2', text: t.slice(3) };
          if (t.startsWith('# ')) return { kind: 'h1', text: t.slice(2) };
          return { kind: 'p', text: line };
        });

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin;

  for (const block of blocks) {
    const isH1 = block.kind === 'h1';
    const isH2 = block.kind === 'h2';
    const isH3 = block.kind === 'h3';
    const font = isH1 || isH2 || isH3 ? fontBold : fontRegular;
    const size = isH1 ? 18 : isH2 ? 14 : isH3 ? 12.5 : 11;
    const lineHeight = size * 1.4;
    const safeText = sanitizeWinAnsi(block.text || '');

    if (!safeText.trim()) {
      y -= lineHeight * 0.6;
      continue;
    }

    if (isH1 || isH2) y -= 4;
    const words = safeText.split(/\s+/);
    let cur = '';
    const wrapped = [];
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) <= maxWidth) {
        cur = test;
      } else {
        if (cur) wrapped.push(cur);
        cur = w;
      }
    }
    if (cur) wrapped.push(cur);

    for (const line of wrapped) {
      if (y < margin + lineHeight) {
        page = doc.addPage([pageW, pageH]);
        y = pageH - margin;
      }
      page.drawText(line, { x: margin, y, size, font });
      y -= lineHeight;
    }
    y -= isH1 || isH2 ? 6 : 3;
  }

  return new Blob([await doc.save()], { type: 'application/pdf' });
}
