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
import { autoRemoveBackground, magicWandRemove, removeGlobalColor } from '../core/bg-remover.js';
import { hideElement, initTabGroup, showElement, showToast } from '../core/ui.js';

const FILTER_PRESETS = {
  none: { brightness: 100, contrast: 100, saturate: 100, hue: 0, sepia: 0, blur: 0, vignette: 0, invert: false },
  vivid: { brightness: 105, contrast: 118, saturate: 138, hue: 0, sepia: 0, blur: 0, vignette: 10, invert: false },
  studio: { brightness: 112, contrast: 108, saturate: 105, hue: 0, sepia: 0, blur: 0, vignette: 0, invert: false },
  cinematic: { brightness: 96, contrast: 124, saturate: 90, hue: -6, sepia: 12, blur: 0, vignette: 35, invert: false },
  matte: { brightness: 106, contrast: 84, saturate: 88, hue: 0, sepia: 14, blur: 0, vignette: 15, invert: false },
  bw: { brightness: 105, contrast: 120, saturate: 0, hue: 0, sepia: 0, blur: 0, vignette: 15, invert: false },
  noir: { brightness: 95, contrast: 152, saturate: 0, hue: 0, sepia: 0, blur: 0, vignette: 50, invert: false },
  warm: { brightness: 104, contrast: 105, saturate: 118, hue: -8, sepia: 22, blur: 0, vignette: 12, invert: false },
  cool: { brightness: 102, contrast: 108, saturate: 95, hue: 14, sepia: 0, blur: 0, vignette: 8, invert: false },
  emerald: { brightness: 102, contrast: 112, saturate: 120, hue: 36, sepia: 5, blur: 0, vignette: 18, invert: false },
  sunset: { brightness: 106, contrast: 114, saturate: 132, hue: -18, sepia: 24, blur: 0, vignette: 20, invert: false },
  vintage: { brightness: 98, contrast: 92, saturate: 78, hue: -6, sepia: 42, blur: 0, vignette: 35, invert: false },
  dramatic: { brightness: 94, contrast: 138, saturate: 85, hue: 0, sepia: 8, blur: 0, vignette: 45, invert: false },
};

const MAX_UNDO = 15;

export function initEditorTool() {
  const dropzone = document.getElementById('editor-dropzone');
  const fileInput = document.getElementById('editor-file-input');
  const browseBtn = document.getElementById('editor-browse-btn');
  const pasteBtn = document.getElementById('editor-paste-btn');
  const workspace = document.getElementById('editor-workspace');
  const stage = document.getElementById('editor-stage');
  const canvas = document.getElementById('editor-canvas');
  const ctx = canvas.getContext('2d');

  // Meta & Result
  const fileNameChip = document.getElementById('editor-file-name');
  const dimsChip = document.getElementById('editor-dimensions');
  const origSizeChip = document.getElementById('editor-orig-size');
  const estSizeChip = document.getElementById('editor-est-size');
  const autoClearCheckbox = document.getElementById('auto-clear-download');
  const resultCard = document.getElementById('editor-result-card');
  const resultStats = document.getElementById('editor-result-stats');
  const downloadBtn = document.getElementById('editor-download-btn');
  const clearFileBtn = document.getElementById('editor-clear-file-btn');

  // Toolbar
  const undoBtn = document.getElementById('editor-undo-btn');
  const redoBtn = document.getElementById('editor-redo-btn');
  const resetBtn = document.getElementById('editor-reset-btn');
  const compareBtn = document.getElementById('editor-compare-btn');
  const changeFileBtn = document.getElementById('editor-change-file-btn');
  const compareOverlay = document.getElementById('compare-overlay');
  const compareOriginalCanvas = document.getElementById('compare-original-canvas');
  const compareSlider = document.getElementById('compare-slider');

  // Transform & Crop
  const rotateLeftBtn = document.getElementById('rotate-left-btn');
  const rotateRightBtn = document.getElementById('rotate-right-btn');
  const flipHBtn = document.getElementById('flip-h-btn');
  const flipVBtn = document.getElementById('flip-v-btn');
  const straightenRange = document.getElementById('straighten-range');
  const straightenVal = document.getElementById('straighten-val');
  const toggleCropBtn = document.getElementById('toggle-crop-btn');
  const applyCropBtn = document.getElementById('apply-crop-btn');
  const cancelCropBtn = document.getElementById('cancel-crop-btn');
  const cropOverlay = document.getElementById('crop-overlay');
  const cropBox = document.getElementById('crop-box');
  const cropAspectGroup = document.getElementById('crop-aspect-group');
  const resizeWInput = document.getElementById('resize-w');
  const resizeHInput = document.getElementById('resize-h');
  const lockAspectCheckbox = document.getElementById('lock-aspect');
  const applyResizeBtn = document.getElementById('apply-resize-btn');

  // Adjustments
  const adjControls = {
    brightness: document.getElementById('adj-brightness'),
    contrast: document.getElementById('adj-contrast'),
    saturate: document.getElementById('adj-saturate'),
    hue: document.getElementById('adj-hue'),
    sepia: document.getElementById('adj-sepia'),
    blur: document.getElementById('adj-blur'),
    vignette: document.getElementById('adj-vignette'),
    invert: document.getElementById('adj-invert'),
  };
  const adjOutputs = {
    brightness: document.getElementById('adj-brightness-val'),
    contrast: document.getElementById('adj-contrast-val'),
    saturate: document.getElementById('adj-saturate-val'),
    hue: document.getElementById('adj-hue-val'),
    sepia: document.getElementById('adj-sepia-val'),
    blur: document.getElementById('adj-blur-val'),
    vignette: document.getElementById('adj-vignette-val'),
  };
  const filterPresetsEl = document.getElementById('filter-presets');
  const resetAdjBtn = document.getElementById('reset-adjustments-btn');

  // Markup
  const markupToolGroup = document.getElementById('markup-tool-group');
  const brushColorInput = document.getElementById('brush-color');
  const brushSizeInput = document.getElementById('brush-size');
  const watermarkTextInput = document.getElementById('watermark-text');
  const watermarkColorInput = document.getElementById('watermark-color');
  const watermarkSizeInput = document.getElementById('watermark-size');
  const watermarkPosSelect = document.getElementById('watermark-pos');
  const watermarkOpacityInput = document.getElementById('watermark-opacity');
  const applyTextBtn = document.getElementById('apply-text-btn');

  // Background
  const autoEdgeBgBtn = document.getElementById('auto-edge-bg-btn');
  const restoreBgBtn = document.getElementById('restore-bg-btn');
  const bgTouchupGroup = document.getElementById('bg-touchup-group');
  const bgBrushSizeInput = document.getElementById('bg-brush-size');
  const bgBrushSizeVal = document.getElementById('bg-brush-size-val');
  const bgKeyColorInput = document.getElementById('bg-key-color');
  const bgToleranceInput = document.getElementById('bg-tolerance');
  const bgToleranceVal = document.getElementById('bg-tolerance-val');
  const pickBgColorBtn = document.getElementById('pick-bg-color-btn');
  const removeColorBgBtn = document.getElementById('remove-color-bg-btn');
  const aiRemoveBgBtn = document.getElementById('ai-remove-bg-btn');
  const aiBgProgress = document.getElementById('ai-bg-progress');
  const aiProgressBar = document.getElementById('ai-progress-bar');
  const aiProgressLabel = document.getElementById('ai-progress-label');

  const newBgModeGroup = document.getElementById('new-bg-mode-group');
  const bgPanelSolid = document.getElementById('bg-panel-solid');
  const bgPanelGradient = document.getElementById('bg-panel-gradient');
  const bgPanelImage = document.getElementById('bg-panel-image');
  const bgFillColor1 = document.getElementById('bg-fill-color1');
  const bgGradC1 = document.getElementById('bg-grad-c1');
  const bgGradC2 = document.getElementById('bg-grad-c2');
  const bgGradAngle = document.getElementById('bg-grad-angle');
  const bgGradAngleVal = document.getElementById('bg-grad-angle-val');
  const bgImageInput = document.getElementById('bg-image-input');
  const bgImageBtn = document.getElementById('bg-image-btn');
  const bgBackdropPresets = document.getElementById('bg-backdrop-presets');
  const bgBlurRange = document.getElementById('bg-blur-range');
  const bgBlurVal = document.getElementById('bg-blur-val');

  // Export
  const exportFormatSelect = document.getElementById('export-format');
  const exportQualityWrap = document.getElementById('export-quality-wrap');
  const exportQualityRange = document.getElementById('export-quality');
  const exportQualityVal = document.getElementById('export-quality-val');
  const exportTargetWrap = document.getElementById('export-target-wrap');
  const useTargetKbCheckbox = document.getElementById('use-target-kb');
  const targetKbControls = document.getElementById('target-kb-controls');
  const targetKbInput = document.getElementById('target-kb-input');
  const targetKbVal = document.getElementById('target-kb-val');
  const exportProcessBtn = document.getElementById('export-process-btn');
  const toolbarExportBtn = document.getElementById('toolbar-export-btn');

  // Internal offscreen buffers & state
  let originalCanvas = document.createElement('canvas');
  let workingCanvas = document.createElement('canvas');
  let bgImageCanvas = document.createElement('canvas');
  let currentFileMeta = null; // { name, size, type }
  let processedBlob = null;
  let processedFilename = '';

  let undoStack = [];
  let redoStack = [];
  let state = {
    straighten: 0,
    ...FILTER_PRESETS.none,
  };
  let bgLayer = {
    mode: 'transparent', // 'transparent' | 'solid' | 'gradient' | 'image' | 'pattern'
    color1: '#ffffff',
    gradC1: '#2563eb',
    gradC2: '#06b6d4',
    gradAngle: 135,
    pattern: 'studio-glow',
    blur: 0,
  };

  let activeTool = 'none'; // 'none' | 'pen' | 'rect' | 'arrow' | 'redact' | 'eyedropper'
  let cropActive = false;
  let cropAspect = null; // null = free, else number
  let cropRect = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }; // normalized 0..1

  // Inspector subtabs
  const inspectorSubtabs = document.querySelector('.inspector-column .subtabs');
  initTabGroup(
    inspectorSubtabs,
    '.subtab-btn',
    (tab) => document.querySelector(`.subpanel[data-subpanel="${tab.dataset.subtab}"]`)
  );

  // --- File Input & Dropzone ---
  browseBtn.addEventListener('click', () => fileInput.click());
  changeFileBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) loadNewFile(e.target.files[0]);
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
    const file = e.dataTransfer?.files?.[0];
    if (file) loadNewFile(file);
  });

  pasteBtn.addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.read) {
        showToast('Use Ctrl+V / Cmd+V anywhere on the page to paste an image.', 'info');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], `pasted-image.${extensionForMime(imgType)}`, { type: imgType });
          await loadNewFile(file);
          return;
        }
      }
      showToast('No image found in clipboard.', 'error');
    } catch (_) {
      showToast('Clipboard permission denied. Try pressing Ctrl+V directly.', 'info');
    }
  });

  // Global paste support when Editor tab is visible
  document.addEventListener('paste', (e) => {
    const panel = document.getElementById('panel-editor');
    if (!panel || panel.hidden) return;
    const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
    if (item) {
      const file = item.getAsFile();
      if (file) loadNewFile(file);
    }
  });

  async function loadNewFile(file) {
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|cur|tiff?|heic|heif|tga|ppm|pgm|txt|b64)$/i.test(file.name)) {
      showToast('Please select a valid image file.', 'error');
      return;
    }
    try {
      const img = await loadImageFromFile(file);
      const w = img.naturalWidth || img.width || 800;
      const h = img.naturalHeight || img.height || 600;

      originalCanvas.width = w;
      originalCanvas.height = h;
      originalCanvas.getContext('2d').drawImage(img, 0, 0, w, h);

      workingCanvas.width = w;
      workingCanvas.height = h;
      workingCanvas.getContext('2d').drawImage(img, 0, 0, w, h);

      currentFileMeta = { name: file.name || 'image.png', size: file.size, type: file.type || 'image/png' };
      processedBlob = null;
      undoStack = [];
      redoStack = [];
      resetToneState();
      exitCropMode();
      setCompareMode(false);
      resultCard.hidden = true;
      estSizeChip.hidden = true;

      fileNameChip.textContent = currentFileMeta.name;
      origSizeChip.textContent = `Original: ${formatBytes(currentFileMeta.size)}`;

      dropzone.hidden = true;
      showElement(workspace);
      renderCanvas();
      syncDimensionInputs();
      updateHistoryButtons();
      showToast('Image loaded in browser memory.', 'success');
    } catch (err) {
      showToast(err.message || 'Could not load image.', 'error');
    }
  }

  function resetToneState() {
    state = { straighten: 0, ...FILTER_PRESETS.none };
    syncToneControls();
  }

  function syncToneControls() {
    straightenRange.value = state.straighten;
    straightenVal.textContent = `${state.straighten}°`;
    adjControls.brightness.value = state.brightness;
    adjOutputs.brightness.textContent = `${state.brightness}%`;
    adjControls.contrast.value = state.contrast;
    adjOutputs.contrast.textContent = `${state.contrast}%`;
    adjControls.saturate.value = state.saturate;
    adjOutputs.saturate.textContent = `${state.saturate}%`;
    adjControls.hue.value = state.hue;
    adjOutputs.hue.textContent = `${state.hue}°`;
    adjControls.sepia.value = state.sepia;
    adjOutputs.sepia.textContent = `${state.sepia}%`;
    adjControls.blur.value = state.blur;
    adjOutputs.blur.textContent = `${state.blur}px`;
    adjControls.vignette.value = state.vignette;
    adjOutputs.vignette.textContent = `${state.vignette}%`;
    adjControls.invert.checked = state.invert;
  }

  function syncDimensionInputs() {
    resizeWInput.value = workingCanvas.width;
    resizeHInput.value = workingCanvas.height;
    dimsChip.textContent = `${workingCanvas.width} × ${workingCanvas.height} px`;
  }

  // --- Undo / Redo Snapshot Stack ---
  function cloneCanvas(src) {
    const copy = document.createElement('canvas');
    copy.width = src.width;
    copy.height = src.height;
    copy.getContext('2d').drawImage(src, 0, 0);
    return copy;
  }

  function pushUndoSnapshot() {
    undoStack.push({
      pixels: cloneCanvas(workingCanvas),
      state: { ...state },
      bgLayer: { ...bgLayer },
    });
    if (undoStack.length > MAX_UNDO) {
      const evicted = undoStack.shift();
      clearCanvasBuffer(evicted.pixels);
    }
    for (const item of redoStack) clearCanvasBuffer(item.pixels);
    redoStack = [];
    updateHistoryButtons();
  }

  function restoreSnapshot(snap) {
    workingCanvas.width = snap.pixels.width;
    workingCanvas.height = snap.pixels.height;
    workingCanvas.getContext('2d').drawImage(snap.pixels, 0, 0);
    clearCanvasBuffer(snap.pixels);
    state = { ...snap.state };
    if (snap.bgLayer) {
      bgLayer = { ...snap.bgLayer };
      syncNewBgUi(bgLayer.mode);
    }
    syncToneControls();
    syncDimensionInputs();
    renderCanvas();
  }

  function updateHistoryButtons() {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  }

  undoBtn.addEventListener('click', () => {
    if (undoStack.length === 0) return;
    redoStack.push({ pixels: cloneCanvas(workingCanvas), state: { ...state }, bgLayer: { ...bgLayer } });
    restoreSnapshot(undoStack.pop());
    updateHistoryButtons();
  });

  redoBtn.addEventListener('click', () => {
    if (redoStack.length === 0) return;
    undoStack.push({ pixels: cloneCanvas(workingCanvas), state: { ...state }, bgLayer: { ...bgLayer } });
    restoreSnapshot(redoStack.pop());
    updateHistoryButtons();
  });

  resetBtn.addEventListener('click', () => {
    if (!originalCanvas.width) return;
    pushUndoSnapshot();
    workingCanvas.width = originalCanvas.width;
    workingCanvas.height = originalCanvas.height;
    workingCanvas.getContext('2d').drawImage(originalCanvas, 0, 0);
    bgLayer.mode = 'transparent';
    syncNewBgUi('transparent');
    for (const c of filterPresetsEl.querySelectorAll('.chip-btn')) {
      c.classList.toggle('active', c.dataset.preset === 'none');
    }
    resetToneState();
    syncDimensionInputs();
    renderCanvas();
    resultCard.hidden = true;
    estSizeChip.hidden = true;
    showToast('Reset to original image.', 'info');
  });

  // --- Core Render Pipeline ---
  function buildCssFilter() {
    const parts = [
      `brightness(${state.brightness}%)`,
      `contrast(${state.contrast}%)`,
      `saturate(${state.saturate}%)`,
      `hue-rotate(${state.hue}deg)`,
      `sepia(${state.sepia}%)`,
    ];
    if (state.blur > 0) parts.push(`blur(${state.blur}px)`);
    if (state.invert) parts.push('invert(100%)');
    return parts.join(' ');
  }

  function drawBackgroundLayer(tCtx, w, h) {
    if (bgLayer.mode === 'transparent') return;
    tCtx.save();
    if (bgLayer.mode === 'solid') {
      tCtx.fillStyle = bgLayer.color1;
      tCtx.fillRect(0, 0, w, h);
    } else if (bgLayer.mode === 'gradient') {
      const rad = ((bgLayer.gradAngle - 90) * Math.PI) / 180;
      const cx = w / 2, cy = h / 2;
      const len = Math.hypot(w, h) / 2;
      const grad = tCtx.createLinearGradient(
        cx - Math.cos(rad) * len, cy - Math.sin(rad) * len,
        cx + Math.cos(rad) * len, cy + Math.sin(rad) * len
      );
      grad.addColorStop(0, bgLayer.gradC1);
      grad.addColorStop(1, bgLayer.gradC2);
      tCtx.fillStyle = grad;
      tCtx.fillRect(0, 0, w, h);
    } else if (bgLayer.mode === 'image' && bgImageCanvas.width > 0) {
      if (bgLayer.blur > 0) tCtx.filter = `blur(${bgLayer.blur}px)`;
      const scale = Math.max(w / bgImageCanvas.width, h / bgImageCanvas.height);
      const dw = bgImageCanvas.width * scale;
      const dh = bgImageCanvas.height * scale;
      tCtx.drawImage(bgImageCanvas, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else if (bgLayer.mode === 'pattern') {
      if (bgLayer.blur > 0) tCtx.filter = `blur(${bgLayer.blur}px)`;
      if (bgLayer.pattern === 'studio-glow') {
        const g = tCtx.createRadialGradient(w * 0.5, h * 0.42, w * 0.05, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
        g.addColorStop(0, '#f8fafc');
        g.addColorStop(0.55, '#dbeafe');
        g.addColorStop(1, '#1e3a8a');
        tCtx.fillStyle = g;
        tCtx.fillRect(0, 0, w, h);
      } else if (bgLayer.pattern === 'dots') {
        tCtx.fillStyle = '#f8fafc';
        tCtx.fillRect(0, 0, w, h);
        tCtx.fillStyle = '#cbd5e1';
        const step = Math.max(18, Math.round(Math.min(w, h) * 0.04));
        for (let y = step / 2; y < h; y += step) {
          for (let x = step / 2; x < w; x += step) {
            tCtx.beginPath();
            tCtx.arc(x, y, Math.max(2, step * 0.14), 0, Math.PI * 2);
            tCtx.fill();
          }
        }
      } else if (bgLayer.pattern === 'grid') {
        tCtx.fillStyle = '#f1f5f9';
        tCtx.fillRect(0, 0, w, h);
        tCtx.strokeStyle = '#cbd5e1';
        tCtx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.003));
        const step = Math.max(24, Math.round(Math.min(w, h) * 0.06));
        for (let x = 0; x < w; x += step) { tCtx.beginPath(); tCtx.moveTo(x, 0); tCtx.lineTo(x, h); tCtx.stroke(); }
        for (let y = 0; y < h; y += step) { tCtx.beginPath(); tCtx.moveTo(0, y); tCtx.lineTo(w, y); tCtx.stroke(); }
      } else {
        tCtx.fillStyle = '#0f172a';
        tCtx.fillRect(0, 0, w, h);
        tCtx.strokeStyle = 'rgba(96, 165, 250, 0.25)';
        const step = Math.max(20, Math.round(Math.min(w, h) * 0.05));
        tCtx.lineWidth = Math.max(3, step * 0.25);
        for (let x = -h; x < w + h; x += step) {
          tCtx.beginPath();
          tCtx.moveTo(x, 0);
          tCtx.lineTo(x + h, h);
          tCtx.stroke();
        }
      }
    }
    tCtx.restore();
  }

  function renderCanvas(target = canvas) {
    const w = workingCanvas.width;
    const h = workingCanvas.height;
    if (!w || !h) return;

    target.width = w;
    target.height = h;
    const tCtx = target.getContext('2d');
    tCtx.clearRect(0, 0, w, h);

    drawBackgroundLayer(tCtx, w, h);

    tCtx.save();
    tCtx.filter = buildCssFilter();
    if (state.straighten !== 0) {
      const rad = (state.straighten * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const scale = Math.max((w * cos + h * sin) / w, (w * sin + h * cos) / h);
      tCtx.translate(w / 2, h / 2);
      tCtx.rotate(rad);
      tCtx.scale(scale, scale);
      tCtx.drawImage(workingCanvas, -w / 2, -h / 2);
    } else {
      tCtx.drawImage(workingCanvas, 0, 0);
    }
    tCtx.restore();

    if (state.vignette > 0) {
      const grad = tCtx.createRadialGradient(
        w / 2, h / 2, Math.min(w, h) * 0.25,
        w / 2, h / 2, Math.max(w, h) * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(state.vignette / 100) * 0.85})`);
      tCtx.fillStyle = grad;
      tCtx.fillRect(0, 0, w, h);
    }

    if (!compareOverlay.hidden) {
      drawCompareOriginal();
    }
  }

  /** Bake current non-destructive filters/straighten/background into workingCanvas before pixel edits. */
  function bakeAdjustmentsIntoWorking(includeBg = true) {
    const baked = document.createElement('canvas');
    if (includeBg) {
      renderCanvas(baked);
      bgLayer.mode = 'transparent';
      syncNewBgUi('transparent');
    } else {
      const prevMode = bgLayer.mode;
      bgLayer.mode = 'transparent';
      renderCanvas(baked);
      bgLayer.mode = prevMode;
    }
    workingCanvas.width = baked.width;
    workingCanvas.height = baked.height;
    workingCanvas.getContext('2d').drawImage(baked, 0, 0);
    clearCanvasBuffer(baked);
    resetToneState();
  }

  // --- Rotate, Flip, Straighten ---
  function rotateWorking(deg) {
    pushUndoSnapshot();
    const w = workingCanvas.width;
    const h = workingCanvas.height;
    const temp = document.createElement('canvas');
    temp.width = h;
    temp.height = w;
    const tCtx = temp.getContext('2d');
    tCtx.translate(h / 2, w / 2);
    tCtx.rotate((deg * Math.PI) / 180);
    tCtx.drawImage(workingCanvas, -w / 2, -h / 2);
    workingCanvas.width = h;
    workingCanvas.height = w;
    workingCanvas.getContext('2d').drawImage(temp, 0, 0);
    clearCanvasBuffer(temp);
    syncDimensionInputs();
    renderCanvas();
  }

  function flipWorking(horizontal) {
    pushUndoSnapshot();
    const w = workingCanvas.width;
    const h = workingCanvas.height;
    const temp = document.createElement('canvas');
    temp.width = w;
    temp.height = h;
    const tCtx = temp.getContext('2d');
    tCtx.translate(horizontal ? w : 0, horizontal ? 0 : h);
    tCtx.scale(horizontal ? -1 : 1, horizontal ? 1 : -1);
    tCtx.drawImage(workingCanvas, 0, 0);
    workingCanvas.getContext('2d').clearRect(0, 0, w, h);
    workingCanvas.getContext('2d').drawImage(temp, 0, 0);
    clearCanvasBuffer(temp);
    renderCanvas();
  }

  rotateLeftBtn.addEventListener('click', () => rotateWorking(-90));
  rotateRightBtn.addEventListener('click', () => rotateWorking(90));
  flipHBtn.addEventListener('click', () => flipWorking(true));
  flipVBtn.addEventListener('click', () => flipWorking(false));

  let sliderSnapshotSaved = false;
  straightenRange.addEventListener('pointerdown', () => { sliderSnapshotSaved = false; });
  straightenRange.addEventListener('input', () => {
    if (!sliderSnapshotSaved) {
      pushUndoSnapshot();
      sliderSnapshotSaved = true;
    }
    state.straighten = Number(straightenRange.value);
    straightenVal.textContent = `${state.straighten}°`;
    renderCanvas();
  });

  // --- Crop Tool ---
  function updateCropBoxStyle() {
    cropBox.style.left = `${cropRect.x * 100}%`;
    cropBox.style.top = `${cropRect.y * 100}%`;
    cropBox.style.width = `${cropRect.w * 100}%`;
    cropBox.style.height = `${cropRect.h * 100}%`;
  }

  function enterCropMode() {
    setCompareMode(false);
    cropActive = true;
    cropRect = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
    if (cropAspect) enforceCropAspect('se');
    updateCropBoxStyle();
    cropOverlay.hidden = false;
    toggleCropBtn.hidden = true;
    applyCropBtn.hidden = false;
    cancelCropBtn.hidden = false;
  }

  function exitCropMode() {
    cropActive = false;
    cropOverlay.hidden = true;
    toggleCropBtn.hidden = false;
    applyCropBtn.hidden = true;
    cancelCropBtn.hidden = true;
  }

  function enforceCropAspect() {
    if (!cropAspect || !canvas.width || !canvas.height) return;
    const canvasRatio = canvas.width / canvas.height;
    const targetNormRatio = cropAspect / canvasRatio;
    cropRect.h = Math.min(0.9, cropRect.w / targetNormRatio);
    if (cropRect.y + cropRect.h > 1) cropRect.y = Math.max(0, 1 - cropRect.h);
  }

  toggleCropBtn.addEventListener('click', enterCropMode);
  cancelCropBtn.addEventListener('click', exitCropMode);

  cropAspectGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    for (const c of cropAspectGroup.querySelectorAll('.chip-btn')) c.classList.remove('active');
    btn.classList.add('active');
    cropAspect = btn.dataset.ratio === 'free' ? null : Number(btn.dataset.ratio);
    if (cropActive && cropAspect) {
      enforceCropAspect();
      updateCropBoxStyle();
    }
  });

  // Crop drag & resize
  let cropDrag = null;
  cropBox.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const handle = e.target.closest('.crop-handle')?.dataset.handle || 'move';
    const boxRect = cropOverlay.getBoundingClientRect();
    cropDrag = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      boxW: boxRect.width,
      boxH: boxRect.height,
      orig: { ...cropRect },
    };
    cropBox.setPointerCapture(e.pointerId);
  });

  cropBox.addEventListener('pointermove', (e) => {
    if (!cropDrag) return;
    const dx = (e.clientX - cropDrag.startX) / cropDrag.boxW;
    const dy = (e.clientY - cropDrag.startY) / cropDrag.boxH;
    const o = cropDrag.orig;
    const minSize = 0.08;

    if (cropDrag.handle === 'move') {
      cropRect.x = Math.max(0, Math.min(1 - o.w, o.x + dx));
      cropRect.y = Math.max(0, Math.min(1 - o.h, o.y + dy));
    } else {
      let { x, y, w, h } = o;
      if (cropDrag.handle.includes('e')) w = Math.max(minSize, Math.min(1 - x, o.w + dx));
      if (cropDrag.handle.includes('s')) h = Math.max(minSize, Math.min(1 - y, o.h + dy));
      if (cropDrag.handle.includes('w')) {
        const nx = Math.max(0, Math.min(o.x + o.w - minSize, o.x + dx));
        w = o.x + o.w - nx;
        x = nx;
      }
      if (cropDrag.handle.includes('n')) {
        const ny = Math.max(0, Math.min(o.y + o.h - minSize, o.y + dy));
        h = o.y + o.h - ny;
        y = ny;
      }
      cropRect = { x, y, w, h };
      if (cropAspect) enforceCropAspect();
    }
    updateCropBoxStyle();
  });

  cropBox.addEventListener('pointerup', () => { cropDrag = null; });
  cropBox.addEventListener('pointercancel', () => { cropDrag = null; });

  applyCropBtn.addEventListener('click', () => {
    pushUndoSnapshot();
    bakeAdjustmentsIntoWorking();
    const sx = Math.round(cropRect.x * workingCanvas.width);
    const sy = Math.round(cropRect.y * workingCanvas.height);
    const sw = Math.max(4, Math.round(cropRect.w * workingCanvas.width));
    const sh = Math.max(4, Math.round(cropRect.h * workingCanvas.height));

    const cropped = document.createElement('canvas');
    cropped.width = sw;
    cropped.height = sh;
    cropped.getContext('2d').drawImage(workingCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

    workingCanvas.width = sw;
    workingCanvas.height = sh;
    workingCanvas.getContext('2d').drawImage(cropped, 0, 0);
    clearCanvasBuffer(cropped);

    exitCropMode();
    syncDimensionInputs();
    renderCanvas();
    showToast(`Cropped to ${sw} × ${sh} px.`, 'success');
  });

  // --- Resize ---
  resizeWInput.addEventListener('input', () => {
    if (!lockAspectCheckbox.checked || !workingCanvas.width) return;
    const w = Math.max(1, Number(resizeWInput.value) || 1);
    resizeHInput.value = Math.max(1, Math.round((w * workingCanvas.height) / workingCanvas.width));
  });
  resizeHInput.addEventListener('input', () => {
    if (!lockAspectCheckbox.checked || !workingCanvas.height) return;
    const h = Math.max(1, Number(resizeHInput.value) || 1);
    resizeWInput.value = Math.max(1, Math.round((h * workingCanvas.width) / workingCanvas.height));
  });

  function applyResize(targetW, targetH) {
    const w = Math.max(1, Math.min(12000, Math.round(targetW)));
    const h = Math.max(1, Math.min(12000, Math.round(targetH)));
    pushUndoSnapshot();
    const temp = document.createElement('canvas');
    temp.width = w;
    temp.height = h;
    const tCtx = temp.getContext('2d');
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = 'high';
    tCtx.drawImage(workingCanvas, 0, 0, w, h);

    workingCanvas.width = w;
    workingCanvas.height = h;
    workingCanvas.getContext('2d').drawImage(temp, 0, 0);
    clearCanvasBuffer(temp);
    syncDimensionInputs();
    renderCanvas();
    showToast(`Resized to ${w} × ${h} px.`, 'success');
  }

  applyResizeBtn.addEventListener('click', () => {
    applyResize(Number(resizeWInput.value) || workingCanvas.width, Number(resizeHInput.value) || workingCanvas.height);
  });

  document.querySelectorAll('.resize-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!workingCanvas.width) return;
      if (btn.dataset.scale) {
        const s = Number(btn.dataset.scale);
        applyResize(workingCanvas.width * s, workingCanvas.height * s);
      } else if (btn.dataset.w) {
        const nw = Number(btn.dataset.w);
        const nh = Math.round((nw * workingCanvas.height) / workingCanvas.width);
        applyResize(nw, nh);
      }
    });
  });

  // --- Color Adjustments & Presets ---
  Object.entries(adjControls).forEach(([key, input]) => {
    if (key === 'invert') {
      input.addEventListener('change', () => {
        pushUndoSnapshot();
        state.invert = input.checked;
        renderCanvas();
      });
      return;
    }
    let pushed = false;
    input.addEventListener('pointerdown', () => { pushed = false; });
    input.addEventListener('input', () => {
      if (!pushed) {
        pushUndoSnapshot();
        pushed = true;
      }
      state[key] = Number(input.value);
      syncToneControls();
      renderCanvas();
    });
  });

  filterPresetsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    const preset = FILTER_PRESETS[btn.dataset.preset];
    if (!preset) return;
    pushUndoSnapshot();
    for (const c of filterPresetsEl.querySelectorAll('.chip-btn')) c.classList.remove('active');
    btn.classList.add('active');
    state = { ...state, ...preset };
    syncToneControls();
    renderCanvas();
  });

  resetAdjBtn.addEventListener('click', () => {
    pushUndoSnapshot();
    state = { ...state, ...FILTER_PRESETS.none };
    for (const c of filterPresetsEl.querySelectorAll('.chip-btn')) {
      c.classList.toggle('active', c.dataset.preset === 'none');
    }
    syncToneControls();
    renderCanvas();
  });

  // --- Compare Original vs Edited ---
  function drawCompareOriginal() {
    if (!originalCanvas.width) return;
    compareOriginalCanvas.width = canvas.width;
    compareOriginalCanvas.height = canvas.height;
    const cCtx = compareOriginalCanvas.getContext('2d');
    cCtx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / originalCanvas.width, canvas.height / originalCanvas.height);
    const dw = originalCanvas.width * scale;
    const dh = originalCanvas.height * scale;
    cCtx.drawImage(originalCanvas, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
  }

  function setCompareMode(enabled) {
    compareBtn.setAttribute('aria-pressed', String(enabled));
    compareOverlay.hidden = !enabled;
    if (enabled) {
      exitCropMode();
      drawCompareOriginal();
      compareOverlay.style.setProperty('--compare-pos', `${compareSlider.value}%`);
    }
  }

  compareBtn.addEventListener('click', () => {
    setCompareMode(compareOverlay.hidden);
  });

  compareSlider.addEventListener('input', () => {
    compareOverlay.style.setProperty('--compare-pos', `${compareSlider.value}%`);
  });

  // --- Drawing, Shapes, Blur Redact & Eyedropper ---
  markupToolGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    for (const c of markupToolGroup.querySelectorAll('.chip-btn')) c.classList.remove('active');
    btn.classList.add('active');
    bgTouchupGroup?.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
    activeTool = btn.dataset.tool;
    stage.classList.toggle('eyedropper-active', false);
  });

  bgTouchupGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    const isSame = btn.classList.contains('active');
    bgTouchupGroup.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
    if (isSame) {
      activeTool = 'none';
      stage.classList.remove('eyedropper-active');
      return;
    }
    btn.classList.add('active');
    activeTool = btn.dataset.bgtool;
    stage.classList.add('eyedropper-active');
    if (activeTool === 'wand') {
      showToast('Click any background area on the image to remove it.', 'info');
    } else if (activeTool === 'bg-erase') {
      showToast('Paint over areas you want to make transparent.', 'info');
    } else if (activeTool === 'bg-restore') {
      showToast('Paint over areas to restore the original pixels.', 'info');
    }
  });

  bgBrushSizeInput?.addEventListener('input', () => {
    if (bgBrushSizeVal) bgBrushSizeVal.textContent = `${bgBrushSizeInput.value}px`;
  });

  pickBgColorBtn.addEventListener('click', () => {
    bgTouchupGroup?.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
    activeTool = 'eyedropper';
    stage.classList.add('eyedropper-active');
    showToast('Click any pixel on the image to pick its color.', 'info');
  });

  function canvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function applyBgBrushAt(pt, mode) {
    const wCtx = workingCanvas.getContext('2d');
    const radius = Math.max(3, (Number(bgBrushSizeInput?.value) || 26) / 2);
    wCtx.save();
    if (mode === 'bg-erase') {
      wCtx.globalCompositeOperation = 'destination-out';
      wCtx.beginPath();
      wCtx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      wCtx.fill();
    } else if (mode === 'bg-restore' && originalCanvas.width > 0) {
      wCtx.beginPath();
      wCtx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      wCtx.clip();
      wCtx.drawImage(originalCanvas, 0, 0, workingCanvas.width, workingCanvas.height);
    }
    wCtx.restore();
  }

  let drawSession = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (activeTool === 'none') return;
    const pt = canvasCoords(e);

    if (activeTool === 'eyedropper') {
      const px = ctx.getImageData(Math.floor(pt.x), Math.floor(pt.y), 1, 1).data;
      const hex = `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      bgKeyColorInput.value = hex;
      activeTool = 'none';
      stage.classList.remove('eyedropper-active');
      showToast(`Picked color ${hex.toUpperCase()}`, 'success');
      return;
    }

    if (activeTool === 'wand') {
      pushUndoSnapshot();
      bakeAdjustmentsIntoWorking(false);
      const count = magicWandRemove(workingCanvas, pt.x, pt.y, Number(bgToleranceInput.value) || 34);
      renderCanvas();
      showToast(count > 0 ? `Removed connected region (${count.toLocaleString()} px).` : 'Clicked pixel was already transparent.', 'success');
      return;
    }

    if (activeTool === 'bg-erase' || activeTool === 'bg-restore') {
      pushUndoSnapshot();
      bakeAdjustmentsIntoWorking(false);
      applyBgBrushAt(pt, activeTool);
      renderCanvas();
      drawSession = { tool: activeTool, last: pt, snapshot: null };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    pushUndoSnapshot();
    bakeAdjustmentsIntoWorking();
    drawSession = {
      tool: activeTool,
      start: pt,
      last: pt,
      snapshot: cloneCanvas(workingCanvas),
      color: brushColorInput.value,
      size: Math.max(1, Number(brushSizeInput.value) || 6),
    };
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drawSession) return;
    const pt = canvasCoords(e);
    const wCtx = workingCanvas.getContext('2d');

    if (drawSession.tool === 'bg-erase' || drawSession.tool === 'bg-restore') {
      const dist = Math.hypot(pt.x - drawSession.last.x, pt.y - drawSession.last.y);
      const steps = Math.max(1, Math.ceil(dist / 4));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        applyBgBrushAt({
          x: drawSession.last.x + (pt.x - drawSession.last.x) * t,
          y: drawSession.last.y + (pt.y - drawSession.last.y) * t,
        }, drawSession.tool);
      }
      drawSession.last = pt;
      renderCanvas();
      return;
    }

    if (drawSession.tool === 'pen') {
      wCtx.strokeStyle = drawSession.color;
      wCtx.lineWidth = drawSession.size;
      wCtx.lineCap = 'round';
      wCtx.lineJoin = 'round';
      wCtx.beginPath();
      wCtx.moveTo(drawSession.last.x, drawSession.last.y);
      wCtx.lineTo(pt.x, pt.y);
      wCtx.stroke();
      drawSession.last = pt;
    } else {
      wCtx.clearRect(0, 0, workingCanvas.width, workingCanvas.height);
      wCtx.drawImage(drawSession.snapshot, 0, 0);
      const x = Math.min(drawSession.start.x, pt.x);
      const y = Math.min(drawSession.start.y, pt.y);
      const w = Math.abs(pt.x - drawSession.start.x);
      const h = Math.abs(pt.y - drawSession.start.y);

      if (drawSession.tool === 'rect') {
        wCtx.strokeStyle = drawSession.color;
        wCtx.lineWidth = drawSession.size;
        wCtx.strokeRect(x, y, w, h);
      } else if (drawSession.tool === 'arrow') {
        drawArrow(wCtx, drawSession.start.x, drawSession.start.y, pt.x, pt.y, drawSession.color, drawSession.size);
      } else if (drawSession.tool === 'redact' && w > 4 && h > 4) {
        pixelateRegion(wCtx, drawSession.snapshot, x, y, w, h, Math.max(8, drawSession.size * 2));
      }
    }
    renderCanvas();
  });

  function endDrawSession() {
    if (!drawSession) return;
    if (drawSession.snapshot) clearCanvasBuffer(drawSession.snapshot);
    drawSession = null;
  }
  canvas.addEventListener('pointerup', endDrawSession);
  canvas.addEventListener('pointercancel', endDrawSession);

  function drawArrow(c, x1, y1, x2, y2, color, width) {
    const headLen = Math.max(14, width * 3);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = width;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();

    c.beginPath();
    c.moveTo(x2, y2);
    c.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    c.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    c.closePath();
    c.fill();
  }

  function pixelateRegion(targetCtx, srcCanvas, x, y, w, h, blockSize) {
    const sw = Math.max(1, Math.floor(w / blockSize));
    const sh = Math.max(1, Math.floor(h / blockSize));
    const tiny = document.createElement('canvas');
    tiny.width = sw;
    tiny.height = sh;
    tiny.getContext('2d').drawImage(srcCanvas, x, y, w, h, 0, 0, sw, sh);
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = false;
    targetCtx.drawImage(tiny, 0, 0, sw, sh, x, y, w, h);
    targetCtx.restore();
    clearCanvasBuffer(tiny);
  }

  // --- Text / Watermark ---
  applyTextBtn.addEventListener('click', () => {
    const text = watermarkTextInput.value.trim();
    if (!text) {
      showToast('Enter text or watermark content first.', 'error');
      return;
    }
    pushUndoSnapshot();
    bakeAdjustmentsIntoWorking();
    const wCtx = workingCanvas.getContext('2d');
    const size = Math.max(12, Number(watermarkSizeInput.value) || 42);
    const opacity = Math.min(1, Math.max(0.1, (Number(watermarkOpacityInput.value) || 85) / 100));

    wCtx.save();
    wCtx.globalAlpha = opacity;
    wCtx.fillStyle = watermarkColorInput.value;
    wCtx.font = `700 ${size}px 'Plus Jakarta Sans', Inter, sans-serif`;
    wCtx.shadowColor = 'rgba(0,0,0,0.45)';
    wCtx.shadowBlur = Math.max(2, size * 0.12);

    const pad = Math.max(20, size * 0.6);
    const pos = watermarkPosSelect.value;

    if (pos === 'tile') {
      wCtx.textAlign = 'center';
      wCtx.textBaseline = 'middle';
      const stepX = Math.max(size * 5, wCtx.measureText(text).width + size * 2);
      const stepY = size * 3.5;
      for (let y = 0; y < workingCanvas.height + stepY; y += stepY) {
        for (let x = 0; x < workingCanvas.width + stepX; x += stepX) {
          wCtx.save();
          wCtx.translate(x, y);
          wCtx.rotate(-Math.PI / 6);
          wCtx.fillText(text, 0, 0);
          wCtx.restore();
        }
      }
    } else {
      let x = workingCanvas.width / 2;
      let y = workingCanvas.height / 2;
      wCtx.textAlign = 'center';
      wCtx.textBaseline = 'middle';
      if (pos.includes('left')) { x = pad; wCtx.textAlign = 'left'; }
      if (pos.includes('right')) { x = workingCanvas.width - pad; wCtx.textAlign = 'right'; }
      if (pos.includes('top')) { y = pad; wCtx.textBaseline = 'top'; }
      if (pos.includes('bottom')) { y = workingCanvas.height - pad; wCtx.textBaseline = 'bottom'; }
      wCtx.fillText(text, x, y);
    }

    wCtx.restore();
    renderCanvas();
    showToast('Text watermark applied.', 'success');
  });

  // --- Background Remover & Live New Background Studio ---
  function hasTransparency(c) {
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] < 245) return true;
    }
    return false;
  }

  function autoRemoveEdges(silent = false) {
    if (!workingCanvas.width) return;
    pushUndoSnapshot();
    bakeAdjustmentsIntoWorking(false);
    const tol = Math.max(5, Number(bgToleranceInput.value) || 34);
    const removed = autoRemoveBackground(workingCanvas, tol);
    renderCanvas();
    if (!silent) {
      showToast(
        removed > 0
          ? 'Background removed! Try Magic Wand / Erase Brush for any inner spots, or pick a New Background.'
          : 'Outer edges varied too much — try Magic Wand (click background) or AI Cutout.',
        removed > 0 ? 'success' : 'info'
      );
    }
    return removed;
  }

  bgToleranceInput.addEventListener('input', () => {
    if (bgToleranceVal) bgToleranceVal.textContent = bgToleranceInput.value;
  });

  autoEdgeBgBtn?.addEventListener('click', () => autoRemoveEdges(false));

  restoreBgBtn?.addEventListener('click', () => {
    if (!originalCanvas.width) return;
    pushUndoSnapshot();
    workingCanvas.width = originalCanvas.width;
    workingCanvas.height = originalCanvas.height;
    workingCanvas.getContext('2d').drawImage(originalCanvas, 0, 0);
    bgLayer.mode = 'transparent';
    syncNewBgUi('transparent');
    renderCanvas();
    showToast('Original background restored.', 'info');
  });

  removeColorBgBtn.addEventListener('click', () => {
    if (!workingCanvas.width) return;
    pushUndoSnapshot();
    bakeAdjustmentsIntoWorking(false);
    removeGlobalColor(workingCanvas, bgKeyColorInput.value, Number(bgToleranceInput.value) || 34);
    renderCanvas();
    showToast('Picked color removed.', 'success');
  });

  let cachedBgRemovalMod = null;
  aiRemoveBgBtn.addEventListener('click', async () => {
    if (!workingCanvas.width) return;
    aiRemoveBgBtn.disabled = true;
    aiBgProgress.hidden = false;
    aiProgressBar.value = 5;
    aiProgressLabel.textContent = 'Loading on-device AI model (~40 MB)…';

    try {
      if (!cachedBgRemovalMod) {
        cachedBgRemovalMod = await import('https://esm.sh/@imgly/background-removal@1.5.5');
      }
      const removeBackground = cachedBgRemovalMod.removeBackground || cachedBgRemovalMod.default;
      if (typeof removeBackground !== 'function') {
        throw new Error('AI background removal module did not initialize.');
      }

      const inputBlob = await new Promise((r) => workingCanvas.toBlob(r, 'image/png'));
      const resultBlob = await removeBackground(inputBlob, {
        device: 'cpu',
        model: 'isnet_quint8',
        progress: (key, current, total) => {
          if (total > 0) {
            const pct = Math.min(99, Math.round((current / total) * 100));
            aiProgressBar.value = pct;
            aiProgressLabel.textContent = key?.includes('fetch')
              ? `Downloading AI model (${pct}%)…`
              : `Segmenting subject (${pct}%)…`;
          }
        },
      });

      const cutoutImg = await loadImageFromFile(resultBlob);
      pushUndoSnapshot();
      bakeAdjustmentsIntoWorking(false);
      const wCtx = workingCanvas.getContext('2d');
      wCtx.clearRect(0, 0, workingCanvas.width, workingCanvas.height);
      wCtx.drawImage(cutoutImg, 0, 0, workingCanvas.width, workingCanvas.height);
      renderCanvas();
      showToast('AI background cutout complete!', 'success');
    } catch (err) {
      console.error(err);
      showToast('AI cutout failed (offline or blocked). Use Auto Remove BG or Magic Wand.', 'error', 5000);
    } finally {
      aiRemoveBgBtn.disabled = false;
      aiBgProgress.hidden = true;
    }
  });

  function syncNewBgUi(mode) {
    newBgModeGroup?.querySelectorAll('.chip-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bgmode === mode);
    });
    if (bgPanelSolid) bgPanelSolid.hidden = mode !== 'solid';
    if (bgPanelGradient) bgPanelGradient.hidden = mode !== 'gradient';
    if (bgPanelImage) bgPanelImage.hidden = mode !== 'image' && mode !== 'pattern';
  }

  function ensureCutoutBeforeNewBg() {
    if (workingCanvas.width && !hasTransparency(workingCanvas)) {
      autoRemoveEdges(true);
      showToast('Auto-removed outer background so your new background is visible.', 'info');
    }
  }

  newBgModeGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    const mode = btn.dataset.bgmode;
    syncNewBgUi(mode);
    if (mode === 'transparent') {
      bgLayer.mode = 'transparent';
    } else if (mode === 'solid') {
      ensureCutoutBeforeNewBg();
      bgLayer.mode = 'solid';
    } else if (mode === 'gradient') {
      ensureCutoutBeforeNewBg();
      bgLayer.mode = 'gradient';
    } else if (mode === 'image') {
      ensureCutoutBeforeNewBg();
      bgLayer.mode = bgImageCanvas.width > 0 ? 'image' : 'pattern';
    }
    renderCanvas();
  });

  document.getElementById('editor-bg-swatches')?.addEventListener('click', (e) => {
    const sw = e.target.closest('.swatch-btn');
    if (!sw) return;
    ensureCutoutBeforeNewBg();
    document.querySelectorAll('#editor-bg-swatches .swatch-btn').forEach((b) => b.classList.remove('active'));
    sw.classList.add('active');
    bgLayer.mode = 'solid';
    bgLayer.color1 = sw.dataset.color;
    bgFillColor1.value = sw.dataset.color;
    syncNewBgUi('solid');
    renderCanvas();
  });

  bgFillColor1?.addEventListener('input', () => {
    ensureCutoutBeforeNewBg();
    bgLayer.mode = 'solid';
    bgLayer.color1 = bgFillColor1.value;
    syncNewBgUi('solid');
    renderCanvas();
  });

  document.getElementById('editor-grad-swatches')?.addEventListener('click', (e) => {
    const sw = e.target.closest('.swatch-btn');
    if (!sw) return;
    ensureCutoutBeforeNewBg();
    bgLayer.mode = 'gradient';
    bgLayer.gradC1 = sw.dataset.c1;
    bgLayer.gradC2 = sw.dataset.c2;
    bgGradC1.value = sw.dataset.c1;
    bgGradC2.value = sw.dataset.c2;
    syncNewBgUi('gradient');
    renderCanvas();
  });

  [bgGradC1, bgGradC2].forEach((el) => {
    el?.addEventListener('input', () => {
      ensureCutoutBeforeNewBg();
      bgLayer.mode = 'gradient';
      bgLayer.gradC1 = bgGradC1.value;
      bgLayer.gradC2 = bgGradC2.value;
      renderCanvas();
    });
  });

  bgGradAngle?.addEventListener('input', () => {
    bgLayer.gradAngle = Number(bgGradAngle.value);
    if (bgGradAngleVal) bgGradAngleVal.textContent = `${bgLayer.gradAngle}°`;
    if (bgLayer.mode === 'gradient') renderCanvas();
  });

  bgImageBtn?.addEventListener('click', () => bgImageInput.click());
  bgImageInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    bgImageInput.value = '';
    if (!file) return;
    try {
      const img = await loadImageFromFile(file);
      bgImageCanvas.width = img.naturalWidth || img.width;
      bgImageCanvas.height = img.naturalHeight || img.height;
      bgImageCanvas.getContext('2d').drawImage(img, 0, 0);
      ensureCutoutBeforeNewBg();
      bgLayer.mode = 'image';
      syncNewBgUi('image');
      renderCanvas();
      showToast('New background photo applied!', 'success');
    } catch (err) {
      showToast(err.message || 'Could not load background photo.', 'error');
    }
  });

  bgBackdropPresets?.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    ensureCutoutBeforeNewBg();
    bgLayer.mode = 'pattern';
    bgLayer.pattern = btn.dataset.backdrop;
    syncNewBgUi('image');
    renderCanvas();
  });

  bgBlurRange?.addEventListener('input', () => {
    bgLayer.blur = Number(bgBlurRange.value);
    if (bgBlurVal) bgBlurVal.textContent = `${bgLayer.blur}px`;
    if (bgLayer.mode === 'image' || bgLayer.mode === 'pattern') renderCanvas();
  });

  // --- Export & Compression ---
  function updateExportUiVisibility() {
    const fmt = exportFormatSelect.value;
    const supportsQuality = ['auto', 'image/jpeg', 'image/jpeg:jpeg', 'image/webp', 'image/avif'].includes(fmt);
    const supportsTarget = ['auto', 'image/jpeg', 'image/jpeg:jpeg', 'image/webp', 'image/avif', 'image/png'].includes(fmt);
    exportQualityWrap.hidden = !supportsQuality;
    exportTargetWrap.hidden = !supportsTarget;
  }

  exportFormatSelect.addEventListener('change', updateExportUiVisibility);
  exportQualityRange.addEventListener('input', () => {
    exportQualityVal.textContent = `${exportQualityRange.value}%`;
  });
  useTargetKbCheckbox.addEventListener('change', () => {
    targetKbControls.hidden = !useTargetKbCheckbox.checked;
  });
  targetKbInput.addEventListener('input', () => {
    targetKbVal.textContent = `${targetKbInput.value} KB`;
  });

  toolbarExportBtn?.addEventListener('click', () => exportProcessBtn.click());

  exportProcessBtn.addEventListener('click', async () => {
    if (!workingCanvas.width) return;
    exportProcessBtn.disabled = true;
    if (toolbarExportBtn) toolbarExportBtn.disabled = true;
    exportProcessBtn.textContent = 'Processing…';

    try {
      const fmt = exportFormatSelect.value;
      const quality = Number(exportQualityRange.value) / 100;
      const targetKB = useTargetKbCheckbox.checked ? Number(targetKbInput.value) : null;

      let outMime = fmt;
      let analysisNote = '';
      if (fmt === 'auto' || (targetKB && ['image/jpeg', 'image/jpeg:jpeg', 'image/webp', 'image/avif', 'image/png'].includes(fmt))) {
        const res = await intelligentCompress(canvas, { preferredMime: fmt, targetKB, quality });
        processedBlob = res.blob;
        outMime = res.mime;
        analysisNote = ` · Smart (${res.analysis.contentType}${res.analysis.hasAlpha ? '+alpha' : ''})`;
      } else {
        processedBlob = await encodeCanvas(canvas, fmt, quality, targetKB);
      }
      const ext = extensionForMime(outMime);
      const base = stripExtension(currentFileMeta?.name || 'image');
      processedFilename = `${base}-edited.${ext}`;

      const origSize = currentFileMeta?.size || processedBlob.size;
      const deltaPct = Math.round(((origSize - processedBlob.size) / origSize) * 100);
      const deltaLabel = deltaPct >= 0 ? `${deltaPct}% smaller` : `${Math.abs(deltaPct)}% larger`;

      resultStats.textContent = `${processedFilename} · ${formatBytes(processedBlob.size)} (${deltaLabel} than original)${analysisNote}`;
      estSizeChip.textContent = `Output: ${formatBytes(processedBlob.size)}`;
      estSizeChip.hidden = false;
      showElement(resultCard);
      resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

      // Trigger immediate file download when user clicks Export & Download
      triggerDownload(processedBlob, processedFilename, () => {
        if (autoClearCheckbox.checked) {
          clearEditorState();
          showToast('Downloaded and wiped image from browser memory.', 'success');
        }
      });
      showToast(`Downloading ${processedFilename}…`, 'success');
    } catch (err) {
      showToast(err.message || 'Export failed.', 'error');
    } finally {
      exportProcessBtn.disabled = false;
      if (toolbarExportBtn) toolbarExportBtn.disabled = false;
      exportProcessBtn.textContent = 'Export & Download';
    }
  });

  downloadBtn.addEventListener('click', () => {
    if (!processedBlob) return;
    triggerDownload(processedBlob, processedFilename, () => {
      if (autoClearCheckbox.checked) {
        clearEditorState();
        showToast('Downloaded and wiped image from browser memory.', 'success');
      }
    });
  });

  function clearEditorState() {
    clearCanvasBuffer(originalCanvas);
    clearCanvasBuffer(workingCanvas);
    clearCanvasBuffer(bgImageCanvas);
    clearCanvasBuffer(canvas);
    clearCanvasBuffer(compareOriginalCanvas);
    bgLayer.mode = 'transparent';
    syncNewBgUi('transparent');
    activeTool = 'none';
    stage.classList.remove('eyedropper-active');
    bgTouchupGroup?.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
    markupToolGroup.querySelectorAll('.chip-btn').forEach((b) => b.classList.toggle('active', b.dataset.tool === 'none'));
    filterPresetsEl.querySelectorAll('.chip-btn').forEach((b) => b.classList.toggle('active', b.dataset.preset === 'none'));
    estSizeChip.hidden = true;
    for (const s of undoStack) clearCanvasBuffer(s.pixels);
    for (const s of redoStack) clearCanvasBuffer(s.pixels);
    undoStack = [];
    redoStack = [];
    currentFileMeta = null;
    processedBlob = null;
    processedFilename = '';
    fileInput.value = '';
    exitCropMode();
    setCompareMode(false);
    resultCard.hidden = true;
    workspace.hidden = true;
    showElement(dropzone);
    updateHistoryButtons();
  }

  clearFileBtn.addEventListener('click', () => {
    clearEditorState();
    showToast('Cleared image from browser memory.', 'info');
  });

  registerCleanupHandler(clearEditorState);
  updateExportUiVisibility();
}
