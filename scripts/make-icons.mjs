// Generates the app icons with no dependencies: `node scripts/make-icons.mjs`.
// The Mr. Sparkles mark in the Moon lantern look (ADR 0019): the ghost light (src/ui/ghost.ts) on a
// night street, the stretch he walked lit behind him as a lilac thread, the street ahead dim, and
// his milky beam lighting it. One set of shapes draws both the bookmark SVG and the PNGs.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const NIGHT = [21, 21, 46];
const DIM = [44, 44, 82];
const LILAC = [214, 208, 255];
const PALE = [237, 234, 255];
const BEAM = [216, 212, 255];
const MOON = [239, 234, 255];
const BODY = [230, 226, 255];
const EYE = [36, 36, 76];

// Geometry in the 96-unit icon box.
const STREET = [[4, 88], [92, 62]];
const CROSS = [[88, 2], [78, 94]];
/** His foot stands on the street; his 64-unit ghost box is drawn at S icon units a unit. */
const FOOT = [46.7, 75.4];
const S = 1.35;
const LIT_END = FOOT;
const APEX = [58, 52];
const BEAM_DEG = 12, BEAM_HALF = 27, BEAM_LEN = 46;

// Mr. Sparkles as ghost.ts draws him walking, with no sway: his body outline, eyes and smile.
const HEM = 'M20 34A12 12 0 0 1 44 34L44 45Q44 51 39 55Q36 51 33 51Q31 55 28 57Q26 51 24 51Q21 54 18 58Q20 51 20 45Z';
const EYES = [[34.7, 36], [40.1, 36]];
const EYE_R = [1.55, 2.15];
const SMILE = [[36.3, 40.3], [37.4, 41.4], [38.5, 40.3]];

/** The hem path as a polygon, in his 64-unit box. */
function hemPolygon() {
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI + (Math.PI * i) / 24;
    pts.push([32 + 12 * Math.cos(a), 34 + 12 * Math.sin(a)]);
  }
  pts.push([44, 45]);
  const quads = [[[44, 51], [39, 55]], [[36, 51], [33, 51]], [[31, 55], [28, 57]], [[26, 51], [24, 51]], [[21, 54], [18, 58]], [[20, 51], [20, 45]]];
  for (const [c, e] of quads) {
    const s = pts[pts.length - 1];
    for (let i = 1; i <= 12; i++) {
      const t = i / 12, u = 1 - t;
      pts.push([u * u * s[0] + 2 * u * t * c[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c[1] + t * t * e[1]]);
    }
  }
  return pts;
}
const BODY_PTS = hemPolygon();

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x) => Math.max(0, Math.min(1, x));
const over = (dst, src, a) => dst.map((v, i) => lerp(v, src[i], clamp(a)));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy));
  return Math.hypot(ax + t * dx - px, ay + t * dy - py);
}

function inside(px, py, pts) {
  let r = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}

function edgeDist(px, py, pts) {
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, segDist(px, py, pts[j], pts[i]));
  return d;
}

/** The colour at a point of the icon box, before anti-aliasing. */
function icon(x, y) {
  let c = NIGHT;
  // Moonlight around him.
  const g = Math.hypot(x - APEX[0] + 6, y - APEX[1]) / 46;
  c = over(c, MOON, 0.13 * (1 - smooth(0, 1, g)));
  // The streets: the crossing and the one ahead dim, the stretch he walked a thread of lilac.
  if (segDist(x, y, ...CROSS) <= 2.2) c = DIM;
  if (segDist(x, y, ...STREET) <= 2.2) c = DIM;
  const d = segDist(x, y, STREET[0], LIT_END);
  c = over(c, LILAC, 0.22 * (1 - smooth(0, 6, d)) + 0.3 * (1 - smooth(0, 2.6, d)));
  c = over(c, PALE, 1 - smooth(0.9, 1.5, d));
  // His beam, milky in the middle, fading towards its reach.
  const vx = x - APEX[0], vy = y - APEX[1], r = Math.hypot(vx, vy);
  if (r > 0) {
    const a = (BEAM_DEG * Math.PI) / 180;
    const cos = (vx * Math.cos(a) + vy * Math.sin(a)) / r;
    const side = smooth(Math.cos((BEAM_HALF * Math.PI) / 180), Math.cos((BEAM_HALF * 0.45 * Math.PI) / 180), cos);
    const reach = 1 - smooth(BEAM_LEN * 0.2, BEAM_LEN, r);
    c = over(c, BEAM, side * reach * (0.42 + 0.18 * side));
  }
  // His shadow on the street.
  const sh = ((x - FOOT[0]) / (9 * S)) ** 2 + ((y - FOOT[1]) / (1.6 * S)) ** 2;
  if (sh <= 1) c = over(c, [5, 5, 15], 0.55);
  // Him: the body with its 2.6-unit outline in the same colour, then his face.
  const gx = (x - FOOT[0]) / S + 32, gy = (y - FOOT[1]) / S + 63;
  if (gx > 15 && gx < 48 && gy > 19 && gy < 61) {
    if (inside(gx, gy, BODY_PTS) || edgeDist(gx, gy, BODY_PTS) <= 1.3) c = BODY;
    for (const [ex, ey] of EYES) if (((gx - ex) / EYE_R[0]) ** 2 + ((gy - ey) / EYE_R[1]) ** 2 <= 1) c = EYE;
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, u = 1 - t;
      const sx = u * u * SMILE[0][0] + 2 * u * t * SMILE[1][0] + t * t * SMILE[2][0];
      const sy = u * u * SMILE[0][1] + 2 * u * t * SMILE[1][1] + t * t * SMILE[2][1];
      if (Math.hypot(gx - sx, gy - sy) <= 0.5) c = EYE;
    }
  }
  return c;
}

const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const pt = (p) => p.map((v) => +v.toFixed(2)).join(' ');

/** The same shapes as SVG, for the bookmark icon. */
function svg() {
  const a = (BEAM_DEG * Math.PI) / 180, h = (BEAM_HALF * Math.PI) / 180;
  const end = (k) => [APEX[0] + BEAM_LEN * Math.cos(a + k * h), APEX[1] + BEAM_LEN * Math.sin(a + k * h)];
  const far = [APEX[0] + BEAM_LEN * Math.cos(a), APEX[1] + BEAM_LEN * Math.sin(a)];
  const t = `translate(${pt(FOOT)}) scale(${S}) translate(-32 -63)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <defs>
    <radialGradient id="m" cx="${APEX[0] - 6}" cy="${APEX[1]}" r="46" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${hex(MOON)}" stop-opacity=".13"/>
      <stop offset="1" stop-color="${hex(MOON)}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="b" x1="${pt(APEX).replace(' ', '" y1="')}" x2="${pt(far).replace(' ', '" y2="')}" gradientUnits="userSpaceOnUse">
      <stop offset=".2" stop-color="${hex(BEAM)}" stop-opacity=".5"/>
      <stop offset="1" stop-color="${hex(BEAM)}" stop-opacity="0"/>
    </linearGradient>
    <filter id="f" x="-20%" y="-30%" width="140%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter>
    <clipPath id="r"><rect width="96" height="96" rx="22"/></clipPath>
  </defs>
  <g clip-path="url(#r)">
    <rect width="96" height="96" fill="${hex(NIGHT)}"/>
    <rect width="96" height="96" fill="url(#m)"/>
    <path d="M${pt(CROSS[0])} ${pt(CROSS[1])}M${pt(STREET[0])} ${pt(STREET[1])}" stroke="${hex(DIM)}" stroke-width="4.4" stroke-linecap="round"/>
    <path d="M${pt(STREET[0])} ${pt(LIT_END)}" stroke="${hex(LILAC)}" stroke-opacity=".3" stroke-width="7" stroke-linecap="round"/>
    <path d="M${pt(STREET[0])} ${pt(LIT_END)}" stroke="${hex(PALE)}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M${pt(APEX)} ${pt(end(-1))}A${BEAM_LEN} ${BEAM_LEN} 0 0 1 ${pt(end(1))}Z" fill="url(#b)" filter="url(#f)"/>
    <ellipse cx="${FOOT[0]}" cy="${FOOT[1]}" rx="${+(9 * S).toFixed(2)}" ry="${+(1.6 * S).toFixed(2)}" fill="#05050f" fill-opacity=".55"/>
    <g transform="${t}">
      <path d="${HEM}" fill="${hex(BODY)}" stroke="${hex(BODY)}" stroke-width="2.6" stroke-linejoin="round"/>
      <g fill="${hex(EYE)}">${EYES.map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="${EYE_R[0]}" ry="${EYE_R[1]}"/>`).join('')}</g>
      <path d="M${pt(SMILE[0])}Q${pt(SMILE[1])} ${pt(SMILE[2])}" fill="none" stroke="${hex(EYE)}" stroke-width="1" stroke-linecap="round"/>
    </g>
  </g>
</svg>
`;
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** An opaque RGB PNG. Rows are Paeth-filtered, so the soft gradients compress well. */
function png(size, pixel) {
  const bpp = 3;
  const stride = size * bpp;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) raw.set(pixel(x, y, size), y * stride + x * bpp);
  }
  const data = Buffer.alloc(size * (stride + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (stride + 1);
    data[row] = 4;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? raw[y * stride + i - bpp] : 0;
      const b = y > 0 ? raw[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? raw[(y - 1) * stride + i - bpp] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      data[row + 1 + i] = (raw[y * stride + i] - pred) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(data, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The icon box, full bleed (the phone rounds the corners), sampled 4 × 4 a pixel. */
function art(px, py, size) {
  const SS = 4;
  const acc = [0, 0, 0];
  for (let j = 0; j < SS; j++) {
    for (let i = 0; i < SS; i++) {
      const c = icon(((px + (i + 0.5) / SS) / size) * 96, ((py + (j + 0.5) / SS) / size) * 96);
      acc[0] += c[0];
      acc[1] += c[1];
      acc[2] += c[2];
    }
  }
  return acc.map((s) => Math.round(s / (SS * SS)));
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon.svg', svg());
writeFileSync('public/icons/apple-touch-icon.png', png(180, art));
// The iPhone app (ios/): the same art as the home-screen icon, at the one size Xcode needs.
writeFileSync('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', png(1024, art));
console.log('icons written to public/icons and ios/');
