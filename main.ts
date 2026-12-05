// news-image-20261205: draws one 1024x1024 front-page image summing up the
// world news of Saturday 5 December 2026, and writes it to entry.png.
// Node 22, standard library only. No network, fully deterministic:
// the same bytes come out of every run.
//
// Layout: a newspaper front page. Masthead with the date, one lead story
// (Ukraine: Abu Dhabi talks end), then eight more stories in rows below,
// each with a small drawn pictogram. All text is drawn with a 5x7 pixel
// font defined below, scaled up, so every letter stays crisp.

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

const W = 1024;
const H = 1024;

// ---- palette ----
const PAPER = [247, 242, 231] as const;
const INK = [20, 20, 20] as const;
const NAVY = [27, 42, 74] as const;
const RED = [179, 32, 44] as const;
const GOLD = [201, 162, 39] as const;
const TEAL = [14, 107, 107] as const;
const SKY = [214, 232, 240] as const;
const SAND = [238, 228, 205] as const;
const WHITE = [255, 255, 255] as const;
const GREY = [110, 110, 105] as const;
const LIGHT = [232, 226, 210] as const;

type RGB = readonly [number, number, number];

// ---- canvas ----
const px = new Uint8Array(W * H * 3);
function fill(c: RGB): void {
  for (let i = 0; i < W * H; i++) {
    px[i * 3] = c[0];
    px[i * 3 + 1] = c[1];
    px[i * 3 + 2] = c[2];
  }
}
function set(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}
function rect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(W, x + w);
  const y1 = Math.min(H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * W + xx) * 3;
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
    }
  }
}
function hline(x: number, y: number, w: number, c: RGB): void {
  rect(x, y, w, 1, c);
}
function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    set(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}
function circle(cx: number, cy: number, r: number, c: RGB, filled: boolean): void {
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d = x * x + y * y;
      if (filled ? d <= r * r : d <= r * r && d >= (r - 1) * (r - 1)) set(cx + x, cy + y, c);
    }
  }
}
// Scanline-filled polygon; pts are [x, y] pairs.
function poly(pts: Array<readonly [number, number]>, c: RGB): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i]!;
      const [x1, y1] = pts[(i + 1) % pts.length]!;
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]!); x <= Math.floor(xs[k + 1]!); x++) set(x, y, c);
    }
  }
}
// Ellipse outline drawn as a polyline of points.
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  let px0 = -1;
  let py0 = -1;
  for (let a = 0; a <= 360; a += 4) {
    const t = (a * Math.PI) / 180;
    const x = Math.round(cx + rx * Math.cos(t));
    const y = Math.round(cy + ry * Math.sin(t));
    if (px0 >= 0) line(px0, py0, x, y, c);
    px0 = x;
    py0 = y;
  }
}

// ---- PNG encoder (RGB, 8-bit, filter 0) ----
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function encodePng(): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  const raw = new Uint8Array(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    raw.set(px.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  const iend = chunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + 25 + 12 + idat.length + iend.length);
  let at = 0;
  out.set(sig, at);
  at += sig.length;
  out.set(chunk('IHDR', ihdr), at);
  at += 25;
  out.set(chunk('IDAT', idat), at);
  at += 12 + idat.length;
  out.set(iend, at);
  return out;
}

// ---- 5x7 pixel font (uppercase, digits, punctuation) ----
// Each glyph is 7 rows of 5 bits, '#' = on.
const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '..#..', '.#...'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '..#..', '.#...'],
  '/': ['....#', '...#.', '...#.', '..#..', '.#...', '.#...', '#....'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '%': ['##..#', '##.#.', '...#.', '..#..', '.#...', '#.##.', '#..##'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  $: ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....'],
  '*': ['.....', '#.#.#', '.###.', '#.#.#', '.....', '.....', '.....'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '"': ['.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
};
const BLANK = ['.....', '.....', '.....', '.....', '.....', '.....', '.....'];

function glyph(ch: string): string[] {
  return FONT[ch] ?? FONT[ch.toUpperCase()] ?? BLANK;
}
function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}
function drawText(x: number, y: number, s: string, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    const g = glyph(ch);
    for (let r = 0; r < 7; r++) {
      const row = g[r]!;
      for (let col = 0; col < 5; col++) {
        if (row[col] === '#') rect(cx + col * scale, y + r * scale, scale, scale, c);
      }
    }
    cx += 6 * scale;
  }
}
function drawTextCentered(x: number, y: number, w: number, s: string, scale: number, c: RGB): void {
  drawText(x + Math.floor((w - textWidth(s, scale)) / 2), y, s, scale, c);
}
// Word-wrap s into lines that fit maxW pixels at the given scale.
function wrap(s: string, scale: number, maxW: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur === '' ? w : cur + ' ' + w;
    if (textWidth(next, scale) <= maxW || cur === '') cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}
function drawPara(x: number, y: number, s: string, scale: number, maxW: number, c: RGB, lh: number): number {
  const lines = wrap(s, scale, maxW);
  for (let i = 0; i < lines.length; i++) drawText(x, y + i * lh, lines[i]!, scale, c);
  return y + lines.length * lh;
}

// ---- pictograms (simple geometric icons) ----
function outline(x: number, y: number, w: number, h: number, c: RGB): void {
  rect(x, y, w, 1, c);
  rect(x, y + h - 1, w, 1, c);
  rect(x, y, 1, h, c);
  rect(x + w - 1, y, 1, h, c);
}
function iconGlobe(cx: number, cy: number, r: number): void {
  circle(cx, cy, r, NAVY, false);
  ellipse(cx, cy, r, Math.round(r * 0.38), NAVY);
  ellipse(cx, cy, Math.round(r * 0.38), r, NAVY);
  line(cx - r, cy, cx + r, cy, NAVY);
  line(cx, cy - r, cx, cy + r, NAVY);
}
function iconBurst(cx: number, cy: number, r: number): void {
  for (let a = 0; a < 8; a++) {
    const t = (a * Math.PI) / 4;
    line(cx, cy, Math.round(cx + r * Math.cos(t)), Math.round(cy + r * Math.sin(t)), RED);
  }
  circle(cx, cy, Math.round(r * 0.32), RED, true);
  circle(cx, cy, Math.round(r * 0.55), RED, false);
}
function iconBubble(x: number, y: number): void {
  rect(x, y, 56, 36, TEAL);
  poly(
    [
      [x + 10, y + 36],
      [x + 4, y + 50],
      [x + 22, y + 36],
    ],
    TEAL,
  );
  circle(x + 16, y + 18, 4, WHITE, true);
  circle(x + 28, y + 18, 4, WHITE, true);
  circle(x + 40, y + 18, 4, WHITE, true);
}
function iconChart(x: number, y: number): void {
  line(x, y + 34, x + 40, y + 34, INK);
  line(x, y, x, y + 34, INK);
  line(x + 2, y + 10, x + 12, y + 18, RED);
  line(x + 12, y + 18, x + 22, y + 6, RED);
  line(x + 22, y + 6, x + 32, y + 26, RED);
  line(x + 32, y + 26, x + 40, y + 20, RED);
}
function iconCrown(x: number, y: number): void {
  poly(
    [
      [x, y + 30],
      [x, y + 8],
      [x + 10, y + 18],
      [x + 20, y],
      [x + 30, y + 18],
      [x + 40, y + 8],
      [x + 40, y + 30],
    ],
    GOLD,
  );
  rect(x, y + 32, 40, 4, GOLD);
}
function iconWaves(x: number, y: number): void {
  for (let r = 0; r < 3; r++) {
    const yy = y + r * 12;
    for (let i = 0; i < 5; i++) {
      line(x + i * 8, yy + (i % 2 === 0 ? 6 : 0), x + (i + 1) * 8, yy + (i % 2 === 0 ? 0 : 6), TEAL);
    }
  }
}
function iconPawn(x: number, y: number): void {
  circle(x + 20, y + 8, 8, INK, true);
  poly(
    [
      [x + 12, y + 38],
      [x + 16, y + 18],
      [x + 24, y + 18],
      [x + 28, y + 38],
    ],
    INK,
  );
  rect(x + 8, y + 38, 24, 4, INK);
}
function iconPin(x: number, y: number): void {
  circle(x + 20, y + 12, 12, RED, true);
  circle(x + 20, y + 12, 5, WHITE, true);
  poly(
    [
      [x + 9, y + 20],
      [x + 31, y + 20],
      [x + 20, y + 40],
    ],
    RED,
  );
}
function iconPlane(x: number, y: number): void {
  poly(
    [
      [x, y + 18],
      [x + 28, y + 14],
      [x + 40, y + 4],
      [x + 40, y + 14],
      [x + 34, y + 20],
      [x + 40, y + 24],
      [x + 40, y + 34],
      [x + 28, y + 24],
    ],
    NAVY,
  );
  line(x + 10, y + 26, x + 18, y + 36, NAVY);
}

// ---- layout ----
function story2col(
  x: number,
  y: number,
  w: number,
  kicker: string,
  kc: RGB,
  head: string[],
  body: string,
  icon: () => void,
): void {
  drawText(x, y, kicker, 3, kc);
  icon();
  let hy = y + 28;
  for (const ln of head) {
    drawText(x, hy, ln, 4, INK);
    hy += 34;
  }
  drawPara(x, hy + 6, body, 3, w, INK, 23);
}
function story3col(
  x: number,
  y: number,
  w: number,
  kicker: string,
  kc: RGB,
  head: string[],
  body: string,
  icon: () => void,
): void {
  icon();
  drawText(x + 48, y + 8, kicker, 3, kc);
  let hy = y + 44;
  for (const ln of head) {
    drawText(x, hy, ln, 3, INK);
    hy += 26;
  }
  drawPara(x, hy + 4, body, 2, w, INK, 19);
}

function draw(): void {
  fill(PAPER);
  // Masthead
  rect(0, 0, W, 119, NAVY);
  drawTextCentered(0, 16, W, 'THE WORLD IN ONE DAY', 6, WHITE);
  drawTextCentered(0, 72, W, 'SATURDAY, 5 DECEMBER 2026', 4, GOLD);
  rect(0, 116, W, 3, GOLD);

  // Lead story: Ukraine
  drawText(28, 134, 'UKRAINE - LEAD STORY', 3, RED);
  drawText(28, 162, 'ABU DHABI TALKS', 6, INK);
  drawText(28, 210, 'END WITH NO DEAL', 6, INK);
  drawPara(
    28,
    272,
    'US ENVOYS HEAD TO MOSCOW AND DUBLIN AFTER THREE-WAY TALKS END. KYIV SAYS RUSSIAN STRIKES KILLED 25 AND DAMAGED THE GERMAN EMBASSY.',
    3,
    660,
    INK,
    24,
  );
  rect(724, 132, 272, 272, SKY);
  outline(724, 132, 272, 272, NAVY);
  iconGlobe(860, 250, 78);
  drawTextCentered(724, 344, 272, 'TALKS MOVE TO', 2, NAVY);
  drawTextCentered(724, 362, 272, 'MOSCOW + DUBLIN', 2, NAVY);
  rect(28, 414, 968, 2, INK);

  // Row 2: Sarov + Iran
  story2col(
    28,
    430,
    474,
    'RUSSIA - NUCLEAR CENTRE',
    RED,
    ['BLAST AT SAROV', 'KILLS FIVE'],
    "FIVE DEAD IN A BLAST AT THE SAROV NUCLEAR RESEARCH CENTRE. OFFICIALS SAY NO RADIATION RISK.",
    () => iconBurst(468, 452, 24),
  );
  story2col(
    522,
    430,
    474,
    'US - IRAN',
    NAVY,
    ['TRUMP REJECTS', 'IRAN PEACE DEAL'],
    "TRUMP SAYS THE US NEEDS NO DEAL WITH TEHRAN. IRAN'S PRESIDENT SAYS HE IS OPEN TO TALKS.",
    () => iconBubble(928, 436),
  );
  rect(28, 634, 968, 2, INK);

  // Row 3: markets, tech, Gaza
  story3col(
    28,
    646,
    312,
    'MARKETS',
    TEAL,
    ['BITCOIN SLIPS', 'BELOW $50,000'],
    'CRYPTO SELLS OFF AS SECURITY FEARS SHAKE THE MARKET.',
    () => iconChart(28, 648),
  );
  story3col(
    360,
    646,
    312,
    'TECHNOLOGY',
    NAVY,
    ['KING CHARLES', 'ON AI RISKS'],
    'THE KING AND TECH LEADERS UNVEIL PRINCIPLES ON AI RISKS.',
    () => iconCrown(360, 646),
  );
  story3col(
    692,
    646,
    312,
    'GAZA',
    RED,
    ['FLOODS SWAMP', 'GAZA CAMPS'],
    'WINTER RAINS FLOOD DISPLACEMENT CAMPS, WORSENING THE CRISIS.',
    () => iconWaves(692, 650),
  );
  rect(28, 812, 968, 2, INK);

  // Row 4: chess, Papua, F-16
  story3col(
    28,
    826,
    312,
    'SPORT',
    TEAL,
    ['GUKESH DRAWS', 'GAME NINE'],
    'THE WORLD CHESS TITLE FIGHT STAYS CLOSE AS SINDAROV KEEPS HIS LEAD.',
    () => iconPawn(28, 828),
  );
  story3col(
    360,
    826,
    312,
    'PAPUA',
    RED,
    ['PAPUA UNREST', 'TOLL HITS 62'],
    'THE DEATH TOLL RISES TO 62 AFTER THE INDEPENDENCE ANNIVERSARY.',
    () => iconPin(360, 826),
  );
  story3col(
    692,
    826,
    312,
    'GULF',
    NAVY,
    ['US F-16 DOWN', 'NEAR HORMUZ'],
    'A US FIGHTER JET CRASHES NEAR THE STRAIT OF HORMUZ. THE PILOT IS RESCUED.',
    () => iconPlane(692, 828),
  );

  // Footer
  rect(0, 988, W, 36, NAVY);
  drawTextCentered(0, 999, W, "5 DECEMBER 2026 - THE DAY'S WORLD NEWS IN ONE IMAGE", 2, WHITE);
}

function main(): void {
  draw();
  const png = encodePng();
  if (png.length > 1048576) console.error(`picture cap: entry.png is ${png.length} bytes (max 1048576)`);
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'entry.png'), png);
  console.error(`wrote entry.png: ${png.length} bytes, ${W}x${H}`);
}

main();
