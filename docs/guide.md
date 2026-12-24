# Mr. Sparkles guide

## The demo in a browser

Only the iPhone app records real walks (ADR 0013).
In any browser, Mr. Sparkles is a demo: the switch starts a walk on a scripted loop through the West Village in New York and reads nothing live from the phone: it never asks for your location or motion access, and its beam follows the demo walk, not the compass (ADR 0027).
After the loop the demo walk never stops: at the end of each block it takes the next one, an unlit one when there is one (ADR 0021).
It only walks until you pick one of Mr. Sparkles' moments, so you meet his close-ups (ADR 0032, ADR 0034).
Once a street is lit, a walk skips the loop and wanders from its start, so each walk takes another way (ADR 0025).
During a demo walk, a tap on the map shows buttons at its left edge, with the walk's numbers: Walk, the default, only walks; Stand, Ride, Weak GPS or No GPS holds that moment until the next pick; Auto stands for 15 s, loses its signal for 8 s, rides for 35 s and has a weak signal for 16 s, every five minutes.
In the demo, the settings sheet has "Clear lit streets", which starts the demo dark again.
Run `npm run dev` and open **http://localhost:5173**, or **http://localhost:5173/?sim=fast** for 10× speed.
The demo keeps its own records, apart from real walks, and keeps the screen on while it walks.
Real walks recorded in a browser before it became the demo stay in that browser's storage, and the app no longer shows them.
In the demo, `__sparkles.look(90)` in the console turns the beam east as a compass would, and `look(null)` turns it back to the way you walk.

Every push to `main` builds the app and deploys it to **https://anianimus.github.io/mr-sparkles/** as the public demo (`.github/workflows/pages.yml`).
In the repository's *Settings → Pages*, set *Source* to **GitHub Actions** once.

## The website

**https://anianimus.github.io/mr-sparkles/landing-page/** is the page for ads (ADR 0036): scrolling walks Mr. Sparkles down a few blocks of the demo city, and streets and houses light up as he passes.
Then the camera comes close until his face fills the screen, and he tells about the app.
Run `npm run dev` and open **http://localhost:5173/landing-page/**.

- The words and the store buttons are in `landing-page/index.html`; the streets he walks are in `src/site/route.ts`, and `src/site/walk.ts` draws them.
- The city is `src/site/city.json`, so the page downloads no map tiles.
  `node scripts/make-walk-city.mjs` makes it again from the tiles that `src/data/tileUrl.ts` names.
- The words follow `docs/brief.md` (ADR 0038).
- The app is not in the App Store yet, so the store buttons say "Coming soon", and a tap offers the demo walk.
  On launch day, give the three store links in `landing-page/index.html` the app's App Store address, drop their `data-soon` and put Apple's badge in them, as the comment there shows.

## The iPhone app

The iPhone app is the same web app (same start screen, map, fog and gestures) in a native [Capacitor](https://capacitorjs.com) shell, with native GPS that keeps recording in the background.
Lock the phone, put it in your pocket, and when you look again the streets you walked light up at once.
Real GPS is tested here, in the app run from Xcode or installed from TestFlight.

### Run it from Xcode

You need a Mac with Xcode, and a free Apple Account is enough.

```sh
npm install
npm run ios        # builds the web app, copies it into ios/, opens Xcode
```

The first time:

1. In Xcode, *Settings → Apple Accounts → +*, sign in with your Apple Account.
2. Select the **App** target → *Signing & Capabilities* → pick your **Team**.
3. Plug in your iPhone, unlock it and tap *Trust*.
   Choose it in the device menu at the top and press **Run**.
   iPhone asks for **Developer Mode**: *Settings → Privacy & Security → Developer Mode → On*, restart, and press Run again.
4. With a free Apple Account, iPhone refuses to open the app the first time: *Settings → General → VPN & Device Management → Apple Development → Trust*, then open Mr. Sparkles.

Picking your team changes `DEVELOPMENT_TEAM` in `ios/App/App.xcodeproj`; leave that change out of your commits (ADR 0014).

On the first walk, allow location **While Using the App** and keep *Precise Location* on.
During a walk iOS shows a blue location pill in the status bar: that is the walk being recorded.
An app signed with a free Apple Account stops opening after 7 days; press Run again, and your streets stay on the phone.

After changing the web code, run `npm run ios:sync` (build and copy) before running from Xcode again.
CI builds the iPhone app on every pull request, and uploads `main` to TestFlight on every push (`.github/workflows/ios.yml`, ADR 0016).
A run that GitHub cancels because no Mac runner was free runs again by itself (`.github/workflows/ios-retry.yml`, ADR 0031).

### Upload to TestFlight

Every push to `main` uploads a build from CI (ADR 0016).
This needs a paid Apple Developer Program membership.
The first time, on the web:

1. On developer.apple.com, in *Certificates, Identifiers & Profiles → Identifiers → +*, register an App ID with the bundle ID from `capacitor.config.ts`.
2. In App Store Connect, *Apps → + → New App*: iOS, the name Mr. Sparkles, that bundle ID, and any SKU.
   If it says the paid application agreement is outdated, the account holder accepts the new version in *Business → Agreements* first, also for a free app.
3. In App Store Connect, *Users and Access → Integrations → App Store Connect API → Team Keys → +*, make a key with **Admin** access and download its `.p8` file once.

Then set four values as Actions secrets of the repository, and in the environment for an upload from a Mac:

| Variable | Where it is |
| --- | --- |
| `ASC_TEAM_ID` | developer.apple.com, *Membership details* |
| `ASC_KEY_ID` | the key's row in *Team Keys* |
| `ASC_ISSUER_ID` | above the list of *Team Keys* |
| `ASC_KEY` | the text of the `.p8` file |

```sh
npm run ios:testflight
```

Keep the four values in a secret store, never in this repository or in a file inside it (ADR 0014).
`scripts/testflight.sh` runs the tests, builds the app unsigned, signs it and uploads it.
Xcode signs it with a cloud-managed certificate and makes the profile from the key, so no machine needs either, and it gives each upload the next build number.
The first time, in *TestFlight*, create an internal group with automatic distribution and add yourself.
Once App Store Connect has processed a build, it shows in the TestFlight app on your iPhone.

### How the lock screen works

`ios/App/App/WalkTracker.swift` runs `CLLocationManager` with the background *location* mode, so iOS keeps delivering fixes while the screen is locked.
It writes every fix of the walk, numbered, to a small journal file on the phone.
While the web view runs, it gets each fix live.
When it missed some (screen locked, web view paused or reloaded by iOS, app killed), it reads them back from where it left off, in order, so the walk lights exactly as if it had seen them live (`src/platform/nativeLocation.ts`).
The app asks only for *While Using* permission: a walk you started counts as using the app.

## Under the hood

- **Fast on a phone network.**
  `index.html` carries the start screen and its CSS inline, so it paints in the first round trip, before any script.
  A tiny boot script picks the real walk in the iPhone app or the demo in a browser, and starts downloading the map tiles around where you were last and MapLibre's worker right away, alongside the app.
  The flashlight switch works before the app has loaded: slid then, it starts the walk as soon as the app is up (ADR 0040).
  The app (~350 KB gzipped, most of it MapLibre) loads meanwhile and draws the map; the iPhone app carries it inside.
  The screens use Didot in italic for his name, the summary's number and street names, and Avenir Next for the rest, both on every Apple device.
  Elsewhere the type that ships with the app (OFL, `public/fonts/`) stands in: Nunito, preloaded (39 KB), and Instrument Serif; Instrument Serif and Instrument Sans also draw the map's labels.
  Accented letters such as ő load from small extra files only when a name needs them.
  The map's labels draw with the same files.
- **One download per tile.**
  The [OpenFreeMap](https://openfreemap.org) vector tiles (OpenMapTiles schema, z14) that draw the map are also parsed, in a worker, into the walkable street graph and the house footprints.
  MapLibre gets each tile through a custom protocol from the same download.
  No Overpass, so no rate limits or queues.
  Each walkable way is cut into ~20 m pieces; pieces between two junctions form a **block** (capped at 160 m), the unit that unlocks.
  Footways are judged along their length: a stretch running beside a road is that road's sidewalk and the rest of the path stays; crossings and piers never light on their own.
- **Walked along it.**
  Good GPS fixes (≤ 35 m accuracy, no impossible jumps, not faster than walking) are joined into steps first.
  Then the walk is matched to the streets as a whole, not step by step (`src/core/pathMatch.ts`): GPS drifts by the width of a street, so one step alone cannot say which side of it you are on.
  Each position may belong to any street within 25 m, and the likeliest way through all of them, along streets that connect, is where you walked.
  So a walk lights one unbroken line, and a side street you pass or a path beside the road stays dark.
  Where the map has no street, as on a square, the line you walked lights itself.
  A street lights once no other way is likely, about 10 m behind you with a good signal and at most 40 m along the way; ending the walk lights the rest.
  Without a usable fix for more than 20 s, the walk goes on over the gap only up to 300 m and at 2 m/s or less; anything else may have been a ride.
- **What you walk lights.**
  Walked stretches accumulate along each block without double-counting backtracks, measured along the whole block so no step is lost where two pieces meet.
  Each ~20 m piece lights as soon as 40% of it (at least 6 m) is walked, so a street you walk only part of still shows where you went.
  A piece you walked through on the way to another street always lights.
- **Whole-block unlocks.**
  Once about half a block (and at least 8 m) has been walked, the rest of the block lights too.
  Houses within 20 m of anything lit light their windows.
  Each piece keeps a visit count (once per walk) for future heat colouring.
  If streets load late (offline), the walk's track is kept and replayed once they arrive.
  Streets lit before a map update are matched again by their shape.
- **Mended walks.**
  Before ADR 0039, a walk could light in dashes.
  When their streets load, `src/core/mend.ts` closes the holes: up to 150 m of dark street between two lit ends that lit within 5 minutes of each other, at walking pace.
- **Smooth walker.**
  GPS fixes go through a small Kalman filter, and the walker glides between them on a damped spring, so it never hops; the camera follows it every frame.
  Standing still, the walker (and so the camera) holds still until GPS noise puts its target more than a pixel away.
  Drawing runs on every display frame while something moves fast, 30 fps at walking pace and 15 fps standing still, when the fog also reuses its light and seen masks while nothing in them changed.
- **The fog** is drawn on the GPU as one MapLibre custom layer.
  A half-resolution light mask holds the lit streets, the unlock waves and your beam, twice: as far as walls let it through, and whole.
  It is composited as ink-blue night fog with slow mist, a thin rim, and your flashlight: a milky beam ahead, with a crisp edge and a thin bright border so it stands out from the seen city.
  Roofs in the beam catch a soft share of it, a roof whose wall faces you a bright rim, and yards between houses a faint glow, so the beam shows its whole width across the houses (ADR 0026).
  Over it, every lit street gets a thread in one of four moon tints (lilac, periwinkle, rose, mint), picked by the street's name, and its houses take the same tint as their windows come on one by one.
  Every street shows faintly through the fog, so you can see where you could go.
- **Your walk.**
  The moon button at the top of the start screen opens a sheet that picks who walks, the ghost light, a moon moth or a little star, and how far the flashlight reaches: 70 to 150 m long and 30° to 80° wide, by dragging the corner of a picture of the beam.
  During a walk, the button comes and goes with the card a tap on the map shows, and a change applies at once while the walk goes on (ADR 0028).
  It changes only what you see and remember, never what lights a street, and stays on the phone as `wl-settings` in `localStorage` (ADR 0022).
- **Before a walk.**
  The app opens on the live map, with Mr. Sparkles where you are: at your last place first, then where `provider.current()` says.
  As you slide the switch, his beam opens as far (`window.__wl.slide`), and he looks down one street after the other from there (`src/core/ways.ts`).
  That light is a picture: until the walk has a position, nothing lights and nothing is remembered (ADR 0040).
- **Line of sight.**
  The walls of the houses within your beam's reach plus 30 m (~140 m by default) are gathered around you, and gathered again only after you moved 25 m.
  On the GPU, every wall facing your light casts an instanced shadow wedge into the beam's channel of the mask, hard where two walls meet and soft at the corners you see round, so the light falls between houses and down side streets, not through them.
  If GPS puts you inside a house, the light steps out to the street first.
- **What you have seen** is kept apart from what you walked.
  A few times a second an angular sweep on the CPU computes what your light reaches (disc around you, cone ahead) and paints it into a persistent raster (zoom-17 tiles, ~0.7 m a texel, in IndexedDB).
  The fog reads it back as moonlight: thinner fog, a cold tint.
  Houses the light reached get dim blue roofs with a moonlit outline, walls facing your flashlight catch its light, and street names show faintly under the fog.
  The landmarks (shops, cafés, churches from the tiles' `poi` layer) visible from where you stood are remembered too, but the map does not show them.
  Walked still means a moon tint; seen never lights a street.
- **Look around.**
  In the iPhone app, the beam follows the compass (`deviceorientation`) while you stand or turn the phone, and the way you walk while you walk.
  The demo has no compass: its beam follows the way the demo walk goes (ADR 0027).
  Stretches recorded with the screen locked are looked at the way you walked them.

Why each of these is built this way is in the [decision records](adr/README.md).
