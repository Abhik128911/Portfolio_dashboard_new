import {
  buildZipBlob,
  clearCanvasBuffer,
  createTrackedUrl,
  encodeCanvas,
  extensionForMime,
  formatBytes,
  loadImageFromFile,
  registerCleanupHandler,
  revokeTrackedUrl,
  stripExtension,
  triggerDownload,
} from '../core/memory-manager.js';
import { showElement, showToast } from '../core/ui.js';

const PRESET_FILTERS = {
  none: 'none',
  vivid: 'brightness(105%) contrast(118%) saturate(138%)',
  bw: 'brightness(105%) contrast(120%) saturate(0%)',
  warm: 'brightness(104%) contrast(105%) saturate(118%) sepia(22%)',
  vintage: 'brightness(98%) contrast(92%) saturate(78%) sepia(42%)',
};

export function initBatchTool() {
  const fileInput = document.getElementById('batch-file-input');
  const addBtn = document.getElementById('batch-add-btn');
  const clearBtn = document.getElementById('batch-clear-btn');
  const dropzone = document.getElementById('batch-dropzone');
  const controlsGrid = document.getElementById('batch-controls-grid');
  const listEl = document.getElementById('batch-list');
  const summaryEl = document.getElementById('batch-summary');

  const formatSelect = document.getElementById('batch-format');
  const qualityRange = document.getElementById('batch-quality');
  const qualityVal = document.getElementById('batch-quality-val');
  const maxWidthInput = document.getElementById('batch-max-width');
  const targetKbInput = document.getElementById('batch-target-kb');
  const filterSelect = document.getElementById('batch-filter');
  const runBtn = document.getElementById('batch-run-btn');
  const zipBtn = document.getElementById('batch-zip-btn');

  /** @type {Array<{id: string, file: File, thumbUrl: string, outputBlob: Blob|null, outputName: string, status: string}>} */
  let queue = [];

  addBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) addFiles(e.target.files);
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
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  });

  qualityRange.addEventListener('input', () => {
    qualityVal.textContent = `${qualityRange.value}%`;
  });

  function addFiles(fileList) {
    const valid = Array.from(fileList).filter((f) =>
      f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|cur|tiff?|heic|heif|tga|ppm|pgm)$/i.test(f.name)
    );
    if (valid.length === 0) {
      showToast('No supported image files detected.', 'error');
      return;
    }

    for (const file of valid) {
      queue.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        file,
        thumbUrl: createTrackedUrl(file),
        outputBlob: null,
        outputName: '',
        status: 'Ready',
      });
    }

    renderQueue();
    showToast(`Added ${valid.length} image(s) to batch queue.`, 'success');
  }

  function renderQueue() {
    const hasItems = queue.length > 0;
    clearBtn.hidden = !hasItems;
    if (hasItems) {
      showElement(controlsGrid);
    } else {
      controlsGrid.hidden = true;
    }

    const doneCount = queue.filter((q) => q.outputBlob).length;
    zipBtn.hidden = doneCount === 0;
    const totalOrig = queue.reduce((sum, q) => sum + q.file.size, 0);
    const totalOut = queue.reduce((sum, q) => sum + (q.outputBlob ? q.outputBlob.size : 0), 0);
    summaryEl.textContent = hasItems
      ? `${queue.length} file(s) · Original total: ${formatBytes(totalOrig)}${doneCount ? ` → Processed (${doneCount}): ${formatBytes(totalOut)}` : ''}`
      : '';

    listEl.innerHTML = '';
    for (const item of queue) {
      const li = document.createElement('li');
      li.className = 'batch-item';

      const main = document.createElement('div');
      main.className = 'batch-item-main';

      const img = document.createElement('img');
      img.className = 'batch-thumb';
      img.src = item.thumbUrl;
      img.alt = '';

      const meta = document.createElement('div');
      meta.style.minWidth = '0';
      const title = document.createElement('p');
      title.className = 'item-title';
      title.textContent = item.file.name;
      const sub = document.createElement('p');
      sub.className = 'item-sub';
      sub.textContent = `${formatBytes(item.file.size)} · ${item.status}`;

      meta.append(title, sub);
      main.append(img, meta);

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      if (item.outputBlob) {
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'btn btn-secondary btn-sm';
        dlBtn.textContent = 'Download';
        dlBtn.addEventListener('click', () => triggerDownload(item.outputBlob, item.outputName));
        actions.appendChild(dlBtn);
      }

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-ghost btn-sm';
      rmBtn.setAttribute('aria-label', `Remove ${item.file.name}`);
      rmBtn.textContent = '✕';
      rmBtn.addEventListener('click', () => {
        revokeTrackedUrl(item.thumbUrl);
        queue = queue.filter((q) => q.id !== item.id);
        renderQueue();
      });

      actions.appendChild(rmBtn);
      li.append(main, actions);
      listEl.appendChild(li);
    }
  }

  runBtn.addEventListener('click', async () => {
    if (queue.length === 0) return;
    runBtn.disabled = true;
    runBtn.textContent = 'Processing…';

    const selectedFmt = formatSelect.value;
    const quality = Number(qualityRange.value) / 100;
    const maxDim = Number(maxWidthInput.value) || 0;
    const targetKB = Number(targetKbInput.value) || null;
    const cssFilter = PRESET_FILTERS[filterSelect.value] || 'none';

    for (const item of queue) {
      item.status = 'Processing…';
      renderQueue();
      try {
        const img = await loadImageFromFile(item.file);
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;

        if (maxDim > 0 && Math.max(w, h) > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
        }

        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const cCtx = c.getContext('2d');
        cCtx.filter = cssFilter;
        cCtx.drawImage(img, 0, 0, w, h);

        let outMime = selectedFmt;
        if (outMime === 'keep') {
          outMime = ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/gif', 'image/bmp', 'image/tiff'].includes(item.file.type)
            ? item.file.type
            : 'image/png';
        }

        const outBlob = await encodeCanvas(c, outMime, quality, targetKB);
        clearCanvasBuffer(c);

        item.outputBlob = outBlob;
        item.outputName = `${stripExtension(item.file.name)}.${extensionForMime(outMime)}`;
        const pct = Math.round(((item.file.size - outBlob.size) / item.file.size) * 100);
        item.status = `Done: ${formatBytes(outBlob.size)} (${pct >= 0 ? `-${pct}%` : `+${Math.abs(pct)}%`})`;
      } catch (err) {
        item.status = `Error: ${err.message}`;
      }
      renderQueue();
    }

    runBtn.disabled = false;
    runBtn.textContent = 'Convert All Images';
    showToast('Batch conversion finished.', 'success');
  });

  zipBtn.addEventListener('click', async () => {
    const completed = queue.filter((q) => q.outputBlob);
    if (completed.length === 0) return;

    zipBtn.disabled = true;
    zipBtn.textContent = 'Building ZIP…';
    try {
      const usedNames = new Map();
      const entries = [];
      for (const item of completed) {
        let name = item.outputName;
        const count = usedNames.get(name) || 0;
        usedNames.set(name, count + 1);
        if (count > 0) {
          const dot = name.lastIndexOf('.');
          name = dot > 0 ? `${name.slice(0, dot)}-${count}${name.slice(dot)}` : `${name}-${count}`;
        }
        entries.push({
          name,
          bytes: new Uint8Array(await item.outputBlob.arrayBuffer()),
        });
      }
      const zipBlob = buildZipBlob(entries);
      triggerDownload(zipBlob, 'pixelvault-batch-images.zip');
      showToast(`Downloaded ${entries.length} images as ZIP.`, 'success');
    } finally {
      zipBtn.disabled = false;
      zipBtn.textContent = 'Download All as ZIP';
    }
  });

  function clearBatch() {
    for (const item of queue) revokeTrackedUrl(item.thumbUrl);
    queue = [];
    fileInput.value = '';
    renderQueue();
  }

  clearBtn.addEventListener('click', () => {
    clearBatch();
    showToast('Batch queue cleared from memory.', 'info');
  });

  registerCleanupHandler(clearBatch);
}
