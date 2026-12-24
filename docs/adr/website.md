# The website

## 0036 The website is one short walk beside the demo

`landing-page/index.html` is the page for ads: scrolling walks him down a few blocks that light up, then his face fills the screen, tells about the app and offers it.
One walk shows what the app does in less time than a list of features.
`src/site/walk.ts` draws it on a canvas from `src/site/city.json`, so the page downloads no tiles; `scripts/make-walk-city.mjs` makes that file.
Until the app is in the App Store, the store buttons carry `data-soon` and offer the demo.

Keep: the iPhone build leaves the page out (`--mode ios`), and its words follow `docs/brief.md` (ADR 0038).
`src/site/route.test.ts` checks the route and the colours.
