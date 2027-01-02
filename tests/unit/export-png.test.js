import test from 'node:test';
import assert from 'node:assert/strict';
import { PIXELS_PER_METER_300DPI } from '../../js/state.js';
import {
  crc32,
  makePngChunk,
  buildPhysChunk,
  inject300DpiMetadata,
} from '../../js/export-png.js';
import {
  encodeRgbaPng,
  makePhysChunkData,
  parsePngBuffer,
} from '../helpers/png-fixtures.mjs';

test('crc32 and buildPhysChunk emit exact 300 DPI pHYs metadata', () => {
  // Standard CRC-32 test vector
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const physChunk = buildPhysChunk();
  assert.equal(physChunk.length, 21); // 4 len + 4 type + 9 data + 4 crc
  assert.equal(new TextDecoder().decode(physChunk.slice(4, 8)), 'pHYs');
  const dv = new DataView(physChunk.buffer, physChunk.byteOffset, physChunk.byteLength);
  assert.equal(dv.getUint32(8, false), PIXELS_PER_METER_300DPI);
  assert.equal(dv.getUint32(12, false), PIXELS_PER_METER_300DPI);
  assert.equal(physChunk[16], 1); // meter unit

  const custom = makePngChunk('tEXt', new Uint8Array([65, 66]));
  assert.equal(custom.length, 14);
});

test('inject300DpiMetadata inserts 300 DPI pHYs right after IHDR and strips stale pHYs', async () => {
  const rgba = Buffer.alloc(4 * 4 * 4, 0);
  // Paint pixel (1,1) solid red, leave (0,0) transparent
  const idx = (1 * 4 + 1) * 4;
  rgba[idx] = 255;
  rgba[idx + 3] = 255;

  // Build PNG containing a WRONG 72 DPI pHYs chunk (2835 px/m)
  const stalePng = encodeRgbaPng(4, 4, rgba, [
    { type: 'pHYs', data: makePhysChunkData(2835, 2835, 1) },
  ]);
  const staleParsed = await parsePngBuffer(stalePng);
  assert.equal(staleParsed.phys.ppuX, 2835);

  const outBlob = await inject300DpiMetadata(new Blob([stalePng], { type: 'image/png' }));
  const outBuf = Buffer.from(await outBlob.arrayBuffer());
  const parsed = await parsePngBuffer(outBuf);

  assert.equal(parsed.width, 4);
  assert.equal(parsed.height, 4);
  assert.equal(parsed.colorType, 6);
  assert.equal(parsed.physCount, 1, 'Stale pHYs must be replaced, not duplicated');
  assert.deepEqual(parsed.phys, {
    ppuX: PIXELS_PER_METER_300DPI,
    ppuY: PIXELS_PER_METER_300DPI,
    unit: 1,
  });
  assert.equal(parsed.chunkOrder[0], 'IHDR');
  assert.equal(parsed.chunkOrder[1], 'pHYs');
  assert.deepEqual(parsed.topLeftRgba, [0, 0, 0, 0]);
});
