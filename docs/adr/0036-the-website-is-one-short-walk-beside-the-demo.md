# 0036 - The website is one short walk beside the demo

Status: accepted

## Context

The owner wants a website for ads, where people meet the game and download the iPhone app.
It has to follow the look of the app, be simple and creative, say with few words what the app is for, and not look like a page that sells software.
The public address showed only the demo (ADR 0013), which is the app's own start screen: it neither says what the app is for nor offers the app.
Out of five prototypes the owner picked the one where the page is a walk, and asked twice for a shorter one, which now ends on the second street that speaks.
Then the owner asked for the close-up of another prototype at its end: his face fills the screen, the page takes his colour, and a few words about the app stand on it.
A first version told all of the brief there; the owner loved the close-up and found the text too long, so it is one screen now.
The app is not in the App Store yet, and the page needs its button already.
The demo's root address is linked from the README, and the root page is also the iPhone app's start screen (ADR 0002), so the website cannot take its place.

## Decision

- The website is a page of its own at `walk/`, `https://anianimus.github.io/mr-sparkles/walk/`, built with the app (`walk/index.html`, a second input in `vite.config.ts`); the demo stays at the root.
- The page is one walk, and then his face.
  - Scrolling walks Mr. Sparkles 1 km through the demo city, along Jane, Greenwich, Bank, West 4th and Perry Streets.
  - Streets and houses light as he passes and stay lit; scrolling back walks him back.
  - The copy is what the app does, in two lines written on the map as the names of lit streets: "Walk a new street", "and your map lights up".
  - The first screen says what this is to someone who has never heard of it, before any charm: "Light up your city as you walk", then "A walking app for exploring your own city. The map starts dark. Every street you walk lights up and stays lit."
    An earlier version never said that this is a walking app: a cold read of it could not rule out a game, a safety app or a city guide.
  - Past the last street the camera comes close until his body covers the screen, which takes his colour, and his face goes to its place in the page: beside his words on a wide screen, above them on a phone.
    He looks at the mouse, is dizzy from a tap and glad about a hand on the store button; with reduced motion his colour fades in instead.
  - There he says little, all of it from the brief (ADR 0038): "I can only go where you go", that he moves on the map when you walk, and what the app costs, needs and keeps.
    His face, these words and the store button share one screen on every phone and desktop, so nothing more goes there.
  - There are no feature cards, no menu and no second page.
- `walk/index.html` holds the headline, the store button and the CSS, so they show before any script runs, as in ADR 0007.
  `src/site/walk.ts` draws the walk on one 2D canvas, without MapLibre, with the app's own ghost (`src/ui/ghost.ts`) and palette (`src/theme.ts`).
- The city is a file in git, `src/site/city.json`: the streets and house outlines around the walk, in decimetres.
  `scripts/make-walk-city.mjs` makes it from the public map tiles of the demo city that `src/data/tileUrl.ts` names, with the app's own parser.
  The page then loads less than a tenth of what the live tiles weigh, and asks no other host for anything.
  It credits OpenStreetMap and OpenMapTiles at its end.
- Until the app is in the App Store, each store button says "Coming soon, free on the App Store", links to the demo walk and is marked `data-soon`: a tap shows his bubble, which offers the demo walk.
  On launch day, the three links in `walk/index.html` get the store's address and Apple's badge (`walk/badge.svg`), and lose the mark.
- The iPhone app does not carry the website: `npm run ios:sync` builds with `--mode ios`, which leaves the page out.

## Consequences

- An ad can link to a page that says what the app does and offers it, and links to the demo keep working.
- The page has no analytics (ADR 0001), so it cannot tell which ad brought a visitor; only the ad network and the App Store count.
- The two lines carry the message for people who see the page, and the same words are in the page as text for screen readers.
- What he tells is plain text in `walk/index.html`: without the script it stands on his colour under the walk.
  That colour is in the page's CSS and in `src/theme.ts`, and `src/site/route.test.ts` fails when the two differ.
- `city.json` is a snapshot: the page shows the demo city as it was when the script last ran, and only that script changes it.
- The website and the demo share the ghost and the palette, so on the web those load as a chunk of their own beside the app's; the iPhone app's build has one input and keeps its one chunk.
- `src/site/route.test.ts` fails when the walk leaves the stored streets or a line of copy has no long, straight street to lie on.
- Nothing checks that the page stays out of the iPhone app, or that the store links change on launch day; review holds both.
  Nothing checks that the close-up fits one screen either: look at it on a small phone after a change to its words.
