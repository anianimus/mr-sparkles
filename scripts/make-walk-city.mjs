// Makes the city the website walks through, src/site/city.json: `node scripts/make-walk-city.mjs`
// (ADR 0036). It reads the public map tiles of the demo city, the West Village in New York, that the
// app itself uses, with the app's own parser. Each street and house outline is a flat [x, y, ...] in
// decimetres east and south of ORIGIN.
import { writeFileSync } from 'node:fs';
import { runnerImport } from 'vite';

const load = async (path) => (await runnerImport(path)).module;
const { DEFAULT_TILES, tileUrl } = await load('./src/data/tileUrl.ts');
const { decodeTile } = await load('./src/data/mvt.ts');
const { parseTile, TILE_LAYERS } = await load('./src/data/tileParse.ts');
const { lonLatToTile, metresPerDegree } = await load('./src/geo/geo.ts');

const ORIGIN = [-74.0051, 40.7349];
/** What the page can show around its walk on a wide screen, metres: west, north, east, south. */
const BOX = [-760, -820, 760, 440];
/** Sheds smaller than this (m²) only add weight. */
const MIN_HOUSE = 25;
const Z = 14;

const m = metresPerDegree(ORIGIN[1]);
const flat = (c) => Array.from(c, (v, i) => Math.round(10 * (i % 2 ? (ORIGIN[1] - v) * m.lat : (v - ORIGIN[0]) * m.lon)));
const shown = (c) => c.some((x, i) => i % 2 === 0 && x > 10 * BOX[0] && x < 10 * BOX[2] && c[i + 1] > 10 * BOX[1] && c[i + 1] < 10 * BOX[3]);
const area = (r) => {
  let a = 0;
  for (let i = 0; i < r.length; i += 2) a += r[i] * r[(i + 3) % r.length] - r[(i + 2) % r.length] * r[i + 1];
  return Math.abs(a) / 200;
};

const nw = lonLatToTile(ORIGIN[0] + BOX[0] / m.lon, ORIGIN[1] - BOX[1] / m.lat, Z);
const se = lonLatToTile(ORIGIN[0] + BOX[2] / m.lon, ORIGIN[1] - BOX[3] / m.lat, Z);
const streets = [], houses = [];
for (let x = nw.x; x <= se.x; x++) {
  for (let y = nw.y; y <= se.y; y++) {
    const res = await fetch(tileUrl(DEFAULT_TILES, Z, x, y));
    if (!res.ok) throw new Error(`tile ${Z}/${x}/${y}: ${res.status}`);
    const tile = parseTile(decodeTile(await res.arrayBuffer(), TILE_LAYERS), Z, x, y);
    for (const w of tile.ways) if (w.kind === 'road') streets.push(flat(w.coords));
    // A ring ends where it starts: the page closes it.
    for (const h of tile.houses) houses.push(flat(h.coords).slice(0, -2));
  }
}
const city = {
  from: '© OpenStreetMap contributors (ODbL), OpenMapTiles; made by scripts/make-walk-city.mjs',
  streets: streets.filter(shown),
  houses: houses.filter((h) => shown(h) && area(h) > MIN_HOUSE),
};
writeFileSync('src/site/city.json', JSON.stringify(city) + '\n');
console.log(`${city.streets.length} streets, ${city.houses.length} houses`);
