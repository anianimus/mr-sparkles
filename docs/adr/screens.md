# The screens over the map

## 0007 The first paint comes from the page alone

You open the app in the street, often on a slow network, so the start screen paints in the first round trip.
The built `index.html` carries its CSS and two small scripts inline; `vite.config.ts` writes them in from `src/page/` (ADR 0041).
`src/page/boot.js` decides walk or demo and starts the downloads of the tiles around your last place and of MapLibre's worker.
The app itself is one chunk, and Nunito is shipped and preloaded.

Keep: nothing may delay the first paint, so no request goes before it.
The build fails when a value for the boot script is missing; nothing measures the paint.

## 0040 The app opens on the map, and a flashlight switch starts the walk

The app opens on your live map, where he stands 1.9 times as large at zoom 16.
The switch `#wl-go`, slid past 60%, tapped or pressed, starts the walk, also before the app has loaded.
Sliding it opens his beam (`window.__wl.slide`).
That beam is a picture: until the walk has a position, nothing lights and nothing is remembered.
`provider.current()` says where you are, on every open.
On the first open iOS asks for the location, and the map comes with the answer.
The compass is asked for on a tap, since iOS answers only then.

## 0028 The settings open during a walk with the tap card

During a walk the map has no buttons; a tap shows the card with the numbers, and the settings button comes and goes with it.
CSS alone does that (`.wl-walking .wl-hud[hidden] ~ .wl-set-open`).

Keep: the button stays after `#wl-hud` in the markup.

## 0030 The end of a walk is a card to share

The map is the summary: it pulls back to the whole walk above a small card, and you can move and zoom it.
The streets of this walk, `lastWalk` in the lit records, draw brighter than the ones lit before (`setWalk` in `src/map/mapView.ts`), so a walk along lit streets shows too.
The card holds the new streets, large, with at most one badge above them (`badgeOf` in `src/ui/summaryText.ts` holds their order), then the distance, the time and one quiet line (`noteOf`).
Street names, houses, steps and totals in a row are left out, since they pushed the walk off the screen.
Share draws a picture of 1080 × 1920 on the phone and hands it to the share sheet.

Keep: the card stays under half of a small phone's height, and nothing tests that.
The picture has no base map, no street names and no coordinates, since it leaves the phone.
`src/ui/summaryText.test.ts` checks the words and the badges.
