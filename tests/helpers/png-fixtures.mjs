import zlib from 'node:zlib';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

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

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  typeBuf.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 8 + data.length);
  return out;
}

/**
 * Encodes a raw RGBA Buffer (length = width * height * 4) into a lossless PNG Buffer.
 */
export function encodeRgbaPng(width, height, rgba, extraChunks = []) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw);

  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    ...extraChunks.map((c) => makeChunk(c.type, c.data)),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function makePhysChunkData(ppuX, ppuY, unit = 1) {
  const data = Buffer.alloc(9);
  data.writeUInt32BE(ppuX, 0);
  data.writeUInt32BE(ppuY, 4);
  data[8] = unit;
  return data;
}

function setPx(rgba, width, height, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const i = (y * width + x) * 4;
  rgba[i] = r;
  rgba[i + 1] = g;
  rgba[i + 2] = b;
  rgba[i + 3] = a;
}

function fillRect(rgba, width, height, x0, y0, w, h, r, g, b, a = 255) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      setPx(rgba, width, height, x, y, r, g, b, a);
    }
  }
}

function fillCircle(rgba, width, height, cx, cy, radius, r, g, b, a = 255) {
  const r2 = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        setPx(rgba, width, height, x, y, r, g, b, a);
      }
    }
  }
}

/**
 * Transparent canvas with an orange circle emblem on top and a crisp blue/white
 * bar representing bottom text (great for select/copy/extract/crop tests).
 */
export function createEmblemAndTextPng(width = 400, height = 480) {
  const rgba = Buffer.alloc(width * height * 4, 0);
  fillCircle(rgba, width, height, Math.round(width / 2), Math.round(height * 0.34), Math.round(width * 0.30), 249, 115, 22, 255);
  fillCircle(rgba, width, height, Math.round(width / 2), Math.round(height * 0.34), Math.round(width * 0.16), 251, 191, 36, 255);
  // Crisp bottom "text" blocks (distinct from top emblem)
  const barY = Math.round(height * 0.72);
  const barH = Math.round(height * 0.16);
  const barX = Math.round(width * 0.10);
  const barW = Math.round(width * 0.80);
  fillRect(rgba, width, height, barX, barY, Math.round(barW * 0.45), barH, 255, 255, 255, 255);
  fillRect(rgba, width, height, barX + Math.round(barW * 0.50), barY, Math.round(barW * 0.50), barH, 56, 189, 248, 255);
  return encodeRgbaPng(width, height, rgba);
}

/**
 * Transparent canvas with a teal diamond emblem on top and removable bottom noise marks.
 */
export function createEmblemWithNoisePng(width = 400, height = 480) {
  const rgba = Buffer.alloc(width * height * 4, 0);
  const cx = Math.round(width / 2);
  const cy = Math.round(height * 0.34);
  const rad = Math.round(width * 0.28);
  for (let y = cy - rad; y <= cy + rad; y++) {
    for (let x = cx - rad; x <= cx + rad; x++) {
      if (Math.abs(x - cx) + Math.abs(y - cy) <= rad) {
        setPx(rgba, width, height, x, y, 20, 184, 166, 255);
      }
    }
  }
  // Removable bottom noise bars
  const noiseY = Math.round(height * 0.74);
  fillRect(rgba, width, height, Math.round(width * 0.15), noiseY, Math.round(width * 0.70), Math.round(height * 0.10), 239, 68, 68, 255);
  return encodeRgbaPng(width, height, rgba);
}

/**
 * Simple transparent PNG containing a centered colored rounded-ish rectangle.
 */
export function createSolidShapePng(width = 600, height = 800, color = [245, 158, 11]) {
  const rgba = Buffer.alloc(width * height * 4, 0);
  const padX = Math.round(width * 0.15);
  const padY = Math.round(height * 0.12);
  fillRect(rgba, width, height, padX, padY, width - padX * 2, height - padY * 2, color[0], color[1], color[2], 255);
  return encodeRgbaPng(width, height, rgba);
}

function readFirstFiveInflatedBytes(idat) {
  return new Promise((resolve, reject) => {
    const inf = zlib.createInflate();
    let collected = Buffer.alloc(0);
    let done = false;
    inf.on('data', (chunk) => {
      if (done) return;
      collected = Buffer.concat([collected, chunk.subarray(0, Math.max(0, 5 - collected.length))]);
      if (collected.length >= 5) {
        done = true;
        inf.destroy();
        resolve(collected);
      }
    });
    inf.on('end', () => {
      if (!done) {
        done = true;
        resolve(collected);
      }
    });
    inf.on('error', (err) => {
      if (!done) {
        done = true;
        reject(err);
      }
    });
    inf.end(idat);
  });
}

/**
 * Parses a PNG Buffer into metadata and first pixel RGBA (handles large exports safely).
 */
export async function parsePngBuffer(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG signature');
  }
  const chunks = {};
  const chunkOrder = [];
  let pos = 8;
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const data = buf.subarray(pos + 8, pos + 8 + len);
    chunks[type] = chunks[type] || [];
    chunks[type].push(data);
    chunkOrder.push(type);
    pos += 12 + len;
  }

  const ihdr = chunks.IHDR?.[0];
  if (!ihdr) throw new Error('Missing IHDR chunk');
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const bitDepth = ihdr[8];
  const colorType = ihdr[9];

  const physBuf = chunks.pHYs?.[0];
  const phys = physBuf
    ? {
        ppuX: physBuf.readUInt32BE(0),
        ppuY: physBuf.readUInt32BE(4),
        unit: physBuf[8],
      }
    : null;

  let topLeftRgba = null;
  if (chunks.IDAT?.length && colorType === 6 && bitDepth === 8) {
    const idat = Buffer.concat(chunks.IDAT);
    const head = await readFirstFiveInflatedBytes(idat);
    if (head.length >= 5) {
      topLeftRgba = [head[1], head[2], head[3], head[4]];
    }
  }

  return {
    width,
    height,
    bitDepth,
    colorType,
    phys,
    physCount: chunks.pHYs?.length || 0,
    chunkOrder,
    topLeftRgba,
  };
}
