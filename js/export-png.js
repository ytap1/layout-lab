/* Layout Studio — 300 DPI transparent RGBA PNG export & pHYs metadata */
import {
  PIXELS_PER_METER_300DPI,
  state,
  el,
  getSheetSpec,
  showToast,
} from './state.js';
import { drawItemToContext } from './image-ops.js';

/* ============================================================================
 * 8. MEMORY-SAFE 300 DPI TRANSPARENT RGBA PNG EXPORT (CLEAN pHYs CHUNK)
 * ========================================================================== */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function makePngChunk(typeStr, dataBytes) {
  const type = new TextEncoder().encode(typeStr);
  const out = new Uint8Array(12 + dataBytes.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, dataBytes.length, false);
  out.set(type, 4);
  out.set(dataBytes, 8);
  const crcInput = new Uint8Array(4 + dataBytes.length);
  crcInput.set(type, 0);
  crcInput.set(dataBytes, 4);
  view.setUint32(8 + dataBytes.length, crc32(crcInput), false);
  return out;
}

export function buildPhysChunk() {
  const data = new Uint8Array(9);
  const dv = new DataView(data.buffer);
  dv.setUint32(0, PIXELS_PER_METER_300DPI, false);
  dv.setUint32(4, PIXELS_PER_METER_300DPI, false);
  data[8] = 1; // meters
  return makePngChunk('pHYs', data);
}

// Safely strip any pre-existing pHYs chunk and insert an exact 300 DPI pHYs chunk right after IHDR
export async function inject300DpiMetadata(pngBlob) {
  try {
    const buf = new Uint8Array(await pngBlob.arrayBuffer());
    if (buf.length < 33 || buf[0] !== 137 || buf[1] !== 80 || buf[2] !== 78 || buf[3] !== 71) {
      return pngBlob;
    }
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const parts = [buf.slice(0, 8)]; // PNG signature
    let pos = 8;
    let physInserted = false;

    while (pos + 12 <= buf.length) {
      const len = view.getUint32(pos, false);
      const total = 12 + len;
      if (pos + total > buf.length) return pngBlob;
      const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);

      if (type !== 'pHYs') {
        parts.push(buf.slice(pos, pos + total));
      }
      if (type === 'IHDR' && !physInserted) {
        parts.push(buildPhysChunk());
        physInserted = true;
      }
      pos += total;
    }

    return new Blob(parts, { type: 'image/png' });
  } catch (_) {
    return pngBlob;
  }
}

// Low-memory streaming tiled RGBA PNG encoder (never allocates a full-sheet raw buffer!)
export async function renderSheetToPngBlobTiled(sheetItems, width, height) {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Browser canvas limit exceeded and CompressionStream unavailable.');
  }

  const stripHeight = 256;
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = width;
  tileCanvas.height = stripHeight;
  const tctx = tileCanvas.getContext('2d', { willReadFrequently: true });
  if (!tctx) throw new Error('Unable to allocate 2D context for tiled export.');

  const designMap = new Map(state.designs.map(d => [d.id, d]));
  const rowStride = 1 + width * 4;

  const cs = new CompressionStream('deflate');
  const compressedPromise = new Response(cs.readable).arrayBuffer();
  const writer = cs.writable.getWriter();

  for (let sy = 0; sy < height; sy += stripHeight) {
    const curH = Math.min(stripHeight, height - sy);
    tctx.clearRect(0, 0, width, curH); // 100% transparent RGBA background
    tctx.save();
    if (state.exportMirror) {
      tctx.translate(width, -sy);
      tctx.scale(-1, 1);
    } else {
      tctx.translate(0, -sy);
    }

    for (const item of sheetItems) {
      if (item.y + item.h <= sy || item.y >= sy + curH) continue;
      const design = designMap.get(item.designId);
      if (!design || !design.img) continue;
      drawItemToContext(tctx, item, design);
    }
    tctx.restore();

    const imgData = tctx.getImageData(0, 0, width, curH).data;
    const stripRaw = new Uint8Array(rowStride * curH);
    for (let r = 0; r < curH; r++) {
      const dstOff = r * rowStride;
      stripRaw[dstOff] = 0; // filter None
      stripRaw.set(imgData.subarray(r * width * 4, (r + 1) * width * 4), dstOff + 1);
    }
    await writer.write(stripRaw);
  }

  await writer.close();
  tileCanvas.width = 1;
  tileCanvas.height = 1;

  const compressed = new Uint8Array(await compressedPromise);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA color type (guaranteed transparent!)

  return new Blob(
    [
      sig,
      makePngChunk('IHDR', ihdr),
      buildPhysChunk(),
      makePngChunk('IDAT', compressed),
      makePngChunk('IEND', new Uint8Array(0))
    ],
    { type: 'image/png' }
  );
}

export async function renderSheetToPngBlob(sheetIdx) {
  const spec = getSheetSpec();
  const sheetItems = state.sheets[sheetIdx] || [];
  const designMap = new Map(state.designs.map(d => [d.id, d]));

  let expW = spec.pxW;
  let expH = spec.pxH;
  if (state.exportTrimRoll && sheetItems.length > 0) {
    let maxB = spec.marginPx;
    for (const it of sheetItems) if (it.y + it.h > maxB) maxB = it.y + it.h;
    expH = Math.min(spec.pxH, Math.max(300, Math.ceil(maxB + spec.marginPx)));
  }

  // Try fast native canvas first when pixel area is comfortably within browser limits
  if (expW * expH <= 64_000_000) {
    try {
      const expCanvas = document.createElement('canvas');
      expCanvas.width = expW;
      expCanvas.height = expH;
      const ctx = expCanvas.getContext('2d');
      if (!ctx) throw new Error('No 2D context');

      ctx.clearRect(0, 0, expW, expH); // Guaranteed transparent RGBA background
      ctx.save();
      if (state.exportMirror) {
        ctx.translate(expW, 0);
        ctx.scale(-1, 1);
      }
      for (const item of sheetItems) {
        const design = designMap.get(item.designId);
        if (!design || !design.img) continue;
        drawItemToContext(ctx, item, design);
      }
      ctx.restore();

      const blob = await new Promise((resolve) => expCanvas.toBlob(b => resolve(b), 'image/png'));
      expCanvas.width = 1;
      expCanvas.height = 1;

      if (blob && blob.size > 0) {
        return { blob: await inject300DpiMetadata(blob), width: expW, height: expH };
      }
    } catch (_) {}
  }

  const blob = await renderSheetToPngBlobTiled(sheetItems, expW, expH);
  return { blob, width: expW, height: expH };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportSheets(indices) {
  const totalPlaced = state.sheets.reduce((s, sh) => s + sh.length, 0);
  if (totalPlaced === 0) {
    showToast('Place at least one design before exporting.');
    return;
  }

  el.btnExportCurrent.disabled = true;
  el.btnExportAll.disabled = true;

  try {
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      showToast(`Rendering Sheet ${idx + 1} (300 DPI Transparent PNG)...`, 15000);
      await new Promise(r => setTimeout(r, 30));
      const { blob, width, height } = await renderSheetToPngBlob(idx);
      const suffix = indices.length > 1 ? `-sheet-${idx + 1}` : '';
      const mirrorTag = state.exportMirror ? '-mirrored' : '';
      downloadBlob(blob, `dtf-gang-sheet-${width}x${height}-transparent${mirrorTag}${suffix}.png`);
      if (i < indices.length - 1) await new Promise(r => setTimeout(r, 350));
    }
    showToast(`Exported ${indices.length} print-ready 300 DPI transparent PNG(s)!`);
  } catch (err) {
    showToast(`Export failed: ${err.message || 'Memory limit reached'}`);
  } finally {
    el.btnExportCurrent.disabled = false;
    el.btnExportAll.disabled = false;
  }
}

export function exportSingleDesignPng(design) {
  const sw = design.natW;
  const sh = design.natH;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, sw, sh);
  ctx.drawImage(design.img, 0, 0, sw, sh);
  c.toBlob(async (blob) => {
    if (!blob) return;
    const withDpi = await inject300DpiMetadata(blob);
    const baseName = design.name.replace(/\.[^.]+$/, '');
    downloadBlob(withDpi, `${baseName}-transparent.png`);
    showToast(`Extracted "${baseName}-transparent.png"`);
  }, 'image/png');
}
