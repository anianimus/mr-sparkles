# 0023 - A tap anywhere on the start screen starts a walk

Status: superseded by 0040

## Context

This changes one detail of ADR 0019: the start screen's words and its Start button.
The start screen showed the name Mr Sparkles, "A ghost light who walks you home.", a paragraph in his own words, the streets lit so far, a line about location, and the hint "drag me, I leave the lights on" in the fog scene.
The walker asked for all of that text to go, the name too, and then for the button to go as well: a tap anywhere on the screen starts the walk.
The fog scene and the map behind the screen already show what the game does, so the words only repeated it.
A drag on the fog scene must still move Mr Sparkles and light his trail (ADR 0012).

## Decision

- Before a walk, the start screen shows no button and one line of text, over the map or over Mr Sparkles in the fog (ADR 0012, ADR 0018), in the iPhone app and in the demo alike.
- A tap anywhere on it starts the walk; a drag only moves Mr Sparkles.
  The line is a small hint at the bottom, "Tap anywhere to start", worded for the phone in the demo too; it is hidden from screen readers, which have Start.
  A script in `index.html` counts a pointer that moved less than 12 px and was down less than 0.6 s as a tap, and clicks Start for it, so the compass can still ask for permission in that tap.
  Taps on the settings button and on the map credit links do what they did.
- Start, `#wl-go`, stays in the page, named "Light up the city", for the keyboard and screen readers; it shows only when it has keyboard focus.
- After a walk, the summary keeps its visible "Walk again" button, and a tap elsewhere on it starts nothing.
- Gone from `index.html`: the title, the tagline, the paragraph, the lifetime stats line, the location line and the drag hint, with their CSS and script.
- The lifetime stats (`wl-stats` in `localStorage`, `Splash.setLifetime`) go too, since nothing shows them now.
- Still on the screen when needed: the map credit wherever the map shows (OpenStreetMap's licence asks for it), a message when something goes wrong, and the summary after a walk.
- The page title and the home screen name stay Mr Sparkles (ADR 0011).

## Consequences

- The first paint is lighter: fewer nodes and no stats read before it.
- A first-time walker learns the game from the scene and one hint; no line says that a drag moves him or that only walked streets light.
- A tap meant for Mr Sparkles starts the walk: only a drag moves him without starting.
- Before the app has loaded, a tap still starts the walk as soon as it is up, with no spinner to show it.
- A browser no longer says that it is a demo or that it needs no location.
- Nothing checks the tap rule or that the start screen keeps to its one hint; review holds both.
