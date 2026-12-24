# The demo in a browser

## 0013 The browser is the demo, only the iPhone app walks

A browser cannot record with the screen locked, so half of a real walk would be missing.
Every browser therefore runs the demo walk, never asks for a location, and keeps records of its own (ADR 0001).
There is no service worker and nothing to install.

## 0021 The demo walks the West Village and never stops

`src/platform/simRoute.ts` is a loop of 3.0 km from Sheridan Square.
After it `nextBlock` picks the next block at each corner, an unlit one first, for as long as the page is open.

Keep: every place in the code, the tests and the docs is New York.

## 0025 The demo can start dark

The loop runs only while nothing is lit; after that a demo walk wanders from the loop's start, so each one goes another way.
"Clear lit streets" in the demo's settings, with a second tap to confirm, deletes the demo's records.
The iPhone app has no such button.

## 0027 The demo reads nothing live from the phone

No location and no compass: the beam follows the demo walk.
`__sparkles.look(90)` in the console turns it as a compass would, and `look(null)` turns it back.

## 0034 Buttons on the demo's map pick what the demo walk does

The demo only walks, until a tap on the map shows the buttons `#wl-moments`: Walk, Stand, Ride, Weak GPS, No GPS, and Auto, which goes through all of them every five minutes.
They set `moment` in `src/platform/simLocation.ts`, so his moods (ADR 0032) come from the same fixes as on a real walk.
`src/platform/simLocation.test.ts` checks the walk and the moments.
