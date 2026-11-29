import {
  buildZipBlob,
  canvasToBlob,
  clearCanvasBuffer,
  extensionForMime,
  formatBytes,
  loadImageFromFile,
  registerCleanupHandler,
  stripExtension,
  triggerDownload,
} from '../core/memory-manager.js';
import { initTabGroup, showToast } from '../core/ui.js';

let pdfjsLibPromise = null;
async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.min.mjs')
      .then((mod) => {
        if (mod.GlobalWorkerOptions) {
          mod.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.worker.min.mjs';
        }
        return mod;
      })
      .catch(() => null);
  }
  return pdfjsLibPromise;
}

function requirePdfLib() {
  if (!window.PDFLib) {
    throw new Error('pdf-lib is unavailable (check network connection or reload).');
  }
  return window.PDFLib;
}

/** Convert any image File into PNG Uint8Array bytes so pdf-lib can embed any format. */
async function imageFileToPngBytes(file) {
  const img = await loadImageFromFile(file);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  const blob = await canvasToBlob(c, 'image/png');
  clearCanvasBuffer(c);
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
  };
}

/** Parse page range strings like "1-3, 5, 8-10" into 0-based page index Set. */
function parsePageRange(input, totalPages) {
  const selected = new Set();
  const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= totalPages) selected.add(p - 1);
    } else if (/^(\d+)\s*-\s*(\d+)$/.test(part)) {
      const [, aStr, bStr] = part.match(/^(\d+)\s*-\s*(\d+)$/);
      const start = Math.max(1, Math.min(Number(aStr), Number(bStr)));
      const end = Math.min(totalPages, Math.max(Number(aStr), Number(bStr)));
      for (let p = start; p <= end; p++) selected.add(p - 1);
    }
  }
  return selected;
}

export function initPdfTools() {
  const modeTabs = document.querySelector('.pdf-mode-tabs');
  initTabGroup(
    modeTabs,
    '.subtab-btn',
    (tab) => document.getElementById(`pdf-mode-${tab.dataset.pdfmode}`)
  );

  // ==================== 1. MERGE PDFs & IMAGES ====================
  const mergeInput = document.getElementById('pdf-merge-input');
  const mergeAddBtn = document.getElementById('pdf-merge-add-btn');
  const mergeClearBtn = document.getElementById('pdf-merge-clear-btn');
  const mergeRunBtn = document.getElementById('pdf-merge-run-btn');
  const mergeList = document.getElementById('pdf-merge-list');
  const mergeEmpty = document.getElementById('pdf-merge-empty');

  /** @type {Array<{id: string, file: File, kind: 'pdf'|'image', pageCount: number, bytes: Uint8Array}>} */
  let mergeItems = [];

  mergeAddBtn.addEventListener('click', () => mergeInput.click());
  mergeInput.addEventListener('change', async (e) => {
    if (!e.target.files?.length) return;
    try {
      const { PDFDocument } = requirePdfLib();
      for (const file of e.target.files) {
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const doc = await PDFDocument.load(bytes);
          mergeItems.push({
            id: `${Date.now()}-${Math.random()}`,
            file,
            kind: 'pdf',
            pageCount: doc.getPageCount(),
            bytes,
          });
        } else if (
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|tiff?|heic|heif|tga|ppm|pgm)$/i.test(file.name)
        ) {
          const { bytes } = await imageFileToPngBytes(file);
          mergeItems.push({
            id: `${Date.now()}-${Math.random()}`,
            file,
            kind: 'image',
            pageCount: 1,
            bytes,
          });
        }
      }
      renderMergeList();
    } catch (err) {
      showToast(err.message || 'Failed to read PDF file.', 'error');
    }
    mergeInput.value = '';
  });

  function renderMergeList() {
    const has = mergeItems.length > 0;
    mergeEmpty.hidden = has;
    mergeClearBtn.hidden = !has;
    mergeRunBtn.disabled = mergeItems.length < 1;

    mergeList.innerHTML = '';
    mergeItems.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'pdf-file-item';

      const main = document.createElement('div');
      main.className = 'pdf-item-main';
      const badge = document.createElement('span');
      badge.className = 'meta-chip';
      badge.textContent = item.kind === 'pdf' ? 'PDF' : 'IMG';

      const textWrap = document.createElement('div');
      textWrap.style.minWidth = '0';
      const title = document.createElement('p');
      title.className = 'item-title';
      title.textContent = item.file.name;
      const sub = document.createElement('p');
      sub.className = 'item-sub';
      sub.textContent = `${formatBytes(item.file.size)} · ${item.pageCount} page(s)`;
      textWrap.append(title, sub);
      main.append(badge, textWrap);

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-ghost btn-sm';
      upBtn.textContent = '↑';
      upBtn.disabled = idx === 0;
      upBtn.setAttribute('aria-label', `Move ${item.file.name} up`);
      upBtn.addEventListener('click', () => {
        [mergeItems[idx - 1], mergeItems[idx]] = [mergeItems[idx], mergeItems[idx - 1]];
        renderMergeList();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn btn-ghost btn-sm';
      downBtn.textContent = '↓';
      downBtn.disabled = idx === mergeItems.length - 1;
      downBtn.setAttribute('aria-label', `Move ${item.file.name} down`);
      downBtn.addEventListener('click', () => {
        [mergeItems[idx + 1], mergeItems[idx]] = [mergeItems[idx], mergeItems[idx + 1]];
        renderMergeList();
      });

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-ghost btn-sm';
      rmBtn.textContent = '✕';
      rmBtn.setAttribute('aria-label', `Remove ${item.file.name}`);
      rmBtn.addEventListener('click', () => {
        mergeItems.splice(idx, 1);
        renderMergeList();
      });

      actions.append(upBtn, downBtn, rmBtn);
      li.append(main, actions);
      mergeList.appendChild(li);
    });
  }

  mergeRunBtn.addEventListener('click', async () => {
    if (mergeItems.length === 0) return;
    mergeRunBtn.disabled = true;
    mergeRunBtn.textContent = 'Merging…';
    try {
      const { PDFDocument } = requirePdfLib();
      const mergedPdf = await PDFDocument.create();

      for (const item of mergeItems) {
        if (item.kind === 'pdf') {
          const src = await PDFDocument.load(item.bytes);
          const pages = await mergedPdf.copyPages(src, src.getPageIndices());
          pages.forEach((p) => mergedPdf.addPage(p));
        } else {
          const img = await mergedPdf.embedPng(item.bytes);
          const page = mergedPdf.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }
      }

      const outBytes = await mergedPdf.save();
      const blob = new Blob([outBytes], { type: 'application/pdf' });
      triggerDownload(blob, 'pixelvault-merged.pdf');
      showToast(`Merged into PDF (${mergedPdf.getPageCount()} pages).`, 'success');
    } catch (err) {
      showToast(err.message || 'Merge failed.', 'error');
    } finally {
      mergeRunBtn.disabled = false;
      mergeRunBtn.textContent = 'Merge & Download PDF';
    }
  });

  mergeClearBtn.addEventListener('click', () => {
    mergeItems = [];
    renderMergeList();
  });

  // ==================== 2. SPLIT / EXTRACT PDF ====================
  const splitInput = document.getElementById('pdf-split-input');
  const splitAddBtn = document.getElementById('pdf-split-add-btn');
  const splitFilenameChip = document.getElementById('pdf-split-filename');
  const splitClearBtn = document.getElementById('pdf-split-clear-btn');
  const splitControls = document.getElementById('pdf-split-controls');
  const splitActionSelect = document.getElementById('pdf-split-action');
  const rangeField = document.getElementById('pdf-range-field');
  const rangeInput = document.getElementById('pdf-page-range');
  const everyNField = document.getElementById('pdf-every-n-field');
  const everyNInput = document.getElementById('pdf-every-n');
  const selectAllBtn = document.getElementById('pdf-select-all-btn');
  const selectNoneBtn = document.getElementById('pdf-select-none-btn');
  const splitRunBtn = document.getElementById('pdf-split-run-btn');
  const pagesGrid = document.getElementById('pdf-pages-grid');

  let splitState = null; // { name, bytes, pageCount, selected: Set<number>, rotations: number[] }

  splitAddBtn.addEventListener('click', () => splitInput.click());
  splitInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    splitInput.value = '';
    if (!file) return;
    try {
      const { PDFDocument } = requirePdfLib();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await PDFDocument.load(bytes);
      const count = doc.getPageCount();

      splitState = {
        name: file.name,
        bytes,
        pageCount: count,
        selected: new Set(Array.from({ length: count }, (_, i) => i)),
        rotations: new Array(count).fill(0),
      };

      splitFilenameChip.textContent = `${file.name} (${count} pages)`;
      splitFilenameChip.hidden = false;
      splitClearBtn.hidden = false;
      splitControls.hidden = false;
      syncRangeInputFromSelection();
      await renderSplitGrid();
    } catch (err) {
      showToast(err.message || 'Could not open PDF.', 'error');
    }
  });

  splitActionSelect.addEventListener('change', () => {
    const isEveryN = splitActionSelect.value === 'split-every';
    rangeField.hidden = isEveryN;
    everyNField.hidden = !isEveryN;
  });

  rangeInput.addEventListener('input', () => {
    if (!splitState) return;
    splitState.selected = parsePageRange(rangeInput.value, splitState.pageCount);
    updateSplitCardClasses();
  });

  selectAllBtn.addEventListener('click', () => {
    if (!splitState) return;
    splitState.selected = new Set(Array.from({ length: splitState.pageCount }, (_, i) => i));
    syncRangeInputFromSelection();
    updateSplitCardClasses();
  });

  selectNoneBtn.addEventListener('click', () => {
    if (!splitState) return;
    splitState.selected.clear();
    syncRangeInputFromSelection();
    updateSplitCardClasses();
  });

  function syncRangeInputFromSelection() {
    if (!splitState) return;
    const nums = Array.from(splitState.selected).sort((a, b) => a - b).map((n) => n + 1);
    rangeInput.value = nums.join(', ');
  }

  function updateSplitCardClasses() {
    if (!splitState) return;
    pagesGrid.querySelectorAll('.pdf-page-card').forEach((card) => {
      const idx = Number(card.dataset.pageIndex);
      card.classList.toggle('selected', splitState.selected.has(idx));
    });
  }

  async function renderSplitGrid() {
    pagesGrid.innerHTML = '';
    if (!splitState) return;
    const pdfjs = await getPdfJs();
    let pdfJsDoc = null;
    if (pdfjs) {
      try {
        pdfJsDoc = await pdfjs.getDocument({ data: splitState.bytes.slice() }).promise;
      } catch (_) {
        pdfJsDoc = null;
      }
    }

    for (let i = 0; i < splitState.pageCount; i++) {
      const card = document.createElement('div');
      card.className = `pdf-page-card ${splitState.selected.has(i) ? 'selected' : ''}`;
      card.dataset.pageIndex = String(i);

      if (pdfJsDoc) {
        const page = await pdfJsDoc.getPage(i + 1);
        const vp = page.getViewport({ scale: 0.38 });
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.className = 'pdf-page-visual';
        thumbCanvas.width = vp.width;
        thumbCanvas.height = vp.height;
        await page.render({ canvasContext: thumbCanvas.getContext('2d'), viewport: vp }).promise;
        thumbCanvas.addEventListener('click', () => toggleSplitPage(i));
        card.appendChild(thumbCanvas);
      } else {
        const fallbackBox = document.createElement('div');
        fallbackBox.className = 'pdf-page-visual';
        fallbackBox.style.cssText = 'aspect-ratio: 3/4; display: grid; place-items: center; background: var(--surface); border-radius: 6px; font-weight: 700; cursor: pointer;';
        fallbackBox.textContent = `Page ${i + 1}`;
        fallbackBox.addEventListener('click', () => toggleSplitPage(i));
        card.appendChild(fallbackBox);
      }

      const foot = document.createElement('div');
      foot.className = 'pdf-page-foot';
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'btn btn-ghost btn-sm';
      label.textContent = `Pg ${i + 1}`;
      label.addEventListener('click', () => toggleSplitPage(i));

      const rotBtn = document.createElement('button');
      rotBtn.type = 'button';
      rotBtn.className = 'btn btn-ghost btn-sm';
      rotBtn.textContent = '↻';
      rotBtn.title = `Rotate page ${i + 1}`;
      rotBtn.addEventListener('click', () => {
        splitState.rotations[i] = (splitState.rotations[i] + 90) % 360;
        const visual = card.querySelector('.pdf-page-visual');
        if (visual) visual.style.transform = `rotate(${splitState.rotations[i]}deg)`;
      });

      foot.append(label, rotBtn);
      card.appendChild(foot);
      pagesGrid.appendChild(card);
    }
  }

  function toggleSplitPage(idx) {
    if (!splitState) return;
    if (splitState.selected.has(idx)) splitState.selected.delete(idx);
    else splitState.selected.add(idx);
    syncRangeInputFromSelection();
    updateSplitCardClasses();
  }

  splitRunBtn.addEventListener('click', async () => {
    if (!splitState) return;
    splitRunBtn.disabled = true;
    splitRunBtn.textContent = 'Processing…';

    try {
      const { PDFDocument, degrees } = requirePdfLib();
      const srcDoc = await PDFDocument.load(splitState.bytes);
      const action = splitActionSelect.value;
      const baseName = stripExtension(splitState.name);
      const selectedIndices = Array.from(splitState.selected).sort((a, b) => a - b);

      if (action === 'extract-one' || action === 'remove-selected') {
        const targetIndices = action === 'extract-one'
          ? selectedIndices
          : Array.from({ length: splitState.pageCount }, (_, i) => i).filter((i) => !splitState.selected.has(i));

        if (targetIndices.length === 0) {
          throw new Error('No pages left to export.');
        }

        const outDoc = await PDFDocument.create();
        const copied = await outDoc.copyPages(srcDoc, targetIndices);
        copied.forEach((page, idx) => {
          const rot = splitState.rotations[targetIndices[idx]] || 0;
          if (rot) page.setRotation(degrees((page.getRotation().angle + rot) % 360));
          outDoc.addPage(page);
        });
        const outBytes = await outDoc.save();
        triggerDownload(new Blob([outBytes], { type: 'application/pdf' }), `${baseName}-${action}.pdf`);
        showToast(`Created PDF with ${targetIndices.length} page(s).`, 'success');
      } else if (action === 'split-each') {
        if (selectedIndices.length === 0) throw new Error('Select at least one page.');
        const entries = [];
        for (const pIdx of selectedIndices) {
          const single = await PDFDocument.create();
          const [page] = await single.copyPages(srcDoc, [pIdx]);
          const rot = splitState.rotations[pIdx] || 0;
          if (rot) page.setRotation(degrees((page.getRotation().angle + rot) % 360));
          single.addPage(page);
          entries.push({
            name: `${baseName}-page-${pIdx + 1}.pdf`,
            bytes: await single.save(),
          });
        }
        triggerDownload(buildZipBlob(entries), `${baseName}-split-pages.zip`);
        showToast(`Split into ${entries.length} PDFs (ZIP).`, 'success');
      } else if (action === 'split-every') {
        const chunk = Math.max(1, Number(everyNInput.value) || 1);
        const entries = [];
        for (let start = 0; start < splitState.pageCount; start += chunk) {
          const end = Math.min(splitState.pageCount, start + chunk);
          const idxs = Array.from({ length: end - start }, (_, k) => start + k);
          const partDoc = await PDFDocument.create();
          const copied = await partDoc.copyPages(srcDoc, idxs);
          copied.forEach((p, k) => {
            const rot = splitState.rotations[idxs[k]] || 0;
            if (rot) p.setRotation(degrees((p.getRotation().angle + rot) % 360));
            partDoc.addPage(p);
          });
          entries.push({
            name: `${baseName}-pages-${start + 1}-${end}.pdf`,
            bytes: await partDoc.save(),
          });
        }
        triggerDownload(buildZipBlob(entries), `${baseName}-chunks.zip`);
        showToast(`Split into ${entries.length} PDF chunk(s) (ZIP).`, 'success');
      }
    } catch (err) {
      showToast(err.message || 'PDF split failed.', 'error');
    } finally {
      splitRunBtn.disabled = false;
      splitRunBtn.textContent = 'Process PDF';
    }
  });

  function clearSplit() {
    splitState = null;
    pagesGrid.innerHTML = '';
    splitFilenameChip.hidden = true;
    splitClearBtn.hidden = true;
    splitControls.hidden = true;
  }
  splitClearBtn.addEventListener('click', clearSplit);

  // ==================== 3. IMAGES -> PDF ====================
  const img2pdfInput = document.getElementById('img2pdf-input');
  const img2pdfAddBtn = document.getElementById('img2pdf-add-btn');
  const img2pdfSizeSelect = document.getElementById('img2pdf-pagesize');
  const img2pdfMarginSelect = document.getElementById('img2pdf-margin');
  const img2pdfRunBtn = document.getElementById('img2pdf-run-btn');
  const img2pdfList = document.getElementById('img2pdf-list');
  const img2pdfEmpty = document.getElementById('img2pdf-empty');

  let img2pdfFiles = [];

  img2pdfAddBtn.addEventListener('click', () => img2pdfInput.click());
  img2pdfInput.addEventListener('change', (e) => {
    const valid = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    img2pdfFiles.push(...valid);
    img2pdfInput.value = '';
    renderImg2PdfList();
  });

  function renderImg2PdfList() {
    const has = img2pdfFiles.length > 0;
    img2pdfEmpty.hidden = has;
    img2pdfRunBtn.disabled = !has;
    img2pdfList.innerHTML = '';

    img2pdfFiles.forEach((file, idx) => {
      const li = document.createElement('li');
      li.className = 'pdf-file-item';
      const main = document.createElement('div');
      main.className = 'pdf-item-main';
      const title = document.createElement('p');
      title.className = 'item-title';
      title.textContent = `${idx + 1}. ${file.name} (${formatBytes(file.size)})`;
      main.appendChild(title);

      const actions = document.createElement('div');
      actions.className = 'item-actions';
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-ghost btn-sm';
      upBtn.textContent = '↑';
      upBtn.disabled = idx === 0;
      upBtn.addEventListener('click', () => {
        [img2pdfFiles[idx - 1], img2pdfFiles[idx]] = [img2pdfFiles[idx], img2pdfFiles[idx - 1]];
        renderImg2PdfList();
      });
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-ghost btn-sm';
      rmBtn.textContent = '✕';
      rmBtn.addEventListener('click', () => {
        img2pdfFiles.splice(idx, 1);
        renderImg2PdfList();
      });
      actions.append(upBtn, rmBtn);
      li.append(main, actions);
      img2pdfList.appendChild(li);
    });
  }

  img2pdfRunBtn.addEventListener('click', async () => {
    if (img2pdfFiles.length === 0) return;
    img2pdfRunBtn.disabled = true;
    img2pdfRunBtn.textContent = 'Creating PDF…';
    try {
      const { PDFDocument } = requirePdfLib();
      const doc = await PDFDocument.create();
      const pageSizeMode = img2pdfSizeSelect.value;
      const margin = Number(img2pdfMarginSelect.value) || 0;

      for (const file of img2pdfFiles) {
        const { bytes, width, height } = await imageFileToPngBytes(file);
        const embedded = await doc.embedPng(bytes);

        let pageW = width + margin * 2;
        let pageH = height + margin * 2;
        if (pageSizeMode === 'a4') {
          pageW = width > height ? 841.89 : 595.28;
          pageH = width > height ? 595.28 : 841.89;
        } else if (pageSizeMode === 'letter') {
          pageW = width > height ? 792 : 612;
          pageH = width > height ? 612 : 792;
        }

        const page = doc.addPage([pageW, pageH]);
        const availW = Math.max(10, pageW - margin * 2);
        const availH = Math.max(10, pageH - margin * 2);
        const scale = Math.min(availW / width, availH / height);
        const drawW = width * scale;
        const drawH = height * scale;
        page.drawImage(embedded, {
          x: (pageW - drawW) / 2,
          y: (pageH - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }

      const outBytes = await doc.save();
      triggerDownload(new Blob([outBytes], { type: 'application/pdf' }), 'pixelvault-images.pdf');
      showToast(`Created ${img2pdfFiles.length}-page PDF!`, 'success');
    } catch (err) {
      showToast(err.message || 'Could not create PDF.', 'error');
    } finally {
      img2pdfRunBtn.disabled = false;
      img2pdfRunBtn.textContent = 'Create PDF';
    }
  });

  // ==================== 4. PDF -> IMAGES ====================
  const pdf2imgInput = document.getElementById('pdf2img-input');
  const pdf2imgAddBtn = document.getElementById('pdf2img-add-btn');
  const pdf2imgFmtSelect = document.getElementById('pdf2img-format');
  const pdf2imgScaleSelect = document.getElementById('pdf2img-scale');
  const pdf2imgZipBtn = document.getElementById('pdf2img-zip-btn');
  const pdf2imgGrid = document.getElementById('pdf2img-grid');
  const pdf2imgEmpty = document.getElementById('pdf2img-empty');

  let renderedPages = []; // [{ name, blob }]

  pdf2imgAddBtn.addEventListener('click', () => pdf2imgInput.click());
  pdf2imgInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    pdf2imgInput.value = '';
    if (!file) return;

    const pdfjs = await getPdfJs();
    if (!pdfjs) {
      showToast('PDF page renderer requires internet access for pdf.js worker.', 'error');
      return;
    }

    pdf2imgAddBtn.disabled = true;
    pdf2imgAddBtn.textContent = 'Rendering…';
    renderedPages = [];
    pdf2imgGrid.innerHTML = '';
    pdf2imgEmpty.hidden = true;

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await pdfjs.getDocument({ data: bytes }).promise;
      const mime = pdf2imgFmtSelect.value;
      const ext = extensionForMime(mime);
      const scale = Number(pdf2imgScaleSelect.value) || 2;
      const baseName = stripExtension(file.name);

      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = vp.width;
        c.height = vp.height;
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;

        const blob = await canvasToBlob(c, mime, 0.92);
        const pageName = `${baseName}-page-${i}.${ext}`;
        renderedPages.push({ name: pageName, blob });

        const card = document.createElement('div');
        card.className = 'pdf-page-card';
        card.appendChild(c);

        const foot = document.createElement('div');
        foot.className = 'pdf-page-foot';
        const span = document.createElement('span');
        span.textContent = `Page ${i}`;
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'btn btn-secondary btn-sm';
        dlBtn.textContent = 'Save';
        dlBtn.addEventListener('click', () => triggerDownload(blob, pageName));
        foot.append(span, dlBtn);
        card.appendChild(foot);
        pdf2imgGrid.appendChild(card);
      }

      pdf2imgZipBtn.hidden = renderedPages.length === 0;
      showToast(`Rendered ${doc.numPages} page(s) to ${ext.toUpperCase()}.`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to render PDF pages.', 'error');
    } finally {
      pdf2imgAddBtn.disabled = false;
      pdf2imgAddBtn.textContent = 'Select PDF';
    }
  });

  pdf2imgZipBtn.addEventListener('click', async () => {
    if (renderedPages.length === 0) return;
    const entries = [];
    for (const p of renderedPages) {
      entries.push({ name: p.name, bytes: new Uint8Array(await p.blob.arrayBuffer()) });
    }
    triggerDownload(buildZipBlob(entries), 'pixelvault-pdf-pages.zip');
  });

  // Global cleanup
  registerCleanupHandler(() => {
    mergeItems = [];
    renderMergeList();
    clearSplit();
    img2pdfFiles = [];
    renderImg2PdfList();
    renderedPages = [];
    pdf2imgGrid.querySelectorAll('canvas').forEach(clearCanvasBuffer);
    pdf2imgGrid.innerHTML = '';
    pdf2imgZipBtn.hidden = true;
    pdf2imgEmpty.hidden = false;
  });
}
