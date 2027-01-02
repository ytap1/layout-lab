import test from 'node:test';
import assert from 'node:assert/strict';
import { AlphaOccupancySheet, MaxRectsBin } from '../../js/packer.js';

function makeGridMask(rows, angle = 0) {
  const maskH = rows.length;
  const maskW = rows[0].length;
  const wordsPerRow = Math.ceil(maskW / 32) + 2;
  const baseBits = new Uint32Array(maskH * wordsPerRow);
  const checkRows = [];
  const dilSpans = [];

  for (let y = 0; y < maskH; y++) {
    let hasSolid = false;
    for (let x = 0; x < maskW; x++) {
      if (rows[y][x] === '#') {
        baseBits[y * wordsPerRow + (x >>> 5)] |= (1 << (x & 31)) >>> 0;
        hasSolid = true;
        dilSpans.push(y, x, x);
      }
    }
    if (hasSolid) checkRows.push(y);
  }

  const shifted = [];
  for (let s = 0; s < 32; s++) {
    const arr = new Uint32Array(maskH * wordsPerRow);
    for (let y = 0; y < maskH; y++) {
      let carry = 0;
      for (let w = 0; w < wordsPerRow; w++) {
        const val = baseBits[y * wordsPerRow + w];
        arr[y * wordsPerRow + w] = ((val << s) | carry) >>> 0;
        carry = s === 0 ? 0 : (val >>> (32 - s));
      }
    }
    shifted.push(arr);
  }

  return {
    maskW,
    maskH,
    bbW: maskW,
    bbH: maskH,
    angle,
    wordsPerRow,
    shifted,
    checkRows,
    dilSpans,
  };
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test('MaxRectsBin packs rectangles without overlaps and rotates when beneficial', () => {
  const bin = new MaxRectsBin(500, 400);
  const placed = [];

  const r1 = bin.insert(300, 200, false);
  const r2 = bin.insert(300, 150, true); // rotated -> fits alongside or cleanly below
  const r3 = bin.insert(180, 180, false);
  assert.ok(r1 && r2 && r3);
  placed.push(r1, r2, r3);

  for (const r of placed) {
    assert.ok(r.x >= 0 && r.y >= 0);
    assert.ok(r.x + r.w <= 500 && r.y + r.h <= 400);
  }
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      assert.equal(rectsOverlap(placed[i], placed[j]), false, `rect ${i} overlaps rect ${j}`);
    }
  }

  // Impossible oversize item rejected cleanly
  assert.equal(bin.insert(600, 100, false), null);
});

test('AlphaOccupancySheet tucks a small graphic inside an L-shape concave pocket', () => {
  // Exact 6x6 sheet so the only valid top-row fit is inside the L-shape pocket
  const sheet = new AlphaOccupancySheet(6, 6, 1, 0);
  const lShape = makeGridMask([
    '##....',
    '##....',
    '##....',
    '##....',
    '######',
    '######',
  ]);
  const smallSquare = makeGridMask([
    '###',
    '###',
    '###',
  ]);

  assert.equal(sheet.canPlace(lShape, 0, 0), true);
  sheet.stamp(lShape, 0, 0);

  // Small 3x3 MUST fit inside the empty top-right pocket of the L-shape (gx >= 2, gy = 0)
  const hit = sheet.findBest([smallSquare]);
  assert.ok(hit, 'Expected small square to tuck into L-shape pocket');
  assert.ok(hit.gx >= 2 && hit.gx <= 3, `Expected tucked gx inside pocket, got ${hit.gx}`);
  assert.equal(hit.gy, 0);
  assert.equal(sheet.canPlace(smallSquare, hit.gx, hit.gy), true);
  // Must NOT allow overlapping the solid stem of the L-shape
  assert.equal(sheet.canPlace(smallSquare, 0, 0), false);
});
