import type { BBox } from '../geo/geo';
import type { LitPiece } from '../core/types';
import { hueOf } from '../map/fog/geometry';
import type { Theme } from '../theme';
import { drawWalker, poseAt, type Walker } from './ghost';

/** What the share image shows (ADR 0030): never a base map, a street name or a coordinate. */
export interface ShareCard {
  /** Lit pieces around the walk, and the walk's id: its own pieces draw bright, the rest dim. */
  pieces: readonly LitPiece[];
  walkId: string;
  /** The part of the city the image frames; null draws no streets. */
  bbox: BBox | null;
  badge: string | null;
  hero: { value: string; unit: string };
  /** Distance and time, or only the time when the distance is the hero. */
  line: string;
  /** Streets lit so far. */
  streets: number;
  walker: Walker;
}

/** A story: 1080 × 1920, the map in the top 60 %, the words under it. */
const W = 1080, H = 1920, MAP = { x: 60, y: 120, w: 960, h: 1060 };
const SERIF = "Didot, 'Bodoni 72', 'Instrument Serif', serif";
const SANS = "'Avenir Next', Avenir, Nunito, system-ui, sans-serif";

/** Draws the share image on the phone and hands it back as a PNG file. */
export async function drawShareCard(d: ShareCard, theme: Theme): Promise<File> {
  // The canvas draws with fonts the page has loaded: the start screen's serif and sans.
  await Promise.all(
    ["400 100px 'Instrument Serif'", "italic 400 100px 'Instrument Serif'", '600 40px Nunito'].map((f) =>
      document.fonts.load(f).catch(() => []),
    ),
  );
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = theme.map.background;
  c.fillRect(0, 0, W, H);

  if (d.bbox) drawStreets(c, d, d.bbox, theme);

  // Mr. Sparkles (or the walker picked in the settings), glad, at the foot of the map.
  c.save();
  c.translate(W / 2 - 96, MAP.y + MAP.h - 180);
  c.scale(3, 3);
  drawWalker(c, d.walker, poseAt('claim', 0.6, 0, true, d.walker), 0, theme.puck);
  c.restore();

  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  let y = MAP.y + MAP.h + 90;
  if (d.badge) {
    const text = d.badge.toUpperCase();
    c.font = `700 30px ${SANS}`;
    c.letterSpacing = '5px';
    const w = c.measureText(text).width + 60;
    c.strokeStyle = 'rgba(242, 196, 214, 0.45)';
    c.lineWidth = 2;
    c.beginPath();
    // iOS 15 has no roundRect: the badge goes without its outline there.
    c.roundRect?.(W / 2 - w / 2, y - 44, w, 64, 32);
    c.stroke();
    c.fillStyle = theme.puck.rose;
    c.fillText(text, W / 2, y);
    c.letterSpacing = '0px';
    y += 30;
  }

  // The hero: its number large, its unit in italic beside it, the two centred together.
  y += 230;
  c.font = `400 250px ${SERIF}`;
  const vw = c.measureText(d.hero.value).width;
  c.font = `italic 400 96px ${SERIF}`;
  const uw = c.measureText(d.hero.unit).width;
  const x0 = W / 2 - (vw + 20 + uw) / 2;
  c.textAlign = 'left';
  c.fillStyle = theme.map.name;
  c.font = `400 250px ${SERIF}`;
  c.fillText(d.hero.value, x0, y);
  c.font = `italic 400 96px ${SERIF}`;
  c.fillStyle = '#dcd8ff';
  c.fillText(d.hero.unit, x0 + vw + 20, y);

  c.textAlign = 'center';
  c.font = `500 44px ${SANS}`;
  c.fillStyle = '#e6e3f7';
  c.fillText(d.line, W / 2, y + 100);
  c.fillStyle = '#b1adcf';
  c.fillText(`${d.streets.toLocaleString('en-US')} street${d.streets === 1 ? '' : 's'} lit so far`, W / 2, y + 166);

  c.font = `italic 400 58px ${SERIF}`;
  c.fillStyle = theme.map.name;
  c.fillText('Mr. Sparkles', W / 2, H - 90);

  const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('The share image did not draw');
  return new File([blob], 'mr-sparkles-walk.png', { type: 'image/png' });
}

/** The lit streets in their moon tints: the walk's own with a glow, the rest dim; the edges fade into the night. */
function drawStreets(c: CanvasRenderingContext2D, d: ShareCard, bbox: BBox, theme: Theme): void {
  const [w, s, e, n] = bbox;
  const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
  const scale = Math.min(MAP.w / ((e - w) * k || 1e-9), MAP.h / (n - s || 1e-9)) * 0.8;
  const ox = MAP.x + MAP.w / 2 - ((w + e) / 2) * k * scale;
  const oy = MAP.y + MAP.h / 2 + ((s + n) / 2) * scale;
  // One path per tint, for the dim streets and for the walk's own.
  const dim = theme.fog.hues.map(() => new Path2D());
  const lit = theme.fog.hues.map(() => new Path2D());
  for (const p of d.pieces) {
    const path = (p.lastWalk === d.walkId ? lit : dim)[hueOf(p.name ?? String(p.way))];
    const g = p.coords;
    for (let i = 0; i + 1 < g.length; i += 2) {
      const x = ox + g[i] * k * scale, y = oy - g[i + 1] * scale;
      if (i) path.lineTo(x, y);
      else path.moveTo(x, y);
    }
  }
  c.save();
  c.beginPath();
  c.rect(MAP.x - 60, MAP.y - 120, MAP.w + 120, MAP.h + 120);
  c.clip();
  c.lineCap = c.lineJoin = 'round';
  const stroke = (paths: Path2D[], width: number, alpha: number) => {
    c.lineWidth = width;
    c.globalAlpha = alpha;
    paths.forEach((p, i) => {
      c.strokeStyle = theme.fog.hues[i];
      c.stroke(p);
    });
  };
  stroke(dim, 5, 0.45);
  stroke(lit, 30, 0.12);
  stroke(lit, 14, 0.3);
  stroke(lit, 6, 1);
  c.globalAlpha = 1;
  c.restore();
  // The map fades out at its edges, as the fog closes in.
  const fade = c.createRadialGradient(W / 2, MAP.y + MAP.h / 2, MAP.w * 0.36, W / 2, MAP.y + MAP.h / 2, MAP.h * 0.62);
  fade.addColorStop(0, theme.map.background + '00');
  fade.addColorStop(1, theme.map.background);
  c.fillStyle = fade;
  c.fillRect(0, 0, W, MAP.y + MAP.h + 60);
}

/**
 * Hands the image to the phone's share sheet; a browser that cannot share files downloads it.
 * ponytail: the iPhone app trusts its web view's Web Share for files; where that is missing, the
 * download does nothing visible, and the upgrade is `@capacitor/share` (ADR 0030).
 */
export async function shareFile(file: File): Promise<void> {
  const data = { files: [file] };
  if (navigator.canShare?.(data)) {
    try {
      await navigator.share(data);
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
