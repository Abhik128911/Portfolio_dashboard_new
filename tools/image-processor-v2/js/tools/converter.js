import {
  buildZipBlob,
  clearCanvasBuffer,
  encodeCanvas,
  extensionForMime,
  formatBytes,
  intelligentCompress,
  loadImageFromFile,
  registerCleanupHandler,
  stripExtension,
  triggerDownload,
} from '../core/memory-manager.js';
import { blocksToPdfBlob, parseDocxFile, textToDocxBlob } from '../core/docx-engine.js';
import { showElement, showToast } from '../core/ui.js';

let pdfjsPromise = null;
async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.min.mjs')
      .then((mod) => {
        if (mod.GlobalWorkerOptions) {
          mod.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.worker.min.mjs';
        }
        return mod;
      })
      .catch(() => null);
  }
  return pdfjsPromise;
}

const IMAGE_TARGETS = [
  { value: 'auto', label: 'Intelligent Auto-Optimize (Smallest Sharp WebP/JPG)' },
  { value: 'image/png', label: 'PNG — Lossless Image' },
  { value: 'image/jpeg', label: 'JPG — Standard Photo (.jpg)' },
  { value: 'image/jpeg:jpeg', label: 'JPEG — Standard Photo (.jpeg)' },
  { value: 'image/webp', label: 'WebP — Modern Web' },
  { value: 'image/avif', label: 'AVIF — Next-Gen Compression' },
  { value: 'image/gif', label: 'GIF — 256-Color LZW' },
  { value: 'image/bmp', label: 'BMP — Bitmap Raster' },
  { value: 'image/tiff', label: 'TIFF — Print / Archive' },
  { value: 'image/x-icon', label: 'ICO — Multi-Size Favicon (16–256px)' },
  { value: 'image/x-cur', label: 'CUR — Windows Cursor' },
  { value: 'image/x-tga', label: 'TGA — Targa Texture' },
  { value: 'image/x-portable-pixmap', label: 'PPM — Netpbm P6' },
  { value: 'application/postscript', label: 'EPS — Encapsulated PostScript' },
  { value: 'image/svg+xml', label: 'SVG — Vector Container' },
  { value: 'application/pdf', label: 'PDF — Single-Page Document' },
  { value: 'application/zip', label: 'Favicon & App Icon Pack (.zip)' },
  { value: 'text/plain', label: 'Base64 Data URI (.txt)' },
  { value: 'text/html', label: 'Self-Contained HTML (.html)' },
];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur); cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur); rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell !== ''));
}

function csvToObjects(rows) {
  if (rows.length < 2) return rows;
  const headers = rows[0];
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h || `col_${idx + 1}`] = r[idx] ?? ''; });
    return obj;
  });
}

function objectsToCsv(arr) {
  const list = Array.isArray(arr) ? arr : [arr];
  const keys = Array.from(new Set(list.flatMap((o) => (o && typeof o === 'object' ? Object.keys(o) : ['value']))));
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [keys.map(esc).join(',')];
  for (const item of list) {
    if (item && typeof item === 'object') {
      lines.push(keys.map((k) => esc(item[k])).join(','));
    } else {
      lines.push(esc(item));
    }
  }
  return lines.join('\n');
}

function rowsToMarkdownTable(rows) {
  if (!rows.length) return '';
  const esc = (s) => String(s ?? '').replace(/\|/g, '\\|');
  const head = `| ${rows[0].map(esc).join(' | ')} |`;
  const sep = `| ${rows[0].map(() => '---').join(' | ')} |`;
  const body = rows.slice(1).map((r) => `| ${r.map(esc).join(' | ')} |`);
  return [head, sep, ...body].join('\n');
}

function rowsToHtmlTable(rows, title = 'Converted Table') {
  if (!rows.length) return '<p>Empty table</p>';
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const ths = rows[0].map((c) => `<th>${esc(c)}</th>`).join('');
  const trs = rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('\n');
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;padding:2rem}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:8px 12px;text-align:left}th{background:#f1f5f9}</style></head><body><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
}

async function textToPdfBlob(textContent) {
  if (!window.PDFLib) throw new Error('pdf-lib is unavailable.');
  const { PDFDocument, StandardFonts } = window.PDFLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontSize = 11;
  const lineHeight = 15;
  const margin = 48;
  const pageW = 595.28;
  const pageH = 841.89;
  const maxWidth = pageW - margin * 2;

  const lines = [];
  for (const rawLine of textContent.replace(/\r\n/g, '\n').split('\n')) {
    if (!rawLine) { lines.push(''); continue; }
    const words = rawLine.split(' ');
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
        cur = test;
      } else {
        if (cur) lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
  }

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin;
  for (const line of lines) {
    if (y < margin + lineHeight) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
    }
    if (line) {
      page.drawText(line, { x: margin, y, size: fontSize, font });
    }
    y -= lineHeight;
  }

  return new Blob([await doc.save()], { type: 'application/pdf' });
}

export function initUniversalConverter() {
  const dropzone = document.getElementById('conv-dropzone');
  const fileInput = document.getElementById('conv-file-input');
  const browseBtn = document.getElementById('conv-browse-btn');
  const base64Btn = document.getElementById('conv-base64-btn');
  const writeDocBtn = document.getElementById('conv-write-btn');
  const workspace = document.getElementById('conv-workspace');
  const fileTitle = document.getElementById('conv-file-title');
  const fileMeta = document.getElementById('conv-file-meta');
  const previewCanvas = document.getElementById('conv-preview-canvas');
  const textPreview = document.getElementById('conv-text-preview');
  const targetSelect = document.getElementById('conv-target-select');
  const qualityWrap = document.getElementById('conv-quality-wrap');
  const qualityRange = document.getElementById('conv-quality-range');
  const qualityVal = document.getElementById('conv-quality-val');
  const runBtn = document.getElementById('conv-run-btn');
  const copyBase64Btn = document.getElementById('conv-copy-b64-btn');
  const clearBtn = document.getElementById('conv-clear-btn');
  const resultBox = document.getElementById('conv-result-box');
  const resultInfo = document.getElementById('conv-result-info');
  const downloadBtn = document.getElementById('conv-download-btn');

  let currentSource = null; // { kind: 'image'|'pdf'|'text'|'json'|'csv'|'html', name, size, canvas?, text?, file? }
  let outBlob = null;
  let outName = '';

  browseBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) loadAnyFile(e.target.files[0]);
    fileInput.value = '';
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer?.files?.[0]) loadAnyFile(e.dataTransfer.files[0]);
  });

  base64Btn.addEventListener('click', async () => {
    const pasted = prompt('Paste a Base64 string or data:image/... URI:');
    if (!pasted || !pasted.trim()) return;
    const blob = new Blob([pasted.trim()], { type: 'text/plain' });
    const file = new File([blob], 'pasted-base64.txt', { type: 'text/plain' });
    await loadAnyFile(file);
  });

  writeDocBtn?.addEventListener('click', async () => {
    const text = prompt('Paste or type text / Markdown (# Heading) to convert to Word (.docx) or PDF:');
    if (!text || !text.trim()) return;
    const blob = new Blob([text], { type: 'text/plain' });
    const file = new File([blob], 'custom-document.txt', { type: 'text/plain' });
    await loadAnyFile(file);
  });

  qualityRange.addEventListener('input', () => {
    qualityVal.textContent = `${qualityRange.value}%`;
  });

  targetSelect.addEventListener('change', () => {
    const val = targetSelect.value;
    qualityWrap.hidden = !['auto', 'image/jpeg', 'image/jpeg:jpeg', 'image/webp', 'image/avif'].includes(val);
  });

  function populateTargets(options) {
    targetSelect.innerHTML = '';
    for (const opt of options) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      targetSelect.appendChild(o);
    }
    targetSelect.dispatchEvent(new Event('change'));
  }

  async function loadAnyFile(file) {
    const name = file.name || 'file';
    const lower = name.toLowerCase();
    outBlob = null;
    resultBox.hidden = true;

    try {
      const isTxtImage = (lower.endsWith('.txt') || lower.endsWith('.b64')) && (await file.slice(0, 64).text()).trim().startsWith('data:image/');
      const isImage = file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|avif|gif|bmp|svg|ico|cur|tiff?|heic|heif|tga|ppm|pgm)$/i.test(lower) ||
        isTxtImage;

      if (isImage) {
        const img = await loadImageFromFile(file);
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        previewCanvas.width = w;
        previewCanvas.height = h;
        previewCanvas.getContext('2d').drawImage(img, 0, 0, w, h);

        previewCanvas.hidden = false;
        textPreview.hidden = true;
        copyBase64Btn.hidden = false;

        currentSource = { kind: 'image', name, size: file.size, canvas: previewCanvas };
        fileMeta.textContent = `Image · ${w} × ${h} px · ${formatBytes(file.size)}`;
        populateTargets(IMAGE_TARGETS);
      } else if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
        previewCanvas.hidden = true;
        textPreview.hidden = false;
        copyBase64Btn.hidden = true;
        textPreview.textContent = `PDF Document: ${name} (${formatBytes(file.size)})\nReady to extract pages as Images, Word (.docx), or Text.`;
        currentSource = { kind: 'pdf', name, size: file.size, file };
        fileMeta.textContent = `PDF · ${formatBytes(file.size)}`;
        populateTargets([
          { value: 'pdf-text:docx', label: 'Convert PDF → Word Document (.docx)' },
          { value: 'pdf-text:txt', label: 'Extract Text → Plain Text (.txt)' },
          { value: 'pdf-text:md', label: 'Extract Text → Markdown (.md)' },
          { value: 'pdf-zip:image/png', label: 'All Pages → PNG Images (ZIP)' },
          { value: 'pdf-zip:image/jpeg', label: 'All Pages → JPG Images (ZIP)' },
          { value: 'pdf-zip:image/webp', label: 'All Pages → WebP Images (ZIP)' },
          { value: 'pdf-zip:image/bmp', label: 'All Pages → BMP Images (ZIP)' },
          { value: 'pdf-zip:image/tiff', label: 'All Pages → TIFF Images (ZIP)' },
        ]);
      } else if (
        lower.endsWith('.docx') ||
        file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ) {
        const parsed = await parseDocxFile(file);
        previewCanvas.hidden = true;
        textPreview.hidden = false;
        copyBase64Btn.hidden = true;
        textPreview.textContent = parsed.plainText.slice(0, 1400) + (parsed.plainText.length > 1400 ? '\n…(truncated preview)' : '');
        currentSource = { kind: 'docx', name, size: file.size, blocks: parsed.blocks, text: parsed.plainText, html: parsed.html };
        fileMeta.textContent = `Word DOCX · ${parsed.blocks.length} block(s) · ${formatBytes(file.size)}`;
        populateTargets([
          { value: 'docx:pdf', label: 'Word → PDF Document (.pdf)' },
          { value: 'docx:txt', label: 'Word → Plain Text (.txt)' },
          { value: 'docx:md', label: 'Word → Markdown (.md)' },
          { value: 'docx:html', label: 'Word → Web Page (.html)' },
        ]);
      } else {
        const text = await file.text();
        previewCanvas.hidden = true;
        textPreview.hidden = false;
        copyBase64Btn.hidden = true;
        textPreview.textContent = text.slice(0, 1200) + (text.length > 1200 ? '\n…(truncated preview)' : '');

        let kind = 'text';
        if (lower.endsWith('.json')) kind = 'json';
        else if (lower.endsWith('.csv')) kind = 'csv';
        else if (lower.endsWith('.html') || lower.endsWith('.htm')) kind = 'html';

        currentSource = { kind, name, size: file.size, text };
        fileMeta.textContent = `${kind.toUpperCase()} · ${formatBytes(file.size)}`;

        if (kind === 'json') {
          populateTargets([
            { value: 'data:csv', label: 'CSV Spreadsheet (.csv)' },
            { value: 'data:docx', label: 'Word Document (.docx)' },
            { value: 'data:pdf', label: 'Formatted PDF (.pdf)' },
            { value: 'data:md', label: 'Markdown Table (.md)' },
            { value: 'data:html', label: 'HTML Table (.html)' },
            { value: 'data:txt', label: 'Pretty Text (.txt)' },
          ]);
        } else if (kind === 'csv') {
          populateTargets([
            { value: 'data:json', label: 'JSON Array (.json)' },
            { value: 'data:docx', label: 'Word Document (.docx)' },
            { value: 'data:pdf', label: 'Formatted PDF (.pdf)' },
            { value: 'data:md', label: 'Markdown Table (.md)' },
            { value: 'data:html', label: 'HTML Table (.html)' },
          ]);
        } else {
          populateTargets([
            { value: 'data:docx', label: 'Word Document (.docx)' },
            { value: 'data:pdf', label: 'PDF Document (.pdf)' },
            { value: 'data:html', label: 'HTML Page (.html)' },
            { value: 'data:txt', label: 'Plain Text (.txt)' },
            { value: 'data:b64', label: 'Base64 Encoded (.txt)' },
          ]);
        }
      }

      fileTitle.textContent = name;
      dropzone.hidden = true;
      showElement(workspace);
      showToast('File loaded into Universal Converter.', 'success');
    } catch (err) {
      showToast(err.message || 'Could not decode file.', 'error');
    }
  }

  runBtn.addEventListener('click', async () => {
    if (!currentSource) return;
    runBtn.disabled = true;
    runBtn.textContent = 'Converting…';

    try {
      const target = targetSelect.value;
      const base = stripExtension(currentSource.name);

      if (currentSource.kind === 'image') {
        const q = Number(qualityRange.value) / 100;
        if (target === 'auto') {
          const res = await intelligentCompress(currentSource.canvas, { preferredMime: 'auto', quality: q });
          outBlob = res.blob;
          outName = `${base}-optimized.${extensionForMime(res.mime)}`;
        } else {
          outBlob = await encodeCanvas(currentSource.canvas, target, q);
          const ext = target === 'application/zip' ? 'zip' : extensionForMime(target);
          outName = target === 'application/zip' ? `${base}-favicon-pack.zip` : `${base}.${ext}`;
        }
      } else if (currentSource.kind === 'docx') {
        if (target === 'docx:pdf') {
          outBlob = await blocksToPdfBlob(currentSource.blocks);
          outName = `${base}.pdf`;
        } else if (target === 'docx:md') {
          outBlob = new Blob([currentSource.text], { type: 'text/markdown;charset=utf-8' });
          outName = `${base}.md`;
        } else if (target === 'docx:html') {
          const htmlDoc = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${base}</title><style>body{font-family:system-ui,sans-serif;max-width:72ch;margin:2rem auto;padding:0 1rem;line-height:1.6}</style></head><body>${currentSource.html}</body></html>`;
          outBlob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
          outName = `${base}.html`;
        } else {
          const plain = currentSource.blocks.map((b) => b.text).join('\n\n');
          outBlob = new Blob([plain], { type: 'text/plain;charset=utf-8' });
          outName = `${base}.txt`;
        }
      } else if (currentSource.kind === 'pdf') {
        const pdfjs = await getPdfJs();
        if (!pdfjs) throw new Error('pdf.js worker requires network connectivity.');
        const bytes = new Uint8Array(await currentSource.file.arrayBuffer());
        const doc = await pdfjs.getDocument({ data: bytes }).promise;

        if (target.startsWith('pdf-text:')) {
          const fmt = target.split(':')[1];
          const chunks = [];
          for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const tc = await page.getTextContent();
            const text = tc.items.map((it) => it.str).join(' ');
            if (fmt === 'md') chunks.push(`## Page ${i}\n\n${text}`);
            else if (fmt === 'docx') chunks.push(`# Page ${i}\n${text}`);
            else chunks.push(`--- Page ${i} ---\n${text}`);
          }
          const combined = chunks.join('\n\n');
          if (fmt === 'docx') {
            outBlob = textToDocxBlob(combined, base);
            outName = `${base}.docx`;
          } else {
            outBlob = new Blob([combined], { type: 'text/plain;charset=utf-8' });
            outName = `${base}.${fmt}`;
          }
        } else {
          const mime = target.split(':')[1];
          const ext = extensionForMime(mime);
          const entries = [];
          for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const vp = page.getViewport({ scale: 2 });
            const c = document.createElement('canvas');
            c.width = vp.width;
            c.height = vp.height;
            await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
            const imgBlob = await encodeCanvas(c, mime, 0.9);
            clearCanvasBuffer(c);
            entries.push({ name: `${base}-page-${i}.${ext}`, bytes: new Uint8Array(await imgBlob.arrayBuffer()) });
          }
          outBlob = buildZipBlob(entries);
          outName = `${base}-${ext}-pages.zip`;
        }
      } else {
        const txt = currentSource.text;
        if (target === 'data:docx') {
          const plain = currentSource.kind === 'html'
            ? txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            : txt;
          outBlob = textToDocxBlob(plain, base);
          outName = `${base}.docx`;
        } else if (target === 'data:pdf') {
          const formatted = currentSource.kind === 'html'
            ? txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            : txt;
          outBlob = await blocksToPdfBlob(formatted);
          outName = `${base}.pdf`;
        } else if (target === 'data:csv') {
          const parsed = JSON.parse(txt);
          outBlob = new Blob([objectsToCsv(parsed)], { type: 'text/csv;charset=utf-8' });
          outName = `${base}.csv`;
        } else if (target === 'data:json') {
          const rows = parseCsv(txt);
          outBlob = new Blob([JSON.stringify(csvToObjects(rows), null, 2)], { type: 'application/json' });
          outName = `${base}.json`;
        } else if (target === 'data:md') {
          const rows = currentSource.kind === 'csv'
            ? parseCsv(txt)
            : parseCsv(objectsToCsv(JSON.parse(txt)));
          outBlob = new Blob([rowsToMarkdownTable(rows)], { type: 'text/markdown;charset=utf-8' });
          outName = `${base}.md`;
        } else if (target === 'data:html') {
          if (currentSource.kind === 'csv' || currentSource.kind === 'json') {
            const rows = currentSource.kind === 'csv'
              ? parseCsv(txt)
              : parseCsv(objectsToCsv(JSON.parse(txt)));
            outBlob = new Blob([rowsToHtmlTable(rows, base)], { type: 'text/html;charset=utf-8' });
          } else {
            const esc = txt.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
            outBlob = new Blob([`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${base}</title></head><body><pre style="font-family:system-ui,sans-serif;white-space:pre-wrap;max-width:75ch;margin:2rem auto">${esc}</pre></body></html>`], { type: 'text/html;charset=utf-8' });
          }
          outName = `${base}.html`;
        } else if (target === 'data:b64') {
          const b64 = btoa(unescape(encodeURIComponent(txt)));
          outBlob = new Blob([b64], { type: 'text/plain;charset=utf-8' });
          outName = `${base}-base64.txt`;
        } else {
          const plain = currentSource.kind === 'html'
            ? txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            : txt;
          outBlob = new Blob([plain], { type: 'text/plain;charset=utf-8' });
          outName = `${base}.txt`;
        }
      }

      resultInfo.textContent = `${outName} · ${formatBytes(outBlob.size)}`;
      showElement(resultBox);
      triggerDownload(outBlob, outName);
      showToast(`Downloading ${outName}…`, 'success');
    } catch (err) {
      showToast(err.message || 'Conversion failed.', 'error');
    } finally {
      runBtn.disabled = false;
      runBtn.textContent = 'Convert & Download';
    }
  });

  copyBase64Btn.addEventListener('click', async () => {
    if (currentSource?.kind !== 'image') return;
    try {
      const dataUrl = currentSource.canvas.toDataURL('image/png');
      await navigator.clipboard.writeText(dataUrl);
      showToast('Copied Base64 Data URL to clipboard!', 'success');
    } catch (_) {
      showToast('Clipboard copy failed; select Base64 Data URI (.txt) export instead.', 'info');
    }
  });

  downloadBtn.addEventListener('click', () => {
    if (outBlob) triggerDownload(outBlob, outName);
  });

  function clearConverter() {
    clearCanvasBuffer(previewCanvas);
    textPreview.textContent = '';
    currentSource = null;
    outBlob = null;
    outName = '';
    fileInput.value = '';
    resultBox.hidden = true;
    workspace.hidden = true;
    showElement(dropzone);
  }

  clearBtn.addEventListener('click', clearConverter);
  registerCleanupHandler(clearConverter);
}
