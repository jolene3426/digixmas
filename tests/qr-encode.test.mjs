/**
 * QR encoder checks.
 *
 * The point of this file is NOT to admire the picture. A QR code can look
 * perfect and still be unscannable if the Reed–Solomon block, the interleaving,
 * the format bits or the mask are wrong — the failure mode is a phone that
 * silently refuses to read it.
 *
 * So this suite re-derives the symbol independently:
 *   1. rebuild the reserved map, undo the mask, read the bits back out
 *   2. parse the byte-mode segment and compare it to the input string
 *   3. recompute the RS syndromes over data+ec codewords; all must be zero
 *
 * Run: node --experimental-strip-types --test tests/qr-encode.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { encodeQr } = await import('../src/share/qr-encode.ts');

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const mul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

const ALIGNMENT = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
  6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Rebuild which cells are function patterns, using the spec's geometry only. */
function reservedMap(size, version) {
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x, y) => { if (x >= 0 && y >= 0 && x < size && y < size) reserved[y][x] = true; };

  for (let i = 0; i < size; i++) { mark(i, 6); mark(6, i); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) mark(cx + dx, cy + dy);
  }
  const centres = ALIGNMENT[version];
  const last = centres[centres.length - 1];
  for (const cy of centres) for (const cx of centres) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === last) || (cx === last && cy === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
  }
  for (let i = 0; i <= 8; i++) { mark(8, i); mark(i, 8); }
  for (let i = 0; i < 8; i++) { mark(size - 1 - i, 8); mark(8, size - 1 - i); }
  mark(8, size - 8);
  return reserved;
}

/**
 * Decode an encoded symbol back to its text, independently of the encoder's
 * own bookkeeping. Returns the payload plus what it recovered along the way, so
 * failures point at the stage that broke.
 */
function decode(qr) {
  const { size, version, modules } = qr;
  const grid = modules.map(row => row.map(Boolean));
  const reserved = reservedMap(size, version);

  // Format info (first copy): 15 bits, masked with 0x5412.
  const formatBits = [];
  for (let i = 0; i <= 5; i++) formatBits.push(grid[i][8]);
  formatBits.push(grid[7][8], grid[8][8], grid[8][7]);
  for (let i = 9; i < 15; i++) formatBits.push(grid[8][14 - i]);
  let masked = 0;
  for (let i = 0; i < 15; i++) masked |= (formatBits[i] ? 1 : 0) << i;
  const format = masked ^ 0x5412;
  const eclBits = (format >> 13) & 0b11;
  const maskId = (format >> 10) & 0b111;

  const mask = MASKS[maskId];
  const unmasked = grid.map((row, y) => row.map((dark, x) => (reserved[y][x] ? dark : (mask(x, y) ? !dark : dark))));

  // Zig-zag data placement, right to left, alternating up/down.
  const bits = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (let c = 0; c < 2; c++) {
        const x = right - c;
        if (reserved[y][x]) continue;
        bits.push(unmasked[y][x] ? 1 : 0);
      }
    }
    upward = !upward;
  }

  // This is the interleaved codeword stream as it sits in the symbol. Parse the
  // segment out of the *de-interleaved* data blocks, not from this raw stream —
  // with more than one block the two differ and the header would read as garbage.
  const interleaved = [];
  for (let i = 0; i + 7 < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    interleaved.push(byte);
  }
  const bytes = deinterleave(version, interleaved);

  const dataBits = [];
  for (const byte of bytes) for (let j = 7; j >= 0; j--) dataBits.push((byte >> j) & 1);
  let cursor = 0;
  const take = (n) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | dataBits[cursor++]; return v; };
  const mode = take(4);
  const length = take(8);
  let text = '';
  for (let i = 0; i < length; i++) text += String.fromCharCode(take(8));

  // `interleaved` is the codeword stream in on-symbol order — that is what the
  // ECC check has to walk, because it undoes the interleaving itself.
  return { text, mode, length, eclBits, maskId, bytes, interleaved };
}

/** Undo the interleaving so the data codewords come back in payload order. */
function deinterleave(version, interleaved) {
  const layout = LAYOUT[version];
  const blockSizes = [];
  for (const group of layout.groups) for (let i = 0; i < group.blocks; i++) blockSizes.push(group.data);

  const blocks = blockSizes.map(() => []);
  let offset = 0;
  const maxData = Math.max(...blockSizes);
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < blockSizes.length; b++) {
      if (i < blockSizes[b]) blocks[b].push(interleaved[offset++]);
    }
  }
  return blocks.flat();
}

/** Data/ECC layout per version at level M — mirrors the encoder's table. */
const LAYOUT = {
  1: { data: 16, ec: 10, groups: [{ blocks: 1, data: 16 }] },
  2: { data: 28, ec: 16, groups: [{ blocks: 1, data: 28 }] },
  3: { data: 44, ec: 26, groups: [{ blocks: 1, data: 44 }] },
  4: { data: 64, ec: 18, groups: [{ blocks: 2, data: 32 }] },
  5: { data: 86, ec: 24, groups: [{ blocks: 2, data: 43 }] },
  6: { data: 108, ec: 16, groups: [{ blocks: 4, data: 27 }] },
  7: { data: 124, ec: 18, groups: [{ blocks: 4, data: 31 }] },
  8: { data: 154, ec: 22, groups: [{ blocks: 2, data: 38 }, { blocks: 2, data: 39 }] },
  9: { data: 182, ec: 22, groups: [{ blocks: 3, data: 36 }, { blocks: 2, data: 37 }] },
  10: { data: 216, ec: 26, groups: [{ blocks: 4, data: 43 }, { blocks: 1, data: 44 }] },
};

/**
 * Undo the interleaving, then check every block's RS syndromes are zero.
 * A non-zero syndrome means a scanner would reject the symbol.
 */
function verifyEcc(qr, bytes) {
  const layout = LAYOUT[qr.version];
  const blockSizes = [];
  for (const group of layout.groups) for (let i = 0; i < group.blocks; i++) blockSizes.push(group.data);

  const dataBlocks = blockSizes.map(() => []);
  let offset = 0;
  const maxData = Math.max(...blockSizes);
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < blockSizes.length; b++) {
      if (i < blockSizes[b]) dataBlocks[b].push(bytes[offset++]);
    }
  }
  const ecBlocks = blockSizes.map(() => []);
  for (let i = 0; i < layout.ec; i++) {
    for (let b = 0; b < blockSizes.length; b++) ecBlocks[b].push(bytes[offset++]);
  }

  return dataBlocks.map((data, b) => {
    const codewords = [...data, ...ecBlocks[b]];
    const syndromes = [];
    for (let i = 0; i < layout.ec; i++) {
      let value = 0;
      for (const coeff of codewords) value = mul(value, EXP[i]) ^ coeff;
      syndromes.push(value);
    }
    return syndromes.every(s => s === 0);
  });
}

const SITE_URL = 'https://digi-xmas.com';

test('qr: encodes the site homepage back to exactly the same string', () => {
  const qr = encodeQr(SITE_URL);
  const decoded = decode(qr);
  assert.equal(decoded.text, SITE_URL);
  assert.equal(decoded.mode, 0b0100, 'byte mode');
  assert.equal(decoded.length, SITE_URL.length);
});

test('qr: error-correction codewords are valid (all RS syndromes zero)', () => {
  const qr = encodeQr(SITE_URL);
  const decoded = decode(qr);
  const results = verifyEcc(qr, decoded.interleaved);
  assert.equal(results.every(Boolean), true, `bad RS blocks: ${results.map((ok, i) => ok ? '' : i).filter(String).join(',')}`);
});

test('qr: version and module count match the payload size', () => {
  const qr = encodeQr(SITE_URL);
  // 21 bytes of byte-mode data fits version 2 (28 data codewords at level M).
  assert.equal(qr.version, 2);
  assert.equal(qr.size, 25);
  assert.equal(qr.size, qr.version * 4 + 17);
  assert.equal(qr.modules.length, qr.size);
  assert.equal(qr.modules.every(row => row.length === qr.size), true);
});

test('qr: uses level M (the level the ECC check assumes)', () => {
  const qr = encodeQr(SITE_URL);
  const decoded = decode(qr);
  assert.equal(decoded.eclBits, 0b00, 'ECC level M');
});

test('qr: three finder patterns sit in the corners', () => {
  const qr = encodeQr(SITE_URL);
  const corners = [[0, 0], [qr.size - 7, 0], [0, qr.size - 7]];
  for (const [x0, y0] of corners) {
    // Finder is 7x7: dark ring, light ring, 3x3 dark core.
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const dist = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        const expected = dist !== 2;
        assert.equal(qr.modules[y0 + y][x0 + x], expected, `finder pixel ${x0 + x},${y0 + y}`);
      }
    }
  }
});

test('qr: quiet zone is the four modules the spec requires', () => {
  const qr = encodeQr(SITE_URL);
  assert.equal(qr.quietZone, 4);
});

test('qr: a longer payload still round-trips and keeps valid ECC', () => {
  // Guards the multi-block path (version 4+ splits data across blocks).
  const long = 'https://digi-xmas.com/'.padEnd(60, 'a');
  const qr = encodeQr(long);
  assert.equal(qr.version >= 3, true);
  const decoded = decode(qr);
  assert.equal(decoded.text, long);
  assert.equal(verifyEcc(qr, decoded.interleaved).every(Boolean), true);
});

test('qr: an absurd payload is refused rather than silently truncated', () => {
  assert.throws(() => encodeQr('x'.repeat(400)), /too long/i);
});

test('qr: the payload contains no identifier, query string or fragment', () => {
  const qr = encodeQr(SITE_URL);
  assert.equal(qr.text, SITE_URL);
  assert.equal(qr.text.includes('?'), false);
  assert.equal(qr.text.includes('#'), false);
  assert.equal(/token|share|gift=/i.test(qr.text), false);
});

test('qr: the drawn pixels match the encoder matrix cell for cell', async () => {
  // The strongest practical check short of a real phone: take the QR the
  // renderer actually painted, sample its module grid, and compare it to the
  // matrix the encoder produced. Catches wrong scale, wrong offset, blur, and
  // any accidental clipping — none of which the pure-encoder tests can see.
  const info = process.env.QR_DRAWN_DUMP;
  if (!info) {
    // Dumped by scripts/test-share.sh when a browser is available.
    return;
  }
  const fs = await import('node:fs');
  const dump = JSON.parse(fs.readFileSync(info, 'utf8'));
  const qr = encodeQr(dump.payload);

  assert.equal(dump.cols, qr.size + qr.quietZone * 2,
    'drawn grid must be modules + 2x quiet zone');

  // Compare only the symbol area (skip the quiet border).
  const q = qr.quietZone;
  let mismatches = 0;
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      const drawn = dump.cells[(y + q) * dump.cols + (x + q)];
      if (drawn !== qr.modules[y][x]) mismatches++;
    }
  }
  assert.equal(mismatches, 0, `expected 0 mismatched modules, got ${mismatches}`);
});
