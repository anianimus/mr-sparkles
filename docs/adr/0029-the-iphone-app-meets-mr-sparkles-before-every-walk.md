# 0029 - The iPhone app meets Mr Sparkles before every walk

Status: superseded by 0040

## Context

This changes one detail of ADR 0012 and ADR 0025: what the iPhone app's start screen shows once a walk is recorded.
The rest of each still holds.
Since ADR 0025, the demo shows Mr Sparkles in the fog before every walk, but the iPhone app showed him only until its first walk, and from then on the walker's own map behind the start screen.
The walker asked to see the flying ghost on every start of the app, not the map of their last walk.
The summary after a walk already shows what that walk lit, over the map.

## Decision

- Before a walk, the start screen shows Mr Sparkles in the fog (ADR 0012, ADR 0024) in the iPhone app and in the demo alike, over the walker's map too.
- After a walk, the summary shows the map behind it, with no scene, as in the demo.
- One rule decides both, with no demo check: the scene shows while no walk runs and the summary is not up.
  It lives in three places that must agree: the CSS rule that hides `.wl-scene` and the scene's `visible()` in `index.html`, and `Splash.coversMap` in `src/ui/splash.ts`.
  The class `wl-sim`, which marked the demo only for this rule, is gone.
- While the scene covers the map, the map does not redraw (`Splash.coversMap`, ADR 0008).
- The boot script still marks `wl-has-map` and prefetches the tiles where the walker last was, so the walk starts there at once.

## Consequences

- Every start of the app meets Mr Sparkles first, and a drag still lights only the picture, never a street (ADR 0004).
- The walker no longer sees their map before a walk; the summary after a walk still shows what it lit.
- The start screen behaves the same in the demo and the iPhone app, so the demo shows what the app does.
- The scene draws two small canvases every frame before every walk in the iPhone app too, and stops when the walk starts.
- Nothing checks that the scene shows before every walk; review holds it.
