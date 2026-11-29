import {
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
import { autoRemoveBackground } from '../core/bg-remover.js';
import { showElement, showToast } from '../core/ui.js';

const PASSPORT_PRESETS = {
  'us-2x2': { label: 'US Passport / Visa (2×2 in)', w: 600, h: 600 },
  'in-35x45': { label: 'India / UK / EU / Schengen (35×45 mm)', w: 413, h: 531 },
  'ca-50x70': { label: 'Canada Passport (50×70 mm)', w: 591, h: 827 },
  'cn-33x48': { label: 'China / Japan Visa (33×48 mm)', w: 390, h: 567 },
  'square-400': { label: 'ID Card / Profile (400×400 px)', w: 400, h: 400 },
};

const PORTRAIT_FILTERS = {
  natural: { brightness: 100, contrast: 100, saturate: 100, soften: 0 },
  bright: { brightness: 112, contrast: 106, saturate: 104, soften: 0.4 },
  warm: { brightness: 106, contrast: 104, saturate: 114, soften: 0.4 },
  crisp: { brightness: 104, contrast: 118, saturate: 108, soften: 0 },
  glow: { brightness: 110, contrast: 96, saturate: 106, soften: 1.0 },
  bw: { brightness: 106, contrast: 118, saturate: 0, soften: 0 },
};

const SHEET_SIZES = {
  single: null,
  '4x6': { w: 1800, h: 1200, label: '4×6 in Sheet' },
  '5x7': { w: 2100, h: 1500, label: '5×7 in Sheet' },
  a4: { w: 2480, h: 3508, label: 'A4 Sheet' },
};

export function initPassportStudio() {
  const dropzone = document.getElementById('pass-dropzone');
  const fileInput = document.getElementById('pass-file-input');
  const browseBtn = document.getElementById('pass-browse-btn');
  const workspace = document.getElementById('pass-workspace');
  const canvas = document.getElementById('pass-canvas');
  const ctx = canvas.getContext('2d');
  const guideOverlay = document.getElementById('pass-guide-overlay');
  const guideToggle = document.getElementById('pass-show-guides');
  const dimsChip = document.getElementById('pass-dims-chip');
  const changeBtn = document.getElementById('pass-change-btn');

  // Controls
  const presetSelect = document.getElementById('pass-preset');
  const customSizeRow = document.getElementById('pass-custom-row');
  const customWInput = document.getElementById('pass-custom-w');
  const customHInput = document.getElementById('pass-custom-h');
  const zoomRange = document.getElementById('pass-zoom');
  const zoomVal = document.getElementById('pass-zoom-val');
  const tiltRange = document.getElementById('pass-tilt');
  const tiltVal = document.getElementById('pass-tilt-val');
  const flipBtn = document.getElementById('pass-flip-btn');
  const centerBtn = document.getElementById('pass-center-btn');

  // Background
  const bgTolerance = document.getElementById('pass-bg-tol');
  const edgeCutoutBtn = document.getElementById('pass-edge-cutout-btn');
  const aiCutoutBtn = document.getElementById('pass-ai-cutout-btn');
  const resetCutoutBtn = document.getElementById('pass-reset-cutout-btn');
  const bgSwatches = document.getElementById('pass-bg-swatches');
  const bgColorInput = document.getElementById('pass-bg-color');

  // Portrait Filters
  const filterGroup = document.getElementById('pass-filter-group');
  const brightRange = document.getElementById('pass-bright');
  const brightVal = document.getElementById('pass-bright-val');
  const contrastRange = document.getElementById('pass-contrast');
  const contrastVal = document.getElementById('pass-contrast-val');
  const satRange = document.getElementById('pass-sat');
  const satVal = document.getElementById('pass-sat-val');
  const softenRange = document.getElementById('pass-soften');
  const softenVal = document.getElementById('pass-soften-val');

  // Sheet & Export
  const sheetSelect = document.getElementById('pass-sheet-mode');
  const cutLinesCheck = document.getElementById('pass-cut-lines');
  const targetKbSelect = document.getElementById('pass-target-preset');
  const customKbWrap = document.getElementById('pass-custom-kb-wrap');
  const customKbInput = document.getElementById('pass-custom-kb');
  const exportFmtSelect = document.getElementById('pass-export-format');
  const processBtn = document.getElementById('pass-export-btn');
  const toolbarExportBtn = document.getElementById('pass-toolbar-export-btn');
  const resultBanner = document.getElementById('pass-result-banner');
  const resultStats = document.getElementById('pass-result-stats');
  const downloadBtn = document.getElementById('pass-download-btn');

  // Internal source canvases
  let originalCanvas = document.createElement('canvas');
  let activeSourceCanvas = document.createElement('canvas');
  let fileName = 'passport-photo';
  let outBlob = null;
  let outName = '';

  let viewState = {
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    tilt: 0,
    flipH: false,
    bgColor: '#ffffff',
    brightness: 100,
    contrast: 100,
    saturate: 100,
    soften: 0,
  };

  browseBtn.addEventListener('click', () => fileInput.click());
  changeBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) loadPhoto(e.target.files[0]);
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
    if (e.dataTransfer?.files?.[0]) loadPhoto(e.dataTransfer.files[0]);
  });

  async function loadPhoto(file) {
    try {
      const img = await loadImageFromFile(file);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;

      originalCanvas.width = w;
      originalCanvas.height = h;
      originalCanvas.getContext('2d').drawImage(img, 0, 0, w, h);

      activeSourceCanvas.width = w;
      activeSourceCanvas.height = h;
      activeSourceCanvas.getContext('2d').drawImage(img, 0, 0, w, h);

      fileName = stripExtension(file.name || 'passport-photo');
      outBlob = null;
      resultBanner.hidden = true;
      resetFraming();
      dropzone.hidden = true;
      showElement(workspace);
      renderPreview();
      showToast('Photo loaded into Passport Studio.', 'success');
    } catch (err) {
      showToast(err.message || 'Could not load photo.', 'error');
    }
  }

  function getTargetDimensions() {
    const key = presetSelect.value;
    if (key === 'custom') {
      return {
        w: Math.max(100, Math.min(3000, Number(customWInput.value) || 413)),
        h: Math.max(100, Math.min(3000, Number(customHInput.value) || 531)),
      };
    }
    return PASSPORT_PRESETS[key] || PASSPORT_PRESETS['in-35x45'];
  }

  function resetFraming() {
    viewState.zoom = 1;
    viewState.offsetX = 0;
    viewState.offsetY = 0;
    viewState.tilt = 0;
    viewState.flipH = false;
    zoomRange.value = '100';
    zoomVal.textContent = '100%';
    tiltRange.value = '0';
    tiltVal.textContent = '0°';
  }

  /** Render the single passport photo at exact target pixel dimensions. */
  function renderSinglePassportCanvas(targetCanvas) {
    const { w, h } = getTargetDimensions();
    targetCanvas.width = w;
    targetCanvas.height = h;
    const tCtx = targetCanvas.getContext('2d');

    // Fill studio background color
    tCtx.fillStyle = viewState.bgColor;
    tCtx.fillRect(0, 0, w, h);

    if (!activeSourceCanvas.width) return;

    // Cover-fit base scale
    const baseScale = Math.max(w / activeSourceCanvas.width, h / activeSourceCanvas.height);
    const scale = baseScale * viewState.zoom;

    tCtx.save();
    tCtx.filter = [
      `brightness(${viewState.brightness}%)`,
      `contrast(${viewState.contrast}%)`,
      `saturate(${viewState.saturate}%)`,
      viewState.soften > 0 ? `blur(${viewState.soften}px)` : '',
    ].filter(Boolean).join(' ');

    tCtx.translate(w / 2 + viewState.offsetX, h / 2 + viewState.offsetY);
    tCtx.rotate((viewState.tilt * Math.PI) / 180);
    tCtx.scale((viewState.flipH ? -1 : 1) * scale, scale);
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = 'high';
    tCtx.drawImage(activeSourceCanvas, -activeSourceCanvas.width / 2, -activeSourceCanvas.height / 2);
    tCtx.restore();
  }

  /** Render either a single passport photo or a tiled printable sheet. */
  function renderOutputCanvas(targetCanvas) {
    const sheet = SHEET_SIZES[sheetSelect.value];
    if (!sheet) {
      renderSinglePassportCanvas(targetCanvas);
      return;
    }

    const single = document.createElement('canvas');
    renderSinglePassportCanvas(single);
    const pw = single.width;
    const ph = single.height;

    targetCanvas.width = sheet.w;
    targetCanvas.height = sheet.h;
    const sCtx = targetCanvas.getContext('2d');
    sCtx.fillStyle = '#ffffff';
    sCtx.fillRect(0, 0, sheet.w, sheet.h);

    const gap = 28;
    const margin = 45;
    const availW = sheet.w - margin * 2;
    const availH = sheet.h - margin * 2;

    const cols = Math.max(1, Math.floor((availW + gap) / (pw + gap)));
    const rows = Math.max(1, Math.floor((availH + gap) / (ph + gap)));
    const totalW = cols * pw + (cols - 1) * gap;
    const totalH = rows * ph + (rows - 1) * gap;
    const startX = (sheet.w - totalW) / 2;
    const startY = (sheet.h - totalH) / 2;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = startX + c * (pw + gap);
        const y = startY + r * (ph + gap);
        sCtx.drawImage(single, x, y);
        if (cutLinesCheck.checked) {
          sCtx.strokeStyle = '#cbd5e1';
          sCtx.lineWidth = 2;
          sCtx.strokeRect(x, y, pw, ph);
        }
      }
    }
    clearCanvasBuffer(single);
  }

  function renderPreview() {
    if (!activeSourceCanvas.width) return;
    renderOutputCanvas(canvas);
    const singleDims = getTargetDimensions();
    const sheet = SHEET_SIZES[sheetSelect.value];
    dimsChip.textContent = sheet
      ? `${sheet.label} (${canvas.width}×${canvas.height} px)`
      : `${singleDims.w} × ${singleDims.h} px (300 DPI)`;
    guideOverlay.hidden = !guideToggle.checked || Boolean(sheet);
  }

  // Interactive canvas drag-to-pan
  let dragPan = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (SHEET_SIZES[sheetSelect.value]) return;
    const rect = canvas.getBoundingClientRect();
    dragPan = {
      startX: e.clientX,
      startY: e.clientY,
      origX: viewState.offsetX,
      origY: viewState.offsetY,
      scaleX: canvas.width / rect.width,
      scaleY: canvas.height / rect.height,
    };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragPan) return;
    viewState.offsetX = dragPan.origX + (e.clientX - dragPan.startX) * dragPan.scaleX;
    viewState.offsetY = dragPan.origY + (e.clientY - dragPan.startY) * dragPan.scaleY;
    renderPreview();
  });
  canvas.addEventListener('pointerup', () => { dragPan = null; });
  canvas.addEventListener('pointercancel', () => { dragPan = null; });

  // Framing & Dimension Listeners
  presetSelect.addEventListener('change', () => {
    customSizeRow.hidden = presetSelect.value !== 'custom';
    renderPreview();
  });
  [customWInput, customHInput, sheetSelect, cutLinesCheck, guideToggle].forEach((el) => {
    el.addEventListener('change', renderPreview);
    el.addEventListener('input', renderPreview);
  });

  zoomRange.addEventListener('input', () => {
    viewState.zoom = Number(zoomRange.value) / 100;
    zoomVal.textContent = `${zoomRange.value}%`;
    renderPreview();
  });
  tiltRange.addEventListener('input', () => {
    viewState.tilt = Number(tiltRange.value);
    tiltVal.textContent = `${viewState.tilt}°`;
    renderPreview();
  });
  flipBtn.addEventListener('click', () => {
    viewState.flipH = !viewState.flipH;
    renderPreview();
  });
  centerBtn.addEventListener('click', () => {
    resetFraming();
    renderPreview();
  });

  // Edge Flood-Fill Studio Background Cutout (100% offline, preserves face/shirt!)
  edgeCutoutBtn.addEventListener('click', () => {
    if (!activeSourceCanvas.width) return;
    const tol = Math.max(8, Number(bgTolerance.value) || 34);
    const removed = autoRemoveBackground(activeSourceCanvas, tol);
    renderPreview();
    showToast(
      removed > 0 ? 'Studio background removed from edges.' : 'No uniform edge background found — try AI Cutout.',
      removed > 0 ? 'success' : 'info'
    );
  });

  aiCutoutBtn.addEventListener('click', async () => {
    if (!activeSourceCanvas.width) return;
    aiCutoutBtn.disabled = true;
    aiCutoutBtn.textContent = 'Running AI…';
    try {
      const mod = await import('https://esm.sh/@imgly/background-removal@1.5.5');
      const removeBackground = mod.removeBackground || mod.default;
      const blob = await new Promise((r) => activeSourceCanvas.toBlob(r, 'image/png'));
      const resBlob = await removeBackground(blob, { device: 'cpu', model: 'isnet_quint8' });
      const img = await loadImageFromFile(resBlob);
      activeSourceCanvas.getContext('2d').clearRect(0, 0, activeSourceCanvas.width, activeSourceCanvas.height);
      activeSourceCanvas.getContext('2d').drawImage(img, 0, 0, activeSourceCanvas.width, activeSourceCanvas.height);
      renderPreview();
      showToast('AI portrait cutout complete!', 'success');
    } catch (_) {
      showToast('AI cutout unavailable offline. Use Smart Edge Cutout above.', 'error');
    } finally {
      aiCutoutBtn.disabled = false;
      aiCutoutBtn.textContent = 'AI Cutout';
    }
  });

  resetCutoutBtn.addEventListener('click', () => {
    if (!originalCanvas.width) return;
    activeSourceCanvas.width = originalCanvas.width;
    activeSourceCanvas.height = originalCanvas.height;
    activeSourceCanvas.getContext('2d').drawImage(originalCanvas, 0, 0);
    renderPreview();
    showToast('Restored original photo background.', 'info');
  });

  // Studio Background Swatches
  bgSwatches.addEventListener('click', (e) => {
    const swatch = e.target.closest('.swatch-btn');
    if (!swatch) return;
    for (const b of bgSwatches.querySelectorAll('.swatch-btn')) b.classList.remove('active');
    swatch.classList.add('active');
    viewState.bgColor = swatch.dataset.color;
    bgColorInput.value = swatch.dataset.color;
    renderPreview();
  });

  bgColorInput.addEventListener('input', () => {
    viewState.bgColor = bgColorInput.value;
    for (const b of bgSwatches.querySelectorAll('.swatch-btn')) b.classList.remove('active');
    renderPreview();
  });

  // Portrait Filters
  function syncFilterOutputs() {
    brightRange.value = viewState.brightness;
    brightVal.textContent = `${viewState.brightness}%`;
    contrastRange.value = viewState.contrast;
    contrastVal.textContent = `${viewState.contrast}%`;
    satRange.value = viewState.saturate;
    satVal.textContent = `${viewState.saturate}%`;
    softenRange.value = viewState.soften;
    softenVal.textContent = `${viewState.soften}px`;
  }

  filterGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    const p = PORTRAIT_FILTERS[btn.dataset.pfilter];
    if (!p) return;
    for (const c of filterGroup.querySelectorAll('.chip-btn')) c.classList.remove('active');
    btn.classList.add('active');
    Object.assign(viewState, p);
    syncFilterOutputs();
    renderPreview();
  });

  [
    [brightRange, 'brightness'],
    [contrastRange, 'contrast'],
    [satRange, 'saturate'],
    [softenRange, 'soften'],
  ].forEach(([el, key]) => {
    el.addEventListener('input', () => {
      viewState[key] = Number(el.value);
      syncFilterOutputs();
      renderPreview();
    });
  });

  // Target KB & Export
  targetKbSelect.addEventListener('change', () => {
    customKbWrap.hidden = targetKbSelect.value !== 'custom';
  });

  toolbarExportBtn?.addEventListener('click', () => processBtn.click());

  processBtn.addEventListener('click', async () => {
    if (!activeSourceCanvas.width) return;
    processBtn.disabled = true;
    processBtn.textContent = 'Preparing…';
    try {
      const fmt = exportFmtSelect.value;
      const targetVal = targetKbSelect.value;
      const targetKB = targetVal === 'none'
        ? null
        : targetVal === 'custom'
          ? (Number(customKbInput.value) || null)
          : Number(targetVal);

      if (fmt === 'application/pdf') {
        outBlob = await encodeCanvas(canvas, 'application/pdf');
      } else {
        const res = await intelligentCompress(canvas, { preferredMime: fmt, targetKB, quality: 0.92 });
        outBlob = res.blob;
      }

      const suffix = SHEET_SIZES[sheetSelect.value] ? 'sheet' : presetSelect.value;
      outName = `${fileName}-${suffix}.${extensionForMime(fmt)}`;
      resultStats.textContent = `${outName} · ${formatBytes(outBlob.size)} (${canvas.width}×${canvas.height} px)`;
      showElement(resultBanner);
      triggerDownload(outBlob, outName);
      showToast(`Downloading ${outName}…`, 'success');
    } catch (err) {
      showToast(err.message || 'Export failed.', 'error');
    } finally {
      processBtn.disabled = false;
      processBtn.textContent = 'Export & Download';
    }
  });

  downloadBtn.addEventListener('click', () => {
    if (outBlob) triggerDownload(outBlob, outName);
  });

  function clearPassport() {
    clearCanvasBuffer(originalCanvas);
    clearCanvasBuffer(activeSourceCanvas);
    clearCanvasBuffer(canvas);
    outBlob = null;
    outName = '';
    fileInput.value = '';
    resultBanner.hidden = true;
    workspace.hidden = true;
    showElement(dropzone);
  }

  registerCleanupHandler(clearPassport);
}
