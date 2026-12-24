# Who walks

## 0018 Mr. Sparkles is a ghost light who shows how he feels

He has no words on the map while you walk: his body, his light and his face say it.
`src/ui/ghost.ts` holds his shapes and poses, and `src/map/puckLayer.ts` draws him, 58 px, on a small canvas.
A new street makes him stretch for 1.9 s, standing makes him look around and doze after 9 s, and a tap makes him wobble and lights nothing.

Keep: with reduced motion only his face changes.
`src/ui/ghost.test.ts` checks the poses.

## 0022 The walker picks who walks and how far the flashlight reaches

The sheet "Your walk" picks him or another walker, and the beam: 70 to 150 m long, 15° to 40° to each side (110 m and 27° at first).
`applySettings` writes it into the theme in place, so it shows at once, and `wl-settings` keeps it.

Keep: it changes what you see and remember, never what lights a street, and a stored value that is unknown falls back.
`src/ui/settings.test.ts` checks that.

## 0033 The walkers are a ghost, a moth and a little star

`WALKERS` lists them.
The faces of the moth and the star are 1.3 and 1.35 times as large as the ghost's, so each reads at map size.

## 0032 Mr. Sparkles comes close to say what happens

When something stops the light, he says so himself, and not a warning at the edge of the screen: riding, a weak signal, a lost signal, ready to start, standing, asleep.
`moodOf` picks one, `RideSignal` and `Stand` in `src/core/` tell when, and `SAY` holds the words.
Then the camera comes 1.4 zoom levels closer, he grows 2.15 times, and his bubble (`#wl-say`) stays 6 s.
He sits in a tram for a ride and fades on a weak signal.

A signal is weak after 8 s; you stand once you moved less than 4 m in 3 s, and no longer after 12 m.
`src/core/rideSignal.test.ts` and `stand.test.ts` check when.
