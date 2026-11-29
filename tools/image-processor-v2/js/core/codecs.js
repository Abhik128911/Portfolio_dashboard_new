import { buildZipBlob, canvasToBlob, clearCanvasBuffer } from './memory-manager.js';

// ==================== GIF89a Pure-JS Encoder (256-color + LZW) ====================

function buildPalette256() {
  // 216 web-safe 6x6x6 cube + 39 gray/intermediate shades + index 255 reserved for transparency
  const palette = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette[idx++] = Math.round((r * 255) / 5);
        palette[idx++] = Math.round((g * 255) / 5);
        palette[idx++] = Math.round((b * 255) / 5);
      }
    }
  }
  for (let i = 0; i < 39; i++) {
    const gray = Math.round((i * 255) / 38);
    palette[idx++] = gray;
    palette[idx++] = gray;
    palette[idx++] = gray;
  }
  // Index 255 -> black placeholder (used as transparent index when needed)
  palette[idx++] = 0;
  palette[idx++] = 0;
  palette[idx++] = 0;
  return palette;
}

const GIF_PALETTE = buildPalette256();
const TRANSPARENT_INDEX = 255;

function quantizeRgbToIndex(r, g, b) {
  // Check if nearly grayscale for smooth monochrome gradients
  if (Math.max(r, g, b) - Math.min(r, g, b) <= 8) {
    const grayIdx = Math.round(((r + g + b) / 3) * (38 / 255));
    return 216 + Math.min(38, Math.max(0, grayIdx));
  }
  const ri = Math.round((r * 5) / 255);
  const gi = Math.round((g * 5) / 255);
  const bi = Math.round((b * 5) / 255);
  return ri * 36 + gi * 6 + bi;
}

function lzwEncodeGif(indices) {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize; // 256
  const eoiCode = clearCode + 1;      // 257

  const outBytes = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const writeBits = (code, size) => {
    bitBuffer |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      outBytes.push(bitBuffer & 0xff);
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();

  const resetDict = () => {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  writeBits(clearCode, codeSize);
  let prefix = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
    } else {
      writeBits(prefix, codeSize);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeBits(clearCode, codeSize);
        resetDict();
      }
      prefix = k;
    }
  }

  writeBits(prefix, codeSize);
  writeBits(eoiCode, codeSize);
  if (bitCount > 0) outBytes.push(bitBuffer & 0xff);

  // Split into GIF sub-blocks (max 255 bytes each)
  const subBlocks = [minCodeSize];
  for (let i = 0; i < outBytes.length; i += 255) {
    const slice = outBytes.slice(i, i + 255);
    subBlocks.push(slice.length, ...slice);
  }
  subBlocks.push(0); // Block terminator
  return new Uint8Array(subBlocks);
}

export function canvasToGifBlob(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const { data } = canvas.getContext('2d').getImageData(0, 0, w, h);
  const indices = new Uint8Array(w * h);
  let hasAlpha = false;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    if (data[i + 3] < 128) {
      indices[p] = TRANSPARENT_INDEX;
      hasAlpha = true;
    } else {
      indices[p] = quantizeRgbToIndex(data[i], data[i + 1], data[i + 2]);
    }
  }

  const lzwData = lzwEncodeGif(indices);
  const chunks = [];

  // Header "GIF89a"
  chunks.push(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]));

  // Logical Screen Descriptor (7 bytes)
  const lsd = new ArrayBuffer(7);
  const lv = new DataView(lsd);
  lv.setUint16(0, w, true);
  lv.setUint16(2, h, true);
  lv.setUint8(4, 0xf7); // Global color table flag=1, color res=7, sort=0, size=7 (256 colors)
  lv.setUint8(5, 0);
  lv.setUint8(6, 0);
  chunks.push(new Uint8Array(lsd));

  // Global Color Table (768 bytes)
  chunks.push(GIF_PALETTE);

  // Graphic Control Extension if transparency is present
  if (hasAlpha) {
    chunks.push(new Uint8Array([0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, TRANSPARENT_INDEX, 0x00]));
  }

  // Image Descriptor (10 bytes)
  const imgDesc = new ArrayBuffer(10);
  const iv = new DataView(imgDesc);
  iv.setUint8(0, 0x2c);
  iv.setUint16(1, 0, true);
  iv.setUint16(3, 0, true);
  iv.setUint16(5, w, true);
  iv.setUint16(7, h, true);
  iv.setUint8(9, 0);
  chunks.push(new Uint8Array(imgDesc));

  chunks.push(lzwData);
  chunks.push(new Uint8Array([0x3b])); // Trailer

  return new Blob(chunks, { type: 'image/gif' });
}

// ==================== Baseline TIFF 6.0 Little-Endian Encoder ====================

export function canvasToTiffBlob(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const { data } = canvas.getContext('2d').getImageData(0, 0, w, h);
  const pixelBytes = w * h * 4;

  const entryCount = 11;
  const ifdOffset = 8;
  const ifdSize = 2 + entryCount * 12 + 4;
  const bpsOffset = ifdOffset + ifdSize; // 4 x uint16 = 8 bytes
  const pixelOffset = bpsOffset + 8;

  const buffer = new ArrayBuffer(pixelOffset + pixelBytes);
  const view = new DataView(buffer);

  // TIFF Header: "II" + 42 + IFD offset
  view.setUint8(0, 0x49);
  view.setUint8(1, 0x49);
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  let pos = ifdOffset;
  view.setUint16(pos, entryCount, true);
  pos += 2;

  const writeTag = (tag, type, count, value) => {
    view.setUint16(pos, tag, true);
    view.setUint16(pos + 2, type, true);
    view.setUint32(pos + 4, count, true);
    view.setUint32(pos + 8, value, true);
    pos += 12;
  };

  // Types: 3 = SHORT, 4 = LONG
  writeTag(256, 4, 1, w);             // ImageWidth
  writeTag(257, 4, 1, h);             // ImageLength
  writeTag(258, 3, 4, bpsOffset);     // BitsPerSample (4 values at bpsOffset)
  writeTag(259, 3, 1, 1);             // Compression = None
  writeTag(262, 3, 1, 2);             // PhotometricInterpretation = RGB
  writeTag(273, 4, 1, pixelOffset);   // StripOffsets
  writeTag(277, 3, 1, 4);             // SamplesPerPixel = 4 (RGBA)
  writeTag(278, 4, 1, h);             // RowsPerStrip
  writeTag(279, 4, 1, pixelBytes);    // StripByteCounts
  writeTag(284, 3, 1, 1);             // PlanarConfiguration = Chunky
  writeTag(338, 3, 1, 2);             // ExtraSamples = Unassociated alpha

  view.setUint32(pos, 0, true); // Next IFD = 0

  // BitsPerSample [8, 8, 8, 8]
  for (let i = 0; i < 4; i++) {
    view.setUint16(bpsOffset + i * 2, 8, true);
  }

  new Uint8Array(buffer, pixelOffset).set(data);
  return new Blob([buffer], { type: 'image/tiff' });
}

// ==================== TGA Encoder & Decoder ====================

export function canvasToTgaBlob(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const { data } = canvas.getContext('2d').getImageData(0, 0, w, h);
  const buffer = new ArrayBuffer(18 + w * h * 4);
  const view = new DataView(buffer);

  view.setUint8(2, 2); // Uncompressed true-color
  view.setUint16(12, w, true);
  view.setUint16(14, h, true);
  view.setUint8(16, 32); // 32-bit BGRA
  view.setUint8(17, 0x28); // Top-left origin + 8 alpha bits

  const out = new Uint8Array(buffer, 18);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = data[i + 2];     // B
    out[i + 1] = data[i + 1]; // G
    out[i + 2] = data[i];     // R
    out[i + 3] = data[i + 3]; // A
  }
  return new Blob([buffer], { type: 'image/x-tga' });
}

export function decodeTgaToCanvas(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const idLen = view.getUint8(0);
  const imageType = view.getUint8(2);
  const w = view.getUint16(12, true);
  const h = view.getUint16(14, true);
  const bpp = view.getUint8(16);
  const descriptor = view.getUint8(17);

  if (![2, 10].includes(imageType) || ![24, 32].includes(bpp) || w === 0 || h === 0) {
    throw new Error('Only 24/32-bit uncompressed or RLE TGA files are supported.');
  }

  const bytesPerPx = bpp / 8;
  const src = new Uint8Array(arrayBuffer, 18 + idLen);
  const rgba = new Uint8ClampedArray(w * h * 4);
  const totalPixels = w * h;

  if (imageType === 2) {
    for (let p = 0; p < totalPixels; p++) {
      const s = p * bytesPerPx;
      const d = p * 4;
      rgba[d] = src[s + 2];
      rgba[d + 1] = src[s + 1];
      rgba[d + 2] = src[s];
      rgba[d + 3] = bytesPerPx === 4 ? src[s + 3] : 255;
    }
  } else {
    let p = 0;
    let s = 0;
    while (p < totalPixels && s < src.length) {
      const header = src[s++];
      const count = (header & 0x7f) + 1;
      if (header & 0x80) {
        const b = src[s++], g = src[s++], r = src[s++], a = bytesPerPx === 4 ? src[s++] : 255;
        for (let k = 0; k < count && p < totalPixels; k++, p++) {
          const d = p * 4;
          rgba[d] = r; rgba[d + 1] = g; rgba[d + 2] = b; rgba[d + 3] = a;
        }
      } else {
        for (let k = 0; k < count && p < totalPixels; k++, p++) {
          const d = p * 4;
          rgba[d + 2] = src[s++];
          rgba[d + 1] = src[s++];
          rgba[d] = src[s++];
          rgba[d + 3] = bytesPerPx === 4 ? src[s++] : 255;
        }
      }
    }
  }

  const topOrigin = (descriptor & 0x20) !== 0;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const imgData = new ImageData(rgba, w, h);

  if (topOrigin) {
    ctx.putImageData(imgData, 0, 0);
  } else {
    const flipped = new Uint8ClampedArray(rgba.length);
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      flipped.set(rgba.subarray((h - 1 - y) * rowBytes, (h - y) * rowBytes), y * rowBytes);
    }
    ctx.putImageData(new ImageData(flipped, w, h), 0, 0);
  }
  return c;
}

// ==================== Netpbm PPM/PGM/PBM Encoder & Decoder ====================

export function canvasToPpmBlob(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const { data } = canvas.getContext('2d').getImageData(0, 0, w, h);
  const header = new TextEncoder().encode(`P6\n${w} ${h}\n255\n`);
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < data.length; i += 4) {
    rgb[j++] = data[i];
    rgb[j++] = data[i + 1];
    rgb[j++] = data[i + 2];
  }
  return new Blob([header, rgb], { type: 'image/x-portable-pixmap' });
}

export function decodeNetpbmToCanvas(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let idx = 0;
  const readToken = () => {
    while (idx < bytes.length) {
      const ch = bytes[idx];
      if (ch === 0x23) {
        while (idx < bytes.length && bytes[idx] !== 0x0a) idx++;
      } else if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
        idx++;
      } else {
        break;
      }
    }
    let tok = '';
    while (idx < bytes.length) {
      const ch = bytes[idx];
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d || ch === 0x23) break;
      tok += String.fromCharCode(ch);
      idx++;
    }
    return tok;
  };

  const magic = readToken();
  const w = Number(readToken());
  const h = Number(readToken());
  const maxVal = ['P1', 'P4'].includes(magic) ? 1 : Number(readToken());
  if (!w || !h || !['P2', 'P3', 'P5', 'P6'].includes(magic)) {
    throw new Error('Unsupported Netpbm format (supports P2, P3, P5, P6).');
  }
  // Skip single whitespace byte before binary raster
  if (bytes[idx] === 0x0d && bytes[idx + 1] === 0x0a) idx += 2;
  else idx += 1;

  const rgba = new Uint8ClampedArray(w * h * 4);
  const scale = 255 / (maxVal || 255);

  if (magic === 'P6') {
    for (let p = 0; p < w * h; p++) {
      const d = p * 4;
      rgba[d] = Math.round(bytes[idx++] * scale);
      rgba[d + 1] = Math.round(bytes[idx++] * scale);
      rgba[d + 2] = Math.round(bytes[idx++] * scale);
      rgba[d + 3] = 255;
    }
  } else if (magic === 'P5') {
    for (let p = 0; p < w * h; p++) {
      const v = Math.round(bytes[idx++] * scale);
      const d = p * 4;
      rgba[d] = v; rgba[d + 1] = v; rgba[d + 2] = v; rgba[d + 3] = 255;
    }
  } else if (magic === 'P3') {
    for (let p = 0; p < w * h; p++) {
      const d = p * 4;
      rgba[d] = Math.round(Number(readToken()) * scale);
      rgba[d + 1] = Math.round(Number(readToken()) * scale);
      rgba[d + 2] = Math.round(Number(readToken()) * scale);
      rgba[d + 3] = 255;
    }
  } else if (magic === 'P2') {
    for (let p = 0; p < w * h; p++) {
      const v = Math.round(Number(readToken()) * scale);
      const d = p * 4;
      rgba[d] = v; rgba[d + 1] = v; rgba[d + 2] = v; rgba[d + 3] = 255;
    }
  }

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
  return c;
}

// ==================== Multi-Size ICO & Windows CUR ====================

async function renderSizedPngBytes(canvas, size) {
  const temp = document.createElement('canvas');
  temp.width = size;
  temp.height = size;
  const ctx = temp.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const scale = Math.min(size / canvas.width, size / canvas.height);
  const dw = canvas.width * scale;
  const dh = canvas.height * scale;
  ctx.drawImage(canvas, (size - dw) / 2, (size - dh) / 2, dw, dh);
  const blob = await canvasToBlob(temp, 'image/png');
  clearCanvasBuffer(temp);
  return new Uint8Array(await blob.arrayBuffer());
}

export async function canvasToMultiIcoBlob(canvas, sizes = [16, 32, 48, 256], isCur = false) {
  const payloads = [];
  for (const size of sizes) {
    payloads.push({ size, bytes: await renderSizedPngBytes(canvas, size) });
  }

  const headerSize = 6 + payloads.length * 16;
  const totalBytes = headerSize + payloads.reduce((s, p) => s + p.bytes.length, 0);
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  view.setUint16(0, 0, true);
  view.setUint16(2, isCur ? 2 : 1, true);
  view.setUint16(4, payloads.length, true);

  let dataOffset = headerSize;
  payloads.forEach((p, i) => {
    const ePos = 6 + i * 16;
    view.setUint8(ePos, p.size >= 256 ? 0 : p.size);
    view.setUint8(ePos + 1, p.size >= 256 ? 0 : p.size);
    view.setUint8(ePos + 2, 0);
    view.setUint8(ePos + 3, 0);
    view.setUint16(ePos + 4, isCur ? 0 : 1, true);
    view.setUint16(ePos + 6, isCur ? 0 : 32, true);
    view.setUint32(ePos + 8, p.bytes.length, true);
    view.setUint32(ePos + 12, dataOffset, true);
    new Uint8Array(buffer, dataOffset).set(p.bytes);
    dataOffset += p.bytes.length;
  });

  return new Blob([buffer], { type: isCur ? 'image/x-cur' : 'image/x-icon' });
}

// ==================== EPS Level 2 PostScript Encoder ====================

export function canvasToEpsBlob(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const { data } = canvas.getContext('2d').getImageData(0, 0, w, h);

  const lines = [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: 0 0 ${w} ${h}`,
    '%%Creator: PixelVault Studio',
    '%%EndComments',
    'gsave',
    `${w} ${h} scale`,
    `/picstr ${w * 3} string def`,
    `${w} ${h} 8 [${w} 0 0 -${h} 0 ${h}]`,
    '{ currentfile picstr readhexstring pop } false 3 colorimage',
  ];

  let rowHex = '';
  for (let i = 0; i < data.length; i += 4) {
    // Composite over white if transparent
    const a = data[i + 3] / 255;
    const r = Math.round(data[i] * a + 255 * (1 - a));
    const g = Math.round(data[i + 1] * a + 255 * (1 - a));
    const b = Math.round(data[i + 2] * a + 255 * (1 - a));
    rowHex += r.toString(16).padStart(2, '0') + g.toString(16).padStart(2, '0') + b.toString(16).padStart(2, '0');
    if (rowHex.length >= 72) {
      lines.push(rowHex);
      rowHex = '';
    }
  }
  if (rowHex) lines.push(rowHex);
  lines.push('grestore', '%%EOF');

  return new Blob([lines.join('\n')], { type: 'application/postscript' });
}

// ==================== Favicon & App Icon Pack ZIP ====================

export async function buildFaviconPackZip(canvas) {
  const icoBlob = await canvasToMultiIcoBlob(canvas, [16, 32, 48]);
  const png16 = await renderSizedPngBytes(canvas, 16);
  const png32 = await renderSizedPngBytes(canvas, 32);
  const png180 = await renderSizedPngBytes(canvas, 180);
  const png192 = await renderSizedPngBytes(canvas, 192);
  const png512 = await renderSizedPngBytes(canvas, 512);

  const manifest = JSON.stringify({
    name: 'App Name',
    short_name: 'App',
    icons: [
      { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    theme_color: '#ffffff',
    background_color: '#ffffff',
    display: 'standalone',
  }, null, 2);

  return buildZipBlob([
    { name: 'favicon.ico', bytes: new Uint8Array(await icoBlob.arrayBuffer()) },
    { name: 'favicon-16x16.png', bytes: png16 },
    { name: 'favicon-32x32.png', bytes: png32 },
    { name: 'apple-touch-icon.png', bytes: png180 },
    { name: 'android-chrome-192x192.png', bytes: png192 },
    { name: 'android-chrome-512x512.png', bytes: png512 },
    { name: 'site.webmanifest', bytes: new TextEncoder().encode(manifest) },
  ]);
}

// ==================== Dynamic Script Loader for TIFF / HEIC ====================

function loadExternalScript(url, globalCheck) {
  if (globalCheck()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${url}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${url}`)));
      return;
    }
    const s = document.createElement('script');
    s.src = url;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load decoder from ${url}`));
    document.head.appendChild(s);
  });
}

export async function decodeSpecialImageFile(file) {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();

  // Base64 Data URL text file
  if (type === 'text/plain' || name.endsWith('.txt') || name.endsWith('.b64')) {
    const txt = (await file.text()).trim();
    const dataUrl = txt.startsWith('data:image/') ? txt : `data:image/png;base64,${txt}`;
    const res = await fetch(dataUrl);
    return await res.blob();
  }

  // TGA
  if (name.endsWith('.tga') || type.includes('targa') || type.includes('tga')) {
    const buf = await file.arrayBuffer();
    const c = decodeTgaToCanvas(buf);
    const blob = await canvasToBlob(c, 'image/png');
    clearCanvasBuffer(c);
    return blob;
  }

  // Netpbm PPM/PGM
  if (/\.(ppm|pgm)$/i.test(name)) {
    const buf = await file.arrayBuffer();
    const c = decodeNetpbmToCanvas(buf);
    const blob = await canvasToBlob(c, 'image/png');
    clearCanvasBuffer(c);
    return blob;
  }

  // TIFF / TIF
  if (/\.(tiff?)$/i.test(name) || type === 'image/tiff') {
    await loadExternalScript('https://cdn.jsdelivr.net/npm/utif@3.1.0/UTIF.js', () => Boolean(window.UTIF));
    const buf = await file.arrayBuffer();
    const ifds = window.UTIF.decode(buf);
    if (!ifds.length) throw new Error('Invalid TIFF file.');
    window.UTIF.decodeImage(buf, ifds[0]);
    const rgba = window.UTIF.toRGBA8(ifds[0]);
    const c = document.createElement('canvas');
    c.width = ifds[0].width;
    c.height = ifds[0].height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), c.width, c.height), 0, 0);
    const blob = await canvasToBlob(c, 'image/png');
    clearCanvasBuffer(c);
    return blob;
  }

  // HEIC / HEIF
  if (/\.(heic|heif)$/i.test(name) || type.includes('heic') || type.includes('heif')) {
    await loadExternalScript('https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js', () => Boolean(window.heic2any));
    const converted = await window.heic2any({ blob: file, toType: 'image/png' });
    return Array.isArray(converted) ? converted[0] : converted;
  }

  return null;
}
