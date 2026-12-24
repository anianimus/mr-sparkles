# 0040 - The app opens on the map, and a flashlight switch starts the walk

Status: accepted

## Context

This replaces ADR 0023, ADR 0024 and ADR 0029, and the first point of ADR 0025: what shows before a walk, and what starts it.
Before every walk, Mr. Sparkles wandered over a fogged picture of the demo city, and "Tap anywhere to start" stood under him.
The walker did not like that screen: they want the map from the very start, and a cute call to action to start.
The map with the walker's lit streets was already loaded and drawn behind the picture, so the picture only hid it.
The brief says the same (ADR 0038): you open the app and see a map covered in fog, and Mr. Sparkles stands at your real location.
Of five ways to start on the live map, the walker picked the flashlight switch.

## Decision

- Before a walk, the start screen is the live map, in the iPhone app and in the demo alike: the walker's lit streets, the fog, and Mr. Sparkles where the walk will start.
  - He stands at 1.9 times his size at zoom 16 (`CONFIG.waitZoom`), in the space above the switch, awake and with his flashlight off.
  - The map moves and zooms under a finger, and slides back to him as it does during a walk (`FollowCamera`).
- The switch, `#wl-go`, reads "Slide to light up" and is the only control that starts a walk.
  - It opens his beam on the map as far as it is slid (`Lantern.open`), while he looks down one street after the other from where he stands (`src/core/ways.ts`).
  - Let go past 60%, it slides on to the end and the walk starts; let go before, it slides back and nothing happens.
    A plain tap, Enter and a screen reader's click slide it all the way.
  - Its markup, its CSS and its script are inline in `index.html`, so it paints and works before the app has loaded (ADR 0007).
    The script leaves how far it is slid on `window.__wl.slide`, which the frame loop reads.
- The beam before a walk is only a picture of light: walls stop it, but nothing lights (ADR 0004) and the seen memory remembers nothing until the walk has a position.
- When the walk starts, the beam stays open, the camera comes to the walk's zoom, and he stretches as he does for a new street.
- On every open, on every return to the app and after every summary, `provider.current()` says where he stands.
  - Until it answers, he stands where the walker last was.
  - On the first open in the iPhone app there is no such place: the screen is night with the switch, iOS asks for location at once, and the map comes with the answer.
  - A refused location shows its message on open, not only after a start.
  - The demo reads its scripted walk's start and asks for nothing (ADR 0027).
- iOS gives a page the compass only from a tap, and a slide may not count as one.
  So the switch asks as Start did, and the next tap on the map asks again.
- Gone: the fog scene with its markup, CSS and script, `public/welcome.jpg`, the tap anywhere, and the variables that gave the scene the walker's settings.
- The summary after a walk, Share, Done, the settings button and the map credits stay as they were.

## Consequences

- The walker sees their own city the moment the app opens, and the first screen shows real streets instead of a picture of them.
- The screen before a walk now draws the map at 15 frames a second, as for a walker who stands still (ADR 0008), where the scene drew two canvases every frame.
- The iPhone app asks for location before the walker has started anything; the text of that question is in `Info.plist`.
- The app takes one position on each open, which stays on the phone as the last place (ADR 0001).
- The start screen keeps no copy of his drawing or of his beam, so a change to either shows there too.
- A first-time walker who slides before iOS has a position waits up to 8 s, as before.
- `src/core/ways.test.ts` checks where he looks, `src/core/motion.test.ts` and `src/core/heading.test.ts` that the beam carries over into the walk, and `src/map/fog/maskMemo.test.ts` that an opening beam is drawn.
  Nothing checks the slide itself, or that nothing is remembered before a walk; review holds both.
