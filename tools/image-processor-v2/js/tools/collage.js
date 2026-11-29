import {
  clearCanvasBuffer,
  createTrackedUrl,
  encodeCanvas,
  extensionForMime,
  loadImageFromFile,
  registerCleanupHandler,
  revokeTrackedUrl,
  triggerDownload,
} from '../core/memory-manager.js';
import { showToast } from '../core/ui.js';

const ASPECT_SIZES = {
  '1:1': [1800, 1800],
  '4:5': [1600, 2000],
  '16:9': [1920, 1080],
  '9:16': [1080, 1920],
  '3:2': [1800, 1200],
};

export function initCollageTool() {
  const fileInput = document.getElementById('collage-file-input');
  const addBtn = document.getElementById('collage-add-btn');
  const emptyAddBtn = document.getElementById('collage-empty-add-btn');
  const shuffleBtn = document.getElementById('collage-shuffle-btn');
  const clearBtn = document.getElementById('collage-clear-btn');
  const emptyEl = document.getElementById('collage-empty');
  const stageWrap = emptyEl.parentElement;
  const canvas = document.getElementById('collage-canvas');
  const ctx = canvas.getContext('2d');
  const stripEl = document.getElementById('collage-cell-strip');

  const templateSelect = document.getElementById('collage-template');
  const aspectSelect = document.getElementById('collage-aspect');
  const gapRange = document.getElementById('collage-gap');
  const gapVal = document.getElementById('collage-gap-val');
  const padRange = document.getElementById('collage-padding');
  const padVal = document.getElementById('collage-padding-val');
  const radiusRange = document.getElementById('collage-radius');
  const radiusVal = document.getElementById('collage-radius-val');
  const bgInput = document.getElementById('collage-bg');
  const fitSelect = document.getElementById('collage-fit');
  const exportFormatSelect = document.getElementById('collage-export-format');
  const downloadBtn = document.getElementById('collage-download-btn');

  /** @type {Array<{id: string, img: HTMLImageElement, thumbUrl: string, rot: number}>} */
  let items = [];

  addBtn.addEventListener('click', () => fileInput.click());
  emptyAddBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) addImages(e.target.files);
    fileInput.value = '';
  });

  stageWrap.addEventListener('dragover', (e) => e.preventDefault());
  stageWrap.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files?.length) addImages(e.dataTransfer.files);
  });

  async function addImages(fileList) {
    const files = Array.from(fileList).filter((f) =>
      f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|cur|tiff?|heic|heif|tga|ppm|pgm)$/i.test(f.name)
    );
    if (files.length === 0) {
      showToast('Please select valid image files.', 'error');
      return;
    }
    for (const file of files.slice(0, 12 - items.length)) {
      try {
        const img = await loadImageFromFile(file);
        const tCanvas = document.createElement('canvas');
        const tw = 84;
        const th = Math.max(42, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * tw));
        tCanvas.width = tw;
        tCanvas.height = th;
        tCanvas.getContext('2d').drawImage(img, 0, 0, tw, th);
        const thumbBlob = await new Promise((r) => tCanvas.toBlob(r, 'image/png'));
        clearCanvasBuffer(tCanvas);
        items.push({
          id: `${Date.now()}-${Math.random()}`,
          img,
          thumbUrl: createTrackedUrl(thumbBlob || file),
          rot: 0,
        });
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
    syncUi();
    renderCollage();
  }

  function computeRects(count, w, h, pad, gap, template) {
    const innerW = Math.max(10, w - pad * 2);
    const innerH = Math.max(10, h - pad * 2);
    const rects = [];

    const gridLayout = (cols, rows) => {
      const cellW = (innerW - gap * (cols - 1)) / cols;
      const cellH = (innerH - gap * (rows - 1)) / rows;
      let idx = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (idx >= count) return;
          rects.push({
            x: pad + c * (cellW + gap),
            y: pad + r * (cellH + gap),
            w: cellW,
            h: cellH,
          });
          idx++;
        }
      }
    };

    if (count === 1) {
      rects.push({ x: pad, y: pad, w: innerW, h: innerH });
      return rects;
    }

    let resolved = template;
    if (resolved === 'auto') {
      if (count === 2) resolved = '2-cols';
      else if (count === 3) resolved = 'hero-left';
      else if (count === 4) resolved = '2x2';
      else if (count <= 6) resolved = '3x2';
      else if (count <= 9) resolved = '3x3';
      else resolved = '4x3';
    }

    switch (resolved) {
      case '2-cols':
        gridLayout(2, Math.ceil(count / 2));
        break;
      case '3-cols':
        gridLayout(3, Math.ceil(count / 3));
        break;
      case '2-rows':
        gridLayout(Math.ceil(count / 2), 2);
        break;
      case '2x2':
        gridLayout(2, 2);
        break;
      case '3x2':
        gridLayout(3, 2);
        break;
      case '3x3':
        gridLayout(3, 3);
        break;
      case '4x3':
        gridLayout(4, 3);
        break;
      case 'strip-h':
        gridLayout(count, 1);
        break;
      case 'strip-v':
        gridLayout(1, count);
        break;
      case 'hero-left': {
        const leftW = (innerW - gap) * 0.56;
        const rightW = innerW - gap - leftW;
        rects.push({ x: pad, y: pad, w: leftW, h: innerH });
        const sideCount = count - 1;
        const cellH = (innerH - gap * (sideCount - 1)) / sideCount;
        for (let i = 0; i < sideCount; i++) {
          rects.push({
            x: pad + leftW + gap,
            y: pad + i * (cellH + gap),
            w: rightW,
            h: cellH,
          });
        }
        break;
      }
      case 'hero-top': {
        const topH = (innerH - gap) * 0.56;
        const botH = innerH - gap - topH;
        rects.push({ x: pad, y: pad, w: innerW, h: topH });
        const sideCount = count - 1;
        const cellW = (innerW - gap * (sideCount - 1)) / sideCount;
        for (let i = 0; i < sideCount; i++) {
          rects.push({
            x: pad + i * (cellW + gap),
            y: pad + topH + gap,
            w: cellW,
            h: botH,
          });
        }
        break;
      }
      default:
        gridLayout(2, Math.ceil(count / 2));
    }
    return rects;
  }

  function roundedRectPath(c, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  function renderCollage() {
    if (items.length === 0) return;
    const [w, h] = ASPECT_SIZES[aspectSelect.value] || [1800, 1800];
    const gap = Number(gapRange.value);
    const pad = Number(padRange.value);
    const radius = Number(radiusRange.value);
    const fit = fitSelect.value;

    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = bgInput.value;
    ctx.fillRect(0, 0, w, h);

    const rects = computeRects(items.length, w, h, pad, gap, templateSelect.value);
    rects.forEach((box, idx) => {
      const item = items[idx];
      if (!item) return;

      ctx.save();
      roundedRectPath(ctx, box.x, box.y, box.w, box.h, radius);
      ctx.clip();

      const img = item.img;
      const rotated = item.rot % 180 !== 0;
      const iw = rotated ? img.naturalHeight : img.naturalWidth;
      const ih = rotated ? img.naturalWidth : img.naturalHeight;

      const scale = fit === 'cover'
        ? Math.max(box.w / iw, box.h / ih)
        : Math.min(box.w / iw, box.h / ih);
      const dw = iw * scale;
      const dh = ih * scale;

      ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
      ctx.rotate((item.rot * Math.PI) / 180);
      const drawW = rotated ? dh : dw;
      const drawH = rotated ? dw : dh;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    });
  }

  function syncUi() {
    const has = items.length > 0;
    emptyEl.hidden = has;
    canvas.hidden = !has;
    stripEl.hidden = !has;
    shuffleBtn.hidden = items.length < 2;
    clearBtn.hidden = !has;
    downloadBtn.disabled = !has;

    stripEl.innerHTML = '';
    items.forEach((item, index) => {
      const card = document.createElement('div');
      card.className = 'collage-thumb-card';

      const thumb = document.createElement('img');
      thumb.src = item.thumbUrl;
      thumb.alt = `Collage photo ${index + 1}`;

      const leftBtn = document.createElement('button');
      leftBtn.type = 'button';
      leftBtn.className = 'btn btn-ghost btn-sm';
      leftBtn.textContent = '←';
      leftBtn.disabled = index === 0;
      leftBtn.setAttribute('aria-label', `Move photo ${index + 1} left`);
      leftBtn.addEventListener('click', () => {
        [items[index - 1], items[index]] = [items[index], items[index - 1]];
        syncUi();
        renderCollage();
      });

      const rotBtn = document.createElement('button');
      rotBtn.type = 'button';
      rotBtn.className = 'btn btn-ghost btn-sm';
      rotBtn.textContent = '↻';
      rotBtn.setAttribute('aria-label', `Rotate photo ${index + 1}`);
      rotBtn.addEventListener('click', () => {
        item.rot = (item.rot + 90) % 360;
        renderCollage();
      });

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-ghost btn-sm';
      rmBtn.textContent = '✕';
      rmBtn.setAttribute('aria-label', `Remove photo ${index + 1}`);
      rmBtn.addEventListener('click', () => {
        revokeTrackedUrl(item.thumbUrl);
        items.splice(index, 1);
        syncUi();
        renderCollage();
      });

      card.append(thumb, leftBtn, rotBtn, rmBtn);
      stripEl.appendChild(card);
    });
  }

  shuffleBtn.addEventListener('click', () => {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    syncUi();
    renderCollage();
  });

  [templateSelect, aspectSelect, bgInput, fitSelect].forEach((el) => {
    el.addEventListener('change', renderCollage);
    el.addEventListener('input', renderCollage);
  });

  gapRange.addEventListener('input', () => {
    gapVal.textContent = `${gapRange.value}px`;
    renderCollage();
  });
  padRange.addEventListener('input', () => {
    padVal.textContent = `${padRange.value}px`;
    renderCollage();
  });
  radiusRange.addEventListener('input', () => {
    radiusVal.textContent = `${radiusRange.value}px`;
    renderCollage();
  });

  downloadBtn.addEventListener('click', async () => {
    if (items.length === 0) return;
    downloadBtn.disabled = true;
    downloadBtn.textContent = 'Exporting…';
    try {
      const fmt = exportFormatSelect.value;
      const blob = await encodeCanvas(canvas, fmt, 0.92);
      triggerDownload(blob, `pixelvault-collage.${extensionForMime(fmt)}`);
      showToast('Collage downloaded!', 'success');
    } catch (err) {
      showToast(err.message || 'Could not export collage.', 'error');
    } finally {
      downloadBtn.disabled = false;
      downloadBtn.textContent = 'Download Collage';
    }
  });

  function clearCollage() {
    for (const item of items) revokeTrackedUrl(item.thumbUrl);
    items = [];
    clearCanvasBuffer(canvas);
    fileInput.value = '';
    syncUi();
  }

  clearBtn.addEventListener('click', () => {
    clearCollage();
    showToast('Collage cleared from memory.', 'info');
  });

  registerCleanupHandler(clearCollage);
}
