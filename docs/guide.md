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

Every push to `main` that changes more than docs builds the app and deploys it to **https://anianimus.github.io/mr-sparkles/** as the public demo (`.github/workflows/pages.yml`).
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
CI builds the iPhone app on every pull request, and uploads `main` to TestFlight on every push (`.github/workflows/ios.yml`); a change to the docs alone skips both (ADR 0016).
A run that GitHub cancels because no Mac runner was free runs again by itself (`.github/workflows/ios-retry.yml`, ADR 0031).

### Upload to TestFlight

Every push to `main` that changes more than docs uploads a build from CI (ADR 0016).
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

How the rest works, and why, is in the [decisions](adr/), one file per area.
