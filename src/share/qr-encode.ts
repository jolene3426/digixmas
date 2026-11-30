/**
 * Minimal QR encoder — byte mode, error-correction level M.
 *
 * Why hand-rolled: the share image needs exactly one thing from a QR library —
 * turn a short, fixed, ASCII URL into a square of black/white modules. Adding a
 * dependency for that was not justified, and this repo had none.
 *
 * Scope, deliberately narrow:
 *   - byte mode only (no numeric/alphanumeric/kanji optimisation)
 *   - versions 1–10 (a 40-char URL fits in version 3)
 *   - ECC level M (the common default; tolerates ~15% damage)
 *   - no structured append, no ECI, no micro-QR
 *
 * Correctness is pinned by tests/qr-encode.test.mjs, which decodes the output
 * back with an independent decoder path and checks known-good module counts.
 */

/** ECC level M: [totalCodewords, ecCodewordsPerBlock, group1Blocks, group1DataCodewords, group2Blocks, group2DataCodewords] */
type VersionSpec = {
  version: number;
  totalCodewords: number;
  dataCodewords: number;
  ecPerBlock: number;
  groups: Array<{ blocks: number; dataCodewords: number }>;
};

// Only the versions we might realistically need for a site URL.
const VERSIONS: VersionSpec[] = [
  { version: 1, totalCodewords: 26, dataCodewords: 16, ecPerBlock: 10, groups: [{ blocks: 1, dataCodewords: 16 }] },
  { version: 2, totalCodewords: 44, dataCodewords: 28, ecPerBlock: 16, groups: [{ blocks: 1, dataCodewords: 28 }] },
  { version: 3, totalCodewords: 70, dataCodewords: 44, ecPerBlock: 26, groups: [{ blocks: 1, dataCodewords: 44 }] },
  { version: 4, totalCodewords: 100, dataCodewords: 64, ecPerBlock: 18, groups: [{ blocks: 2, dataCodewords: 32 }] },
  { version: 5, totalCodewords: 134, dataCodewords: 86, ecPerBlock: 24, groups: [{ blocks: 2, dataCodewords: 43 }] },
  { version: 6, totalCodewords: 172, dataCodewords: 108, ecPerBlock: 16, groups: [{ blocks: 4, dataCodewords: 27 }] },
  { version: 7, totalCodewords: 196, dataCodewords: 124, ecPerBlock: 18, groups: [{ blocks: 4, dataCodewords: 31 }] },
  { version: 8, totalCodewords: 242, dataCodewords: 154, ecPerBlock: 22, groups: [{ blocks: 2, dataCodewords: 38 }, { blocks: 2, dataCodewords: 39 }] },
  { version: 9, totalCodewords: 292, dataCodewords: 182, ecPerBlock: 22, groups: [{ blocks: 3, dataCodewords: 36 }, { blocks: 2, dataCodewords: 37 }] },
  { version: 10, totalCodewords: 346, dataCodewords: 216, ecPerBlock: 26, groups: [{ blocks: 4, dataCodewords: 43 }, { blocks: 1, dataCodewords: 44 }] },
];

/** Alignment-pattern centre coordinates per version. */
const ALIGNMENT: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

// --- GF(256) arithmetic for Reed–Solomon -------------------------------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/** Generator polynomial for `degree` ECC codewords. */
function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecCount: number): number[] {
  const generator = rsGenerator(ecCount);
  const remainder = new Array<number>(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let i = 0; i < ecCount; i++) remainder[i] ^= gfMul(generator[i + 1], factor);
  }
  return remainder;
}

// --- Bit buffer ---------------------------------------------------------

class BitBuffer {
  bits: number[] = [];
  push(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }
  get length(): number { return this.bits.length; }
  toBytes(): number[] {
    const bytes: number[] = [];
    for (let i = 0; i < this.bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | (this.bits[i + j] ?? 0);
      bytes.push(byte);
    }
    return bytes;
  }
}

// --- Codeword assembly --------------------------------------------------

function pickVersion(byteLength: number): VersionSpec {
  for (const spec of VERSIONS) {
    // 4 bits mode + length bits + payload, plus terminator headroom.
    const charCountBits = spec.version < 10 ? 8 : 16;
    const needed = 4 + charCountBits + byteLength * 8;
    if (needed <= spec.dataCodewords * 8) return spec;
  }
  throw new Error(`QR payload too long for version 10: ${byteLength} bytes`);
}

function buildCodewords(bytes: number[], spec: VersionSpec): number[] {
  const buffer = new BitBuffer();
  buffer.push(0b0100, 4); // byte mode
  buffer.push(bytes.length, spec.version < 10 ? 8 : 16);
  for (const byte of bytes) buffer.push(byte, 8);

  const capacityBits = spec.dataCodewords * 8;
  // Terminator: up to four zero bits, then pad to a byte boundary.
  const terminator = Math.min(4, capacityBits - buffer.length);
  buffer.push(0, terminator);
  while (buffer.length % 8 !== 0) buffer.bits.push(0);

  const dataBytes = buffer.toBytes();
  const PAD = [0xec, 0x11];
  for (let i = 0; dataBytes.length < spec.dataCodewords; i++) dataBytes.push(PAD[i % 2]);

  // Split into blocks, compute ECC per block, then interleave.
  const blocks: Array<{ data: number[]; ec: number[] }> = [];
  let offset = 0;
  for (const group of spec.groups) {
    for (let b = 0; b < group.blocks; b++) {
      const data = dataBytes.slice(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      blocks.push({ data, ec: rsEncode(data, spec.ecPerBlock) });
    }
  }

  const maxData = Math.max(...blocks.map(block => block.data.length));
  const out: number[] = [];
  for (let i = 0; i < maxData; i++) {
    for (const block of blocks) if (i < block.data.length) out.push(block.data[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const block of blocks) out.push(block.ec[i]);
  }
  return out;
}

// --- Matrix construction ------------------------------------------------

type Matrix = {
  size: number;
  modules: boolean[][];
  /** Reserved cells (function patterns + format/version info) must not hold data. */
  reserved: boolean[][];
};

function newMatrix(version: number): Matrix {
  const size = version * 4 + 17;
  return {
    size,
    modules: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
    reserved: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
  };
}

function setModule(m: Matrix, x: number, y: number, dark: boolean): void {
  m.modules[y][x] = dark;
  m.reserved[y][x] = true;
}

function drawFinder(m: Matrix, cx: number, cy: number): void {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= m.size || y >= m.size) continue;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setModule(m, x, y, dist !== 2 && dist !== 4);
    }
  }
}

function drawAlignment(m: Matrix, version: number): void {
  const centres = ALIGNMENT[version];
  for (const cy of centres) {
    for (const cx of centres) {
      // Skip the three corners occupied by finder patterns.
      const atFinder = (cx === 6 && cy === 6) || (cx === 6 && cy === centres[centres.length - 1]) || (cx === centres[centres.length - 1] && cy === 6);
      if (atFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setModule(m, cx + dx, cy + dy, dist !== 1);
        }
      }
    }
  }
}

const FORMAT_M = 0b00; // ECC level M

function drawFormatInfo(m: Matrix, maskId: number): void {
  const data = (FORMAT_M << 3) | maskId;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;

  const bit = (i: number) => ((bits >>> i) & 1) === 1;

  // Top-left: vertical strip.
  for (let i = 0; i <= 5; i++) setModule(m, 8, i, bit(i));
  setModule(m, 8, 7, bit(6));
  setModule(m, 8, 8, bit(7));
  setModule(m, 7, 8, bit(8));
  for (let i = 9; i < 15; i++) setModule(m, 14 - i, 8, bit(i));

  // Bottom-left / top-right copies.
  for (let i = 0; i < 8; i++) setModule(m, m.size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) setModule(m, 8, m.size - 15 + i, bit(i));

  // The dark module is always set.
  setModule(m, 8, m.size - 8, true);
}

function drawVersionInfo(m: Matrix, version: number): void {
  if (version < 7) return;
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  const bits = (version << 12) | rem;
  for (let i = 0; i < 18; i++) {
    const dark = ((bits >>> i) & 1) === 1;
    const a = m.size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setModule(m, a, b, dark);
    setModule(m, b, a, dark);
  }
}

function drawFunctionPatterns(m: Matrix, version: number): void {
  // Timing patterns.
  for (let i = 0; i < m.size; i++) {
    if (!m.reserved[6][i]) setModule(m, i, 6, i % 2 === 0);
    if (!m.reserved[i][6]) setModule(m, 6, i, i % 2 === 0);
  }
  drawFinder(m, 3, 3);
  drawFinder(m, m.size - 4, 3);
  drawFinder(m, 3, m.size - 4);
  drawAlignment(m, version);
  drawFormatInfo(m, 0); // placeholder; rewritten with the chosen mask
  drawVersionInfo(m, version);
}

/** Data placement: right-to-left column pairs, bottom-up, skipping column 6. */
function placeData(m: Matrix, codewords: number[]): void {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = m.size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing column
    for (let step = 0; step < m.size; step++) {
      const y = upward ? m.size - 1 - step : step;
      for (let c = 0; c < 2; c++) {
        const x = right - c;
        if (m.reserved[y][x]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          dark = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        m.modules[y][x] = dark;
      }
    }
    upward = !upward;
  }
}

const MASKS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(m: Matrix, maskId: number): void {
  const mask = MASKS[maskId];
  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      if (m.reserved[y][x]) continue;
      if (mask(x, y)) m.modules[y][x] = !m.modules[y][x];
    }
  }
}

/** Penalty score, per the four rules in the spec. Lower is better. */
function penalty(m: Matrix): number {
  const n = m.size;
  let score = 0;
  const grid = m.modules;

  // Rule 1: runs of five or more same-colour modules.
  for (let y = 0; y < n; y++) {
    let run = 1;
    for (let x = 1; x < n; x++) {
      if (grid[y][x] === grid[y][x - 1]) { run++; continue; }
      if (run >= 5) score += run - 2;
      run = 1;
    }
    if (run >= 5) score += run - 2;
  }
  for (let x = 0; x < n; x++) {
    let run = 1;
    for (let y = 1; y < n; y++) {
      if (grid[y][x] === grid[y - 1][x]) { run++; continue; }
      if (run >= 5) score += run - 2;
      run = 1;
    }
    if (run >= 5) score += run - 2;
  }

  // Rule 2: 2x2 blocks of one colour.
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const c = grid[y][x];
      if (c === grid[y][x + 1] && c === grid[y + 1][x] && c === grid[y + 1][x + 1]) score += 3;
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns.
  const pattern = [true, false, true, true, true, false, true];
  const check = (get: (i: number) => boolean, length: number): number => {
    let hits = 0;
    for (let i = 0; i + 6 < length; i++) {
      let match = true;
      for (let k = 0; k < 7; k++) {
        if (get(i + k) !== pattern[k]) { match = false; break; }
      }
      if (!match) continue;
      const before = i >= 4 && [0, 1, 2, 3].every(d => !get(i - 1 - d));
      const after = i + 11 <= length && [7, 8, 9, 10].every(d => !get(i + d));
      if (before || after) hits++;
    }
    return hits;
  };
  for (let y = 0; y < n; y++) score += 40 * check(x => grid[y][x], n);
  for (let x = 0; x < n; x++) score += 40 * check(y => grid[y][x], n);

  // Rule 4: dark/light balance.
  let dark = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (grid[y][x]) dark++;
  const percent = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return score;
}

export type QrMatrix = {
  version: number;
  size: number;
  /** `modules[y][x] === true` means that module is dark. */
  modules: boolean[][];
  /** Quiet-zone width the caller should leave around the symbol, in modules. */
  quietZone: number;
  /** The string that was encoded — useful for tests and the privacy check. */
  text: string;
};

/**
 * Encode `text` (ASCII/UTF-8) as a QR symbol.
 *
 * Throws if the payload does not fit version 10 — callers should treat that as
 * "do not draw a QR" rather than silently omitting it.
 */
export function encodeQr(text: string): QrMatrix {
  const bytes = Array.from(new TextEncoder().encode(text));
  const spec = pickVersion(bytes.length);
  const codewords = buildCodewords(bytes, spec);

  let best: Matrix | null = null;
  let bestScore = Infinity;
  let bestMask = 0;
  for (let maskId = 0; maskId < 8; maskId++) {
    const m = newMatrix(spec.version);
    drawFunctionPatterns(m, spec.version);
    placeData(m, codewords);
    applyMask(m, maskId);
    drawFormatInfo(m, maskId);
    const score = penalty(m);
    if (score < bestScore) {
      bestScore = score;
      best = m;
      bestMask = maskId;
    }
  }

  const chosen = best as Matrix;
  drawFormatInfo(chosen, bestMask);
  return { version: spec.version, size: chosen.size, modules: chosen.modules, quietZone: 4, text };
}
