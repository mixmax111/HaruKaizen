/**
 * Dependency-free ISO/IEC 18004 QR Code (Model 2, Byte mode, Versions 1–10, EC Levels L & M)
 * matrix & crisp SVG path generator.
 */

export type QrEcLevel = 'L' | 'M';

export interface QrEncodeOptions {
  /** Preferred error correction level (default: 'M'). */
  ecLevel?: QrEcLevel;
  /**
   * When true and ecLevel is 'M', automatically falls back to 'L' for payloads
   * between 214 and 271 UTF-8 bytes so Version 10 can still encode long URLs.
   * Defaults to true.
   */
  allowFallbackToL?: boolean;
  /** Number of light quiet-zone modules around the symbol (ISO standard: 4). */
  quietZone?: number;
}

export interface QrMatrixResult {
  version: number;
  size: number;
  ecLevel: QrEcLevel;
  quietZone: number;
  modules: boolean[][];
}

export interface QrSvgData extends QrMatrixResult {
  viewBoxSize: number;
  viewBox: string;
  pathD: string;
}

interface EcBlockSpec {
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
}

// ISO/IEC 18004 Table 9 — Error correction characteristics for Versions 1–10 (Levels L & M)
const EC_SPECS: Readonly<Record<number, Readonly<Record<QrEcLevel, EcBlockSpec>>>> = {
  1: {
    L: { ecPerBlock: 7, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0 },
  },
  2: {
    L: { ecPerBlock: 10, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0 },
  },
  3: {
    L: { ecPerBlock: 15, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0 },
  },
  4: {
    L: { ecPerBlock: 20, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0 },
  },
  5: {
    L: { ecPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0 },
  },
  6: {
    L: { ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0 },
  },
  7: {
    L: { ecPerBlock: 20, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0 },
  },
  8: {
    L: { ecPerBlock: 24, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39 },
  },
  9: {
    L: { ecPerBlock: 30, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0 },
    M: { ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37 },
  },
  10: {
    L: { ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 2, g2Data: 69 },
    M: { ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44 },
  },
};

// ISO/IEC 18004 Annex E — Alignment pattern center coordinates for Versions 1–10
const ALIGNMENT_LOCATIONS: Readonly<Record<number, readonly number[]>> = {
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

// GF(256) lookup tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let value = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) {
      value ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function computeRsEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount);
  const buffer = new Uint8Array(data.length + ecCount);
  buffer.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const factor = buffer[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) {
        buffer[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return buffer.slice(data.length);
}

function getTotalDataCodewords(spec: EcBlockSpec): number {
  return spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
}

function getByteCapacity(version: number, ecLevel: QrEcLevel): number {
  const spec = EC_SPECS[version][ecLevel];
  const totalDataBits = getTotalDataCodewords(spec) * 8;
  const headerBits = 4 + (version <= 9 ? 8 : 16);
  return Math.floor((totalDataBits - headerBits) / 8);
}

function selectVersionAndEcLevel(
  byteLength: number,
  preferredEc: QrEcLevel,
  allowFallbackToL: boolean
): { version: number; ecLevel: QrEcLevel } {
  for (let v = 1; v <= 10; v++) {
    if (byteLength <= getByteCapacity(v, preferredEc)) {
      return { version: v, ecLevel: preferredEc };
    }
  }

  if (preferredEc === 'M' && allowFallbackToL) {
    for (let v = 1; v <= 10; v++) {
      if (byteLength <= getByteCapacity(v, 'L')) {
        return { version: v, ecLevel: 'L' };
      }
    }
  }

  const maxCap = getByteCapacity(10, allowFallbackToL ? 'L' : preferredEc);
  throw new RangeError(
    `Payload QR troppo lungo (${byteLength} byte UTF-8; massimo supportato ${maxCap} byte per Versione 10).`
  );
}

function encodeDataCodewords(
  bytes: Uint8Array,
  version: number,
  totalDataCodewords: number
): Uint8Array {
  const bits: number[] = [];
  const pushBits = (value: number, bitCount: number) => {
    for (let i = bitCount - 1; i >= 0; i--) {
      bits.push((value >> i) & 1);
    }
  };

  // Mode indicator: Byte mode (0100)
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for V1–V9, 16 bits for V10+
  pushBits(bytes.length, version <= 9 ? 8 : 16);

  for (const byte of bytes) {
    pushBits(byte, 8);
  }

  const maxBits = totalDataCodewords * 8;
  const terminatorLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminatorLen; i++) {
    bits.push(0);
  }

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = new Uint8Array(totalDataCodewords);
  const byteLen = bits.length / 8;
  for (let i = 0; i < byteLen; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | bits[i * 8 + b];
    }
    codewords[i] = val;
  }

  // Pad remaining capacity with alternating 0xEC and 0x11
  for (let i = byteLen; i < totalDataCodewords; i++) {
    codewords[i] = (i - byteLen) % 2 === 0 ? 0xec : 0x11;
  }

  return codewords;
}

function interleaveCodewords(dataCodewords: Uint8Array, spec: EcBlockSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.g1Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(block);
    ecBlocks.push(computeRsEc(block, spec.ecPerBlock));
  }

  for (let i = 0; i < spec.g2Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(block);
    ecBlocks.push(computeRsEc(block, spec.ecPerBlock));
  }

  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  const totalCodewords = getTotalDataCodewords(spec) + (spec.g1Blocks + spec.g2Blocks) * spec.ecPerBlock;
  const interleaved = new Uint8Array(totalCodewords);
  let outIdx = 0;

  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        interleaved[outIdx++] = block[i];
      }
    }
  }

  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ecBlock of ecBlocks) {
      interleaved[outIdx++] = ecBlock[i];
    }
  }

  return interleaved;
}

function createBooleanMatrix(size: number): boolean[][] {
  return Array.from({ length: size }, () => Array<boolean>(size).fill(false));
}

function cloneMatrix(src: boolean[][]): boolean[][] {
  return src.map((row) => row.slice());
}

function addFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  top: number,
  left: number
): void {
  const size = modules.length;
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = top + r;
      const cc = left + c;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      isFunction[rr][cc] = true;
      const inFinder = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const isDark =
        inFinder &&
        (r === 0 ||
          r === 6 ||
          c === 0 ||
          c === 6 ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      modules[rr][cc] = isDark;
    }
  }
}

function addAlignmentPatterns(
  modules: boolean[][],
  isFunction: boolean[][],
  version: number
): void {
  const size = modules.length;
  const locations = ALIGNMENT_LOCATIONS[version];
  for (const centerR of locations) {
    for (const centerC of locations) {
      const overlapsTopLeft = centerR <= 8 && centerC <= 8;
      const overlapsTopRight = centerR <= 8 && centerC >= size - 8;
      const overlapsBottomLeft = centerR >= size - 8 && centerC <= 8;
      if (overlapsTopLeft || overlapsTopRight || overlapsBottomLeft) continue;

      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const rr = centerR + dr;
          const cc = centerC + dc;
          isFunction[rr][cc] = true;
          modules[rr][cc] =
            Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
        }
      }
    }
  }
}

function addTimingPatterns(modules: boolean[][], isFunction: boolean[][]): void {
  const size = modules.length;
  for (let i = 8; i < size - 8; i++) {
    const isDark = i % 2 === 0;
    modules[6][i] = isDark;
    isFunction[6][i] = true;
    modules[i][6] = isDark;
    isFunction[i][6] = true;
  }
}

function reserveFormatAndDarkModule(modules: boolean[][], isFunction: boolean[][]): void {
  const size = modules.length;
  for (let i = 0; i <= 8; i++) {
    isFunction[8][i] = true;
    isFunction[i][8] = true;
  }
  for (let i = size - 8; i < size; i++) {
    isFunction[8][i] = true;
  }
  for (let i = size - 7; i < size; i++) {
    isFunction[i][8] = true;
  }
  // Fixed dark module at (4*version + 9, 8) = (size - 8, 8)
  modules[size - 8][8] = true;
  isFunction[size - 8][8] = true;
}

function getVersionInfoBits(version: number): number {
  let rem = version << 12;
  for (let bit = 17; bit >= 12; bit--) {
    if ((rem >> bit) & 1) {
      rem ^= 0x1f25 << (bit - 12);
    }
  }
  return (version << 12) | rem;
}

function addVersionInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  version: number
): void {
  if (version < 7) return;
  const size = modules.length;
  const bits = getVersionInfoBits(version);
  for (let i = 0; i < 18; i++) {
    const isDark = ((bits >> i) & 1) === 1;
    const a = Math.floor(i / 3);
    const b = i % 3;
    modules[size - 11 + b][a] = isDark;
    isFunction[size - 11 + b][a] = true;
    modules[a][size - 11 + b] = isDark;
    isFunction[a][size - 11 + b] = true;
  }
}

function placeDataBits(
  modules: boolean[][],
  isFunction: boolean[][],
  codewords: Uint8Array
): void {
  const size = modules.length;
  const totalDataBits = codewords.length * 8;
  let bitIdx = 0;
  let dir = -1; // -1 = upward, +1 = downward

  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) {
      col -= 1;
    }
    for (let step = 0; step < size; step++) {
      const row = dir === -1 ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (isFunction[row][c]) continue;
        let isDark = false;
        if (bitIdx < totalDataBits) {
          const byteVal = codewords[bitIdx >> 3];
          isDark = ((byteVal >> (7 - (bitIdx & 7))) & 1) === 1;
        }
        modules[row][c] = isDark;
        bitIdx++;
      }
    }
    dir = -dir;
  }
}

function shouldMaskModule(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function getFormatInfoBits(ecLevel: QrEcLevel, mask: number): number {
  const ecIndicator = ecLevel === 'L' ? 0b01 : 0b00; // L=01, M=00
  const data5 = (ecIndicator << 3) | (mask & 0b111);
  let rem = data5 << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >> bit) & 1) {
      rem ^= 0x537 << (bit - 10);
    }
  }
  return ((data5 << 10) | rem) ^ 0x5412;
}

function applyFormatInfo(
  modules: boolean[][],
  ecLevel: QrEcLevel,
  mask: number
): void {
  const size = modules.length;
  const bits = getFormatInfoBits(ecLevel, mask);
  for (let i = 0; i < 15; i++) {
    const isDark = ((bits >> i) & 1) === 1;

    // Copy 1 (top-left finder perimeter)
    if (i < 6) {
      modules[i][8] = isDark;
    } else if (i < 8) {
      modules[i + 1][8] = isDark;
    } else if (i === 8) {
      modules[8][7] = isDark;
    } else {
      modules[8][14 - i] = isDark;
    }

    // Copy 2 (top-right and bottom-left finder perimeters)
    if (i < 8) {
      modules[8][size - 1 - i] = isDark;
    } else {
      modules[size - 15 + i][8] = isDark;
    }
  }
}

function evaluatePenaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules horizontally and vertically
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 same-color blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = modules[r][c];
      if (
        modules[r][c + 1] === color &&
        modules[r + 1][c] === color &&
        modules[r + 1][c + 1] === color
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: 1:1:3:1:1 finder-like patterns with 4-module light margin
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      const row = modules[r];
      const matchLeftMargin =
        !row[c] &&
        !row[c + 1] &&
        !row[c + 2] &&
        !row[c + 3] &&
        row[c + 4] &&
        !row[c + 5] &&
        row[c + 6] &&
        row[c + 7] &&
        row[c + 8] &&
        !row[c + 9] &&
        row[c + 10];
      const matchRightMargin =
        row[c] &&
        !row[c + 1] &&
        row[c + 2] &&
        row[c + 3] &&
        row[c + 4] &&
        !row[c + 5] &&
        row[c + 6] &&
        !row[c + 7] &&
        !row[c + 8] &&
        !row[c + 9] &&
        !row[c + 10];
      if (matchLeftMargin || matchRightMargin) penalty += 40;
    }
  }

  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      const matchTopMargin =
        !modules[r][c] &&
        !modules[r + 1][c] &&
        !modules[r + 2][c] &&
        !modules[r + 3][c] &&
        modules[r + 4][c] &&
        !modules[r + 5][c] &&
        modules[r + 6][c] &&
        modules[r + 7][c] &&
        modules[r + 8][c] &&
        !modules[r + 9][c] &&
        modules[r + 10][c];
      const matchBottomMargin =
        modules[r][c] &&
        !modules[r + 1][c] &&
        modules[r + 2][c] &&
        modules[r + 3][c] &&
        modules[r + 4][c] &&
        !modules[r + 5][c] &&
        modules[r + 6][c] &&
        !modules[r + 7][c] &&
        !modules[r + 8][c] &&
        !modules[r + 9][c] &&
        !modules[r + 10][c];
      if (matchTopMargin || matchBottomMargin) penalty += 40;
    }
  }

  // Rule 4: dark module proportion balance
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const percentDark = (darkCount * 100) / (size * size);
  const k = Math.floor(Math.abs(percentDark - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export function encodeQrMatrix(
  text: string,
  options: QrEncodeOptions = {}
): QrMatrixResult {
  const preferredEc: QrEcLevel = options.ecLevel ?? 'M';
  const allowFallbackToL = options.allowFallbackToL ?? true;
  const quietZone = Math.max(0, Math.floor(options.quietZone ?? 4));

  const bytes = new TextEncoder().encode(text);
  const { version, ecLevel } = selectVersionAndEcLevel(
    bytes.length,
    preferredEc,
    allowFallbackToL
  );

  const spec = EC_SPECS[version][ecLevel];
  const dataCodewords = encodeDataCodewords(
    bytes,
    version,
    getTotalDataCodewords(spec)
  );
  const allCodewords = interleaveCodewords(dataCodewords, spec);

  const size = 17 + 4 * version;
  const baseModules = createBooleanMatrix(size);
  const isFunction = createBooleanMatrix(size);

  addFinderPattern(baseModules, isFunction, 0, 0);
  addFinderPattern(baseModules, isFunction, 0, size - 7);
  addFinderPattern(baseModules, isFunction, size - 7, 0);
  addAlignmentPatterns(baseModules, isFunction, version);
  addTimingPatterns(baseModules, isFunction);
  reserveFormatAndDarkModule(baseModules, isFunction);
  addVersionInfo(baseModules, isFunction, version);
  placeDataBits(baseModules, isFunction, allCodewords);

  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestModules = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = cloneMatrix(baseModules);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && shouldMaskModule(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    applyFormatInfo(candidate, ecLevel, mask);
    const score = evaluatePenaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Ensure format info reflects the chosen mask (already applied on bestModules)
  void bestMask;

  return {
    version,
    size,
    ecLevel,
    quietZone,
    modules: bestModules,
  };
}

export function buildQrSvgPath(modules: boolean[][], quietZone: number): string {
  const size = modules.length;
  const segments: string[] = [];

  for (let y = 0; y < size; y++) {
    const row = modules[y];
    let x = 0;
    while (x < size) {
      if (!row[x]) {
        x++;
        continue;
      }
      const startX = x;
      while (x < size && row[x]) {
        x++;
      }
      const runWidth = x - startX;
      segments.push(`M${startX + quietZone} ${y + quietZone}h${runWidth}v1h-${runWidth}z`);
    }
  }

  return segments.join('');
}

export function generateQrSvgData(
  text: string,
  options: QrEncodeOptions = {}
): QrSvgData {
  const matrix = encodeQrMatrix(text, options);
  const viewBoxSize = matrix.size + matrix.quietZone * 2;
  const pathD = buildQrSvgPath(matrix.modules, matrix.quietZone);

  return {
    ...matrix,
    viewBoxSize,
    viewBox: `0 0 ${viewBoxSize} ${viewBoxSize}`,
    pathD,
  };
}

export function renderQrSvgString(
  text: string,
  options: QrEncodeOptions & {
    darkColor?: string;
    lightColor?: string;
    sizePx?: number;
  } = {}
): string {
  const svg = generateQrSvgData(text, options);
  const darkColor = options.darkColor ?? '#1F2924';
  const lightColor = options.lightColor ?? '#FFFFFF';
  const sizePx = options.sizePx ?? 240;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${svg.viewBox}" ` +
    `width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges">` +
    `<rect width="${svg.viewBoxSize}" height="${svg.viewBoxSize}" fill="${lightColor}"/>` +
    `<path d="${svg.pathD}" fill="${darkColor}"/>` +
    `</svg>`
  );
}
