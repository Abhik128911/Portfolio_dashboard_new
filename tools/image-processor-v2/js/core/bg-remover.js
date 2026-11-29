/**
 * Client-Side Background Removal Engine (Zero Server, Works Offline):
 * 1. Multi-seed gradient-aware perimeter flood fill (handles uneven lighting/gradients)
 * 2. Click-based Magic Wand flood fill (for enclosed pockets & multi-color backgrounds)
 * 3. Soft edge feathering + halo decontamination
 */

function weightedColorDistSq(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  // Perceptual RGB weighting (green/luminance weighted higher, red/blue balanced)
  return 0.30 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
}

/**
 * Flood-fill transparency from a list of seed coordinates.
 * Each seed carries its own origin RGB so contrasting top/side walls don't average into mud,
 * and allows smooth gradient traversal via local step continuity + bounded drift from seed.
 */
function floodRemoveFromSeeds(canvas, seeds, tolerance = 34) {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h || !seeds.length) return 0;

  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const tol = Math.max(5, Number(tolerance) || 34);
  const seedMaxSq = (tol * 1.45) * (tol * 1.45);
  const stepMaxSq = Math.max(12, tol * 0.52) ** 2;
  const softMaxSq = (tol * 1.8) ** 2;

  const visited = new Uint8Array(w * h);
  // Typed queue storing pixel index and seed index
  const queueIdx = new Int32Array(w * h);
  const queueSeed = new Uint16Array(w * h);
  let head = 0;
  let tail = 0;

  const seedRgb = seeds.map(([sx, sy]) => {
    const x = Math.max(0, Math.min(w - 1, Math.round(sx)));
    const y = Math.max(0, Math.min(h - 1, Math.round(sy)));
    const p = (y * w + x) * 4;
    return [x, y, d[p], d[p + 1], d[p + 2]];
  });

  seedRgb.forEach(([x, y], sIdx) => {
    const idx = y * w + x;
    if (!visited[idx] && d[idx * 4 + 3] > 0) {
      visited[idx] = 1;
      queueIdx[tail] = idx;
      queueSeed[tail] = sIdx;
      tail++;
    }
  });

  let removedCount = 0;

  while (head < tail) {
    const idx = queueIdx[head];
    const sIdx = queueSeed[head];
    head++;

    const p = idx * 4;
    const cr = d[p], cg = d[p + 1], cb = d[p + 2];
    const [, , sr, sg, sb] = seedRgb[sIdx];
    const distSeedSq = weightedColorDistSq(cr, cg, cb, sr, sg, sb);

    if (distSeedSq <= seedMaxSq) {
      d[p + 3] = 0;
      removedCount++;

      const x = idx % w;
      const y = (idx - x) / w;

      const tryNeighbor = (nIdx) => {
        if (visited[nIdx]) return;
        const np = nIdx * 4;
        if (d[np + 3] === 0) {
          visited[nIdx] = 1;
          return;
        }
        const nr = d[np], ng = d[np + 1], nb = d[np + 2];
        const stepSq = weightedColorDistSq(cr, cg, cb, nr, ng, nb);
        const nSeedSq = weightedColorDistSq(sr, sg, sb, nr, ng, nb);

        if (stepSq <= stepMaxSq && nSeedSq <= seedMaxSq) {
          visited[nIdx] = 1;
          queueIdx[tail] = nIdx;
          queueSeed[tail] = sIdx;
          tail++;
        } else if (nSeedSq < softMaxSq && stepSq <= stepMaxSq * 1.8) {
          visited[nIdx] = 1;
          const ratio = Math.max(0, Math.min(1, (nSeedSq - seedMaxSq) / (softMaxSq - seedMaxSq)));
          d[np + 3] = Math.round(d[np + 3] * ratio * 0.75);
        }
      };

      if (x > 0) tryNeighbor(idx - 1);
      if (x < w - 1) tryNeighbor(idx + 1);
      if (y > 0) tryNeighbor(idx - w);
      if (y < h - 1) tryNeighbor(idx + w);
    }
  }

  // Soften 1px fringe around newly cleared background pixels
  const alphaCopy = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alphaCopy[i] = d[i * 4 + 3];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (alphaCopy[idx] > 180) {
        let zeroNeighbors = 0;
        if (alphaCopy[idx - 1] === 0) zeroNeighbors++;
        if (alphaCopy[idx + 1] === 0) zeroNeighbors++;
        if (alphaCopy[idx - w] === 0) zeroNeighbors++;
        if (alphaCopy[idx + w] === 0) zeroNeighbors++;
        if (zeroNeighbors >= 2) {
          d[idx * 4 + 3] = Math.round(alphaCopy[idx] * (zeroNeighbors === 2 ? 0.65 : 0.35));
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return removedCount;
}

/**
 * Automatically remove outer background by seeding along the top and upper-side borders
 * (avoiding bottom center where clothing/torso usually touches the frame).
 */
export function autoRemoveBackground(canvas, tolerance = 34) {
  const w = canvas.width;
  const h = canvas.height;
  const seeds = [];
  // Top border seeds (every ~12% across width)
  for (let f = 0; f <= 1; f += 0.125) {
    seeds.push([Math.round(f * (w - 1)), 0]);
  }
  // Upper-to-mid left & right border seeds (avoid bottom 15% where shoulders/base sit)
  for (let f = 0.15; f <= 0.75; f += 0.15) {
    seeds.push([0, Math.round(f * (h - 1))]);
    seeds.push([w - 1, Math.round(f * (h - 1))]);
  }
  return floodRemoveFromSeeds(canvas, seeds, tolerance);
}

/** Remove a connected background region starting at the user-clicked pixel (Magic Wand). */
export function magicWandRemove(canvas, x, y, tolerance = 34) {
  return floodRemoveFromSeeds(canvas, [[x, y]], tolerance);
}

/** Remove all pixels matching a target hex color across the entire image. */
export function removeGlobalColor(canvas, hexColor, tolerance = 34) {
  const kr = parseInt(hexColor.slice(1, 3), 16);
  const kg = parseInt(hexColor.slice(3, 5), 16);
  const kb = parseInt(hexColor.slice(5, 7), 16);
  const tol = Math.max(5, Number(tolerance) || 34);
  const tolSq = tol * tol;
  const softSq = (tol * 0.65) ** 2;

  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const distSq = weightedColorDistSq(d[i], d[i + 1], d[i + 2], kr, kg, kb);
    if (distSq <= softSq) {
      d[i + 3] = 0;
    } else if (distSq < tolSq) {
      const ratio = (distSq - softSq) / (tolSq - softSq);
      d[i + 3] = Math.round(d[i + 3] * ratio);
    }
  }
  ctx.putImageData(imgData, 0, 0);
}
