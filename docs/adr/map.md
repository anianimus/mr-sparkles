# The map, the fog and the light

## 0003 One tile download feeds the map, the streets and the houses

The OpenFreeMap tiles (OpenMapTiles schema, z14) that draw the map are also the street graph and the houses, so there is no second service, no rate limit and no queue.
`src/data/tileUrl.ts` is the one place of the URL, a dated build that never changes; a newer build is used from the next start on.
`TileSource` is the one place that downloads: MapLibre asks it through `wlt://`, and the graph takes your tile and its neighbours within 250 m.
A worker parses the layers `transportation`, `transportation_name` and `building`.
It leaves out tunnels, indoor and private ways, piers, short crossings and sidewalks along a road, and finds junctions by geometry.
A failed download is tried three times, then again after 1 to 30 s.

Keep: ids are hashes of tile and geometry, so a new build changes some (ADR 0005 matches them by shape).
The tests in `src/data/` check the decoder, the parser and the graph; nothing tests the downloads.

## 0006 The fog is one GPU layer, with a separate seen memory

One MapLibre custom layer, `wl-fog`, draws the fog, the lit streets and the beam (WebGL2).
A mask at half resolution holds lit streets in R, the flash of an unlock in G, the whole beam in B and the beam that walls stop in A; one composite pass turns it into night.
`shadows.ts` draws one wedge per wall that faces the light, into A only.
`OccluderCache` gathers the walls within the beam's reach plus 30 m, and again once you moved 25 m.

What you have seen is not what you walked, so it has its own memory: at most every 220 ms a sweep on the CPU paints what the light reaches into z17 tiles of 256 × 256, stored in `seen` and drawn as moonlight.

Positions are relative to a local origin, so float32 stays exact.
After a lost WebGL context the layer builds itself again, and a part that fails leaves the others drawing.

## 0008 The frame rate follows what moves

The phone is in a pocket or a hand for an hour, so a still picture costs almost nothing.
One loop draws all (`src/app/drawing.ts`): every frame while something moves fast, 30 fps at walking pace or while the beam turns, 15 fps standing still.
`Motion` (a Kalman filter and a spring) holds the walker still within one pixel, and `MaskMemo` keeps the masks while nothing in them changed.
The pixel ratio is at most 2.

Keep: a new animation reports itself through `FogLayer.animating`, `FollowCamera.settling` or `MotionFrame.moving`, and a method that changes a mask raises `version`; otherwise it stutters or does not show.
`src/map/fog/maskMemo.test.ts` and `src/core/motion.test.ts` check the parts, and `__sparkles.summary().fog` counts drawn and kept masks.

## 0019 The city is a moon lantern night

Ink-blue night `#15152e` under fog `#0c0c1d`; a lit street is a thread in one of four moon tints: lilac `#d6d0ff`, periwinkle `#b2bcfa`, rose `#f2c6d8`, mint `#bce2e4`.
The street's name picks the tint, so a street has one tint everywhere: `hueOf` in `src/map/fog/geometry.ts`, the house shader and `src/map/names.ts` agree on it.
His name, the numbers and the street names are Didot in italic, the rest Avenir Next; where they are missing, the shipped Instrument Serif and Nunito stand in.

Keep: the palette lives in `src/theme.ts` and in the CSS variables of `src/page/base.css`; change both.
`scripts/make-icons.mjs` draws the icons in it.

## 0020 The flashlight has a crisp edge, and the map names no shops

The only light around him is the beam, `#e8e5ff`: at full strength up to 4° inside its edge, with a thin bright border, so it stands out from the city you have seen.
The same angles shape what is remembered as seen.
The map shows no shops or landmarks, and since ADR 0041 the app does not remember them either.

## 0026 The beam lights the roofs in its cone and the walls that face it

Walls stop the beam, so among houses it would look cut to pieces.
So a roof in the cone takes a soft share of it (0.3 lit, 0.42 seen), a roof whose wall faces the light a rim (0.8, 5 px), and shaded ground 0.12: the cone shows its whole width, with no outline of its own.
