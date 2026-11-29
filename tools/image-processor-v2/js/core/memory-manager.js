import {
  buildFaviconPackZip,
  canvasToEpsBlob,
  canvasToGifBlob,
  canvasToMultiIcoBlob,
  canvasToPpmBlob,
  canvasToTgaBlob,
  canvasToTiffBlob,
  decodeSpecialImageFile,
} from './codecs.js';

/**
 * Ephemeral Session Memory Manager, File Encoders & Pure-JS ZIP Builder.
 * Guarantees zero server uploads, zero persistent file storage, and automatic
 * revocation of all Blob URLs and canvas buffers when a session ends.
 */

const trackedUrls = new Set();
const cleanupHandlers = new Set();

/** Register a cleanup callback invoked when the session ends or page unloads. */
export function registerCleanupHandler(fn) {
  cleanupHandlers.add(fn);
}

/** Track a temporary Object URL so it can be revoked reliably. */
export function trackObjectUrl(url) {
  if (url && typeof url === 'string' && url.startsWith('blob:')) {
    trackedUrls.add(url);
  }
  return url;
}

/** Create and track an Object URL for a Blob or File. */
export function createTrackedUrl(blob) {
  const url = URL.createObjectURL(blob);
  trackedUrls.add(url);
  return url;
}

/** Revoke a single tracked Object URL immediately. */
export function revokeTrackedUrl(url) {
  if (!url) return;
  if (trackedUrls.has(url)) {
    URL.revokeObjectURL(url);
    trackedUrls.delete(url);
  } else if (typeof url === 'string' && url.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
}

/** Revoke all tracked Object URLs and release memory. */
export function revokeAllTrackedUrls() {
  for (const url of trackedUrls) {
    try {
      URL.revokeObjectURL(url);
    } catch (_) {}
  }
  trackedUrls.clear();
}

export function getTrackedUrlCount() {
  return trackedUrls.size;
}

/** Wipe all active tool states, canvas buffers, and temporary blob URLs. */
export function wipeSessionMemory() {
  for (const fn of cleanupHandlers) {
    try {
      fn();
    } catch (err) {
      console.warn('Cleanup handler error:', err);
    }
  }
  revokeAllTrackedUrls();
}

/** Reset a canvas element's backing store to free GPU/RAM memory. */
export function clearCanvasBuffer(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  canvas.width = 0;
  canvas.height = 0;
}

/** Trigger a browser download reliably and keep the Blob URL alive long enough for Save-As dialogs. */
export function triggerDownload(blob, filename, onComplete) {
  if (!blob || blob.size === 0) {
    throw new Error('Generated file is empty and cannot be downloaded.');
  }
  const url = createTrackedUrl(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'download';
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();

  setTimeout(() => {
    a.remove();
  }, 1000);

  if (typeof onComplete === 'function') {
    setTimeout(() => {
      onComplete();
    }, 2200);
  }

  // Keep blob URL valid for 60s in case user uses "Save As" dialog or slow storage
  setTimeout(() => {
    revokeTrackedUrl(url);
  }, 60000);
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export function stripExtension(name = 'file') {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

export function extensionForMime(mime) {
  const map = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpeg:jpeg': 'jpeg',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/gif': 'gif',
    'image/bmp': 'bmp',
    'image/tiff': 'tiff',
    'image/x-icon': 'ico',
    'image/x-cur': 'cur',
    'image/x-tga': 'tga',
    'image/x-portable-pixmap': 'ppm',
    'image/svg+xml': 'svg',
    'application/postscript': 'eps',
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'text/plain': 'txt',
    'text/html': 'html',
    'application/zip': 'zip',
  };
  return map[mime] || 'png';
}

/** Load any image File/Blob (including TIFF, HEIC, TGA, PPM, Base64) cleanly. */
export async function loadImageFromFile(file) {
  let decodedBlob = file;
  try {
    const special = await decodeSpecialImageFile(file);
    if (special) decodedBlob = special;
  } catch (err) {
    throw new Error(err.message || `Unable to decode "${file.name || 'image'}".`);
  }

  return new Promise((resolve, reject) => {
    const url = createTrackedUrl(decodedBlob);
    const img = new Image();
    img.onload = () => {
      revokeTrackedUrl(url);
      resolve(img);
    };
    img.onerror = () => {
      revokeTrackedUrl(url);
      reject(new Error(`Unable to decode "${file.name || 'image'}". Format may not be supported by this browser.`));
    };
    img.src = url;
  });
}

/** Wrap canvas.toBlob in a Promise with graceful null handling. */
export function canvasToBlob(canvas, mime = 'image/png', quality = 0.92) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/** Encode a canvas into a 32-bit BGRA BMP Blob in pure JavaScript. */
export function canvasToBmpBlob(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, w, h);
  const pixelArraySize = w * h * 4;
  const fileSize = 54 + pixelArraySize;
  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);

  // BITMAPFILEHEADER
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true); // pixel offset

  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, w, true);
  view.setInt32(22, -h, true); // top-down
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true); // 32 bpp
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelArraySize, true);

  let offset = 54;
  for (let i = 0; i < data.length; i += 4) {
    view.setUint8(offset++, data[i + 2]); // B
    view.setUint8(offset++, data[i + 1]); // G
    view.setUint8(offset++, data[i]);     // R
    view.setUint8(offset++, data[i + 3]); // A
  }
  return new Blob([buffer], { type: 'image/bmp' });
}

/** Encode a canvas into a PNG-payload .ico Blob (max 256x256). */
export async function canvasToIcoBlob(canvas) {
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  const w = Math.max(1, Math.round(canvas.width * scale));
  const h = Math.max(1, Math.round(canvas.height * scale));

  const temp = document.createElement('canvas');
  temp.width = w;
  temp.height = h;
  temp.getContext('2d').drawImage(canvas, 0, 0, w, h);

  const pngBlob = await canvasToBlob(temp, 'image/png');
  clearCanvasBuffer(temp);
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());

  const headerSize = 6 + 16;
  const icoBuffer = new ArrayBuffer(headerSize + pngBytes.length);
  const view = new DataView(icoBuffer);

  // ICONDIR
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true); // type 1 = ICO
  view.setUint16(4, 1, true); // 1 image

  // ICONDIRENTRY
  view.setUint8(6, w >= 256 ? 0 : w);
  view.setUint8(7, h >= 256 ? 0 : h);
  view.setUint8(8, 0);
  view.setUint8(9, 0);
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, pngBytes.length, true);
  view.setUint32(18, headerSize, true);

  new Uint8Array(icoBuffer, headerSize).set(pngBytes);
  return new Blob([icoBuffer], { type: 'image/x-icon' });
}

/** Wrap a canvas raster inside an SVG container Blob. */
export function canvasToSvgBlob(canvas) {
  const dataUrl = canvas.toDataURL('image/png');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}">\n  <image href="${dataUrl}" width="${canvas.width}" height="${canvas.height}"/>\n</svg>`;
  return new Blob([svg], { type: 'image/svg+xml' });
}

/** Convert a canvas directly into a single-page PDF using pdf-lib. */
export async function canvasToPdfBlob(canvas) {
  if (!window.PDFLib) {
    throw new Error('PDF library is still loading or unavailable offline.');
  }
  const { PDFDocument } = window.PDFLib;
  const pdfDoc = await PDFDocument.create();
  const pngBlob = await canvasToBlob(canvas, 'image/png');
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
  const embedded = await pdfDoc.embedPng(pngBytes);

  const page = pdfDoc.addPage([canvas.width, canvas.height]);
  page.drawImage(embedded, {
    x: 0,
    y: 0,
    width: canvas.width,
    height: canvas.height,
  });

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Encode any canvas to the requested format, optionally targeting a max KB size
 * using binary-search quality and progressive scaling when needed.
 */
export async function encodeCanvas(canvas, mime, quality = 0.88, targetKB = null) {
  const actualMime = mime === 'image/jpeg:jpeg' ? 'image/jpeg' : mime;
  if (actualMime === 'image/gif') return canvasToGifBlob(canvas);
  if (actualMime === 'image/bmp') return canvasToBmpBlob(canvas);
  if (actualMime === 'image/tiff') return canvasToTiffBlob(canvas);
  if (actualMime === 'image/x-icon') return canvasToMultiIcoBlob(canvas, [16, 32, 48, 256], false);
  if (actualMime === 'image/x-cur') return canvasToMultiIcoBlob(canvas, [32], true);
  if (actualMime === 'image/x-tga') return canvasToTgaBlob(canvas);
  if (actualMime === 'image/x-portable-pixmap') return canvasToPpmBlob(canvas);
  if (actualMime === 'application/postscript') return canvasToEpsBlob(canvas);
  if (actualMime === 'image/svg+xml') return canvasToSvgBlob(canvas);
  if (actualMime === 'application/pdf') return canvasToPdfBlob(canvas);
  if (actualMime === 'application/zip') return buildFaviconPackZip(canvas);
  if (actualMime === 'text/plain') {
    const dataUrl = canvas.toDataURL('image/png');
    return new Blob([dataUrl], { type: 'text/plain;charset=utf-8' });
  }
  if (actualMime === 'text/html') {
    const dataUrl = canvas.toDataURL('image/png');
    const html = `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Embedded Image</title></head>\n<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#111">\n  <img src="${dataUrl}" width="${canvas.width}" height="${canvas.height}" alt="Exported image" style="max-width:100%;height:auto">\n</body>\n</html>`;
    return new Blob([html], { type: 'text/html;charset=utf-8' });
  }

  // For JPEG, composite onto white background so transparency doesn't turn black
  let sourceCanvas = canvas;
  let tempOpaque = null;
  if (actualMime === 'image/jpeg') {
    tempOpaque = document.createElement('canvas');
    tempOpaque.width = canvas.width;
    tempOpaque.height = canvas.height;
    const tCtx = tempOpaque.getContext('2d');
    tCtx.fillStyle = '#ffffff';
    tCtx.fillRect(0, 0, tempOpaque.width, tempOpaque.height);
    tCtx.drawImage(canvas, 0, 0);
    sourceCanvas = tempOpaque;
  }

  try {
    let directBlob = await canvasToBlob(sourceCanvas, actualMime, quality);
    if (!directBlob) {
      // Fallback if browser doesn't support AVIF encoding
      throw new Error(`Your browser does not support encoding ${actualMime}. Try WebP or PNG.`);
    }

    if (!targetKB || targetKB <= 0 || directBlob.size <= targetKB * 1024) {
      return directBlob;
    }

    const targetBytes = targetKB * 1024;
    let bestBlob = directBlob;

    // 1. Binary search quality for lossy formats
    if (actualMime !== 'image/png') {
      let low = 0.08;
      let high = quality;
      for (let step = 0; step < 7; step++) {
        const mid = (low + high) / 2;
        const candidate = await canvasToBlob(sourceCanvas, actualMime, mid);
        if (!candidate) break;
        if (candidate.size <= targetBytes) {
          bestBlob = candidate;
          low = mid;
        } else {
          if (candidate.size < bestBlob.size) bestBlob = candidate;
          high = mid;
        }
      }
      if (bestBlob.size <= targetBytes) return bestBlob;
    }

    // 2. Smart proportional downscaling + quality re-search if still above targetKB
    let scale = Math.min(0.9, Math.max(0.32, Math.sqrt((targetBytes * 0.92) / bestBlob.size)));
    for (let attempt = 0; attempt < 6; attempt++) {
      const scaledCanvas = document.createElement('canvas');
      scaledCanvas.width = Math.max(16, Math.round(sourceCanvas.width * scale));
      scaledCanvas.height = Math.max(16, Math.round(sourceCanvas.height * scale));
      const sCtx = scaledCanvas.getContext('2d');
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      sCtx.drawImage(sourceCanvas, 0, 0, scaledCanvas.width, scaledCanvas.height);

      let candidate = await canvasToBlob(scaledCanvas, actualMime, actualMime === 'image/png' ? 1 : 0.8);
      if (actualMime !== 'image/png' && candidate && candidate.size > targetBytes) {
        let low = 0.14;
        let high = 0.8;
        for (let step = 0; step < 5; step++) {
          const mid = (low + high) / 2;
          const qCand = await canvasToBlob(scaledCanvas, actualMime, mid);
          if (!qCand) break;
          if (qCand.size <= targetBytes) {
            candidate = qCand;
            low = mid;
          } else {
            high = mid;
          }
        }
      }
      clearCanvasBuffer(scaledCanvas);
      if (candidate) {
        if (candidate.size < bestBlob.size || (candidate.size <= targetBytes && bestBlob.size > targetBytes)) {
          bestBlob = candidate;
        }
        if (bestBlob.size <= targetBytes) return bestBlob;
      }
      scale *= 0.78;
    }

    return bestBlob;
  } finally {
    if (tempOpaque) clearCanvasBuffer(tempOpaque);
  }
}

/**
 * Inspect image pixels to detect alpha transparency and photographic vs graphic content.
 */
export function analyzeCanvasContent(canvas) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const { data } = ctx.getImageData(0, 0, w, h);
  const step = Math.max(4, Math.floor((w * h) / 25000) * 4);
  let hasAlpha = false;
  const uniqueColors = new Set();
  let sampled = 0;

  for (let i = 0; i < data.length; i += step) {
    if (data[i + 3] < 250) hasAlpha = true;
    // 4-bit quantized RGB bucket
    const bucket = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    uniqueColors.add(bucket);
    sampled++;
  }
  const colorDiversity = sampled > 0 ? uniqueColors.size / sampled : 0;
  return {
    hasAlpha,
    contentType: colorDiversity < 0.08 ? 'graphic' : 'photo',
  };
}

/**
 * Intelligent Size Compression: analyzes alpha & content complexity, selects optimal codec
 * when preferredMime === 'auto', and jointly optimizes quality + dimensions for targetKB.
 */
export async function intelligentCompress(canvas, { preferredMime = 'auto', targetKB = null, quality = 0.86 } = {}) {
  const analysis = analyzeCanvasContent(canvas);
  let chosenMime = preferredMime;

  if (preferredMime === 'auto') {
    if (analysis.hasAlpha) {
      chosenMime = 'image/webp';
    } else {
      const [webpBlob, jpegBlob] = await Promise.all([
        encodeCanvas(canvas, 'image/webp', quality, targetKB),
        encodeCanvas(canvas, 'image/jpeg', quality, targetKB),
      ]);
      if (webpBlob && jpegBlob) {
        chosenMime = webpBlob.size <= jpegBlob.size ? 'image/webp' : 'image/jpeg';
        const winner = webpBlob.size <= jpegBlob.size ? webpBlob : jpegBlob;
        return { blob: winner, mime: chosenMime, analysis };
      }
      chosenMime = 'image/webp';
    }
  }

  const blob = await encodeCanvas(canvas, chosenMime, quality, targetKB);
  return { blob, mime: chosenMime, analysis };
}

// --- Pure-JS Uncompressed ZIP Builder (Store method + CRC32) ---
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Build a valid ZIP Blob from [{ name: string, bytes: Uint8Array }]. */
export function buildZipBlob(entries) {
  const encoder = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
    const crc = crc32(data);

    // Local file header (30 bytes + filename)
    const localHeader = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(localHeader);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true);      // Store (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(localHeader, 30).set(nameBytes);

    localChunks.push(new Uint8Array(localHeader), data);

    // Central directory header (46 bytes + filename)
    const centralHeader = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(centralHeader);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(centralHeader, 46).set(nameBytes);

    centralChunks.push(new Uint8Array(centralHeader));
    offset += 30 + nameBytes.length + data.length;
  }

  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localChunks, ...centralChunks, new Uint8Array(eocd)], {
    type: 'application/zip',
  });
}
