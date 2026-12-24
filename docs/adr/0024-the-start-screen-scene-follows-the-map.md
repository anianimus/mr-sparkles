# 0024 - The start screen's scene follows the map

Status: superseded by 0040

## Context

This changes details of ADR 0012, ADR 0018 and ADR 0021: how the fog scene on the start screen looks.
The scene still showed the map of before ADR 0020: a soft flashlight, a glow and a fog clearing all around Mr Sparkles, and two rings that left him while nobody touched him.
Its picture, `public/welcome.jpg`, still showed the names of shops, a station and unlit streets, which the map no longer shows or hides in the fog.
The walker asked for the scene to reflect the app as it is now: the flashlight's contrast, no street names, New York as the city, and no aura around the ghost.

## Decision

- His flashlight in the scene is drawn as the map draws it (ADR 0020): only its beam, `#e8e5ff`, 110 px long, at full strength to 23° of its 27° and to 70% of its reach.
  It has no bright border at its end, which in the scene read as a line across the beam.
  `.wl-spk__beam` draws it in CSS, and the scene's script clears the fog under the same sector.
- Nothing lights or clears around him: the moon glow in his SVG, the fog clearing around him and the two idle rings are gone.
  Untouched, he still swells, to say he can be moved.
- Where he has been stays lit as a moonlit band about 20 px wide in a softer 46 px edge, as a walked street lights on the map, in place of the disc trail.
- `public/welcome.jpg` is a new capture of the app's own map in the West Village after the demo loop, with the street name layers hidden: lit streets, lit houses, the fog, and the district name WEST VILLAGE, with no shop and no street names.

## Consequences

- The first screen shows what the walk shows: a crisp beam ahead and lit streets behind, in New York.
- The picture is about 60 KB larger than the last one, because lit houses with windows compress less than fog; it still loads after the first paint (ADR 0007).
- The beam's angles and reach are copied by hand from `src/theme.ts`: a change there needs the same change in `index.html`.
- The picture is a capture of the map's look: a change to that look needs a new capture.
- Nothing checks the look; review holds it.
