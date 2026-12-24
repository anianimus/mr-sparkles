# Agent rules

Mr. Sparkles is a free iOS walking app where a little character with a flashlight lights up your city, one street at a time, as you walk it.
It is one web app: in its iPhone shell it records real walks, and in any browser it is a demo on a scripted walk through the West Village in New York.

## Read little

You pay for every line you read on every step after it, so a small change must stay small (ADR 0041).

- List the files with `git grep -il`, find the place in the ones that matter with `grep -n`, then read that range.
  Never print every match of a word in the whole repository.
  Read a whole file only when it is short, and never the same lines twice.
- Read one file of `docs/adr/`: the one for the area you change.
- Never print `src/site/city.json`, `package-lock.json`, `project.pbxproj` or `dist/`.
- Check the running app with numbers: `__sparkles.summary()`, `getComputedStyle`, `getBoundingClientRect`.
  Take a screenshot only to judge a look, at 390 × 844, one per state that changed.
- Update a fact in its one home: rules here, why in `docs/adr/`, how to run and ship in `docs/guide.md`.
  Do not repeat it elsewhere.
- `src/size.test.ts` fails when a file grows too long: split it by what changes together.

## This repository is public

Everything that lands in git is public at once, and stays in the history: code, comments, docs, images, commit messages, branch names, and pull request titles and bodies.
Keep out:

- **Secrets:** keys, tokens, passwords, certificates, `.p8` files, provisioning profiles, `.env` files.
- **Account details:** Apple team IDs, App Store Connect key and issuer IDs, Apple Accounts, any account or customer number.
- **People:** names, email addresses, phone numbers, and who works on what.
- **Places tied to a person:** a home, a home city or country, a workplace, a regular route, or a GPS track from a real walk.
- **Machines:** local paths such as `/Users/<name>`, device names, serial numbers, IP addresses, private URLs.
- **Media** that shows any of the above, or carries location metadata.

A script reads an account detail from the environment and names the variable, never the value.
Picking a team in Xcode writes it into `ios/App/App.xcodeproj`: leave that out of the commit.
No hook and no scan check any of this (ADR 0014): read each file, commit subject and pull request title for it before you write it.
When you are not sure, leave it out and ask.

## Demo data only

This repository leaked a real walk once, traced by an agent from a screenshot.

- **Every place is New York:** coordinates, streets, shops and walks in code, tests, comments and docs come from `src/platform/simRoute.ts`, or are made up inside New York.
- **Data comes from tracked files.** A fixture is written by hand or computed.
  When a task seems to need a real trace, a stored walk or a file from outside the checkout, ask for a demo stand-in.
- **The app runs as `?sim`** or `?sim=fast` for every check, screenshot and recording.
- **Scratch is demo too:** `.context/` holds prototypes and captures of the demo walk only.
- **What you learn about the user stays in the chat.**
  A name, an address, a place or a path reaches no file, commit subject, branch name or pull request.
  A screenshot or a file the user shares shows you the problem: rebuild what it shows on the demo walk.

## Words

Never write the phrase "for good" in this repository, in any file, commit subject, branch name or pull request.
Say what happens instead: a street you walk lights up and stays lit.
The name is always "Mr. Sparkles", with the dot.
Before you change a text that a walker or a visitor reads, read `docs/brief.md` and keep to its facts, tone and words; ask the owner for a fact it does not have.

## Invariants

- **On the phone.** Walks, lit streets and the seen memory stay on the device.
  No account, no server, no analytics; apart from the app, every request goes to the tile host (ADR 0001).
- **Real walking only.** Only filtered GPS steps light a street, as one unbroken line; nothing lights from a tap (ADR 0004, ADR 0039).
- **One app.** The iPhone app is the web app in a Capacitor shell; native code only records with the screen locked (ADR 0002).
- **First paint first.** The page paints the start screen before any request, and nothing may delay it (ADR 0007).
- **Frame budget.** A walker who stands still costs almost nothing (ADR 0008).

## Where things are

| Area | Code | Decisions, in `docs/adr/` |
| --- | --- | --- |
| What lights a street | `src/core/`, `src/geo/`, `src/app/lighting.ts` | `lighting.md` |
| Tiles, map, fog, beam, colours, frame loop | `src/data/`, `src/map/`, `src/theme.ts`, `src/app/drawing.ts`, `src/app/sightController.ts` | `map.md` |
| Him, his moods, the settings | `src/ui/ghost.ts`, `src/map/puckLayer.ts`, `src/ui/settings.ts` | `walker.md` |
| Start, card, summary, share | `index.html`, `src/page/` (its CSS and boot scripts), `src/ui/` | `screens.md` |
| Walk start to end, wiring | `src/app/app.ts`, `src/app/session.ts` | the area it touches |
| Saved data | `src/platform/storage.ts` | `storage.md` |
| Demo walk | `src/platform/simLocation.ts` | `demo.md` |
| iPhone, CI, TestFlight | `ios/App/App/`, `src/platform/native*.ts`, `scripts/`, `.github/workflows/` | `iphone-and-release.md` |
| Website | `landing-page/`, `src/site/` | `website.md` |
| Names, copy, repository rules | `docs/brief.md`, `src/words.test.ts` | `repository.md` |

A change that makes or reverses a decision edits its section first, with the `adr` skill, in the same pull request.

## Commands

- `npm run dev` serves the demo at `localhost:5173/?sim=fast` (10× speed) and the website at `/landing-page/`.
- `npm test`, `npm run typecheck`, and `npm run build`, which does both and builds `dist/`.
- `npm run ios` builds and opens Xcode, `npm run ios:sync` only builds and copies.
  `xcodebuild` resolves Swift packages in a sandbox of its own, so run it outside any other.
- Every push to `main` that changes more than docs ships: to TestFlight and to GitHub Pages.
- Commit subjects and pull request titles are plain imperative sentences that say what changes for the walker, as `git log` shows.

## Code: lazy senior developer

The best code is the code never written: less code, not less effort.
Understand the problem and trace the real flow first, then stop at the first rung that holds:

1. Does this need to be built at all?
2. Does it already exist in this codebase? Reuse it.
3. Does the standard library, the platform or an installed dependency do it? Use it.
4. Can it be one line?
5. Only then write the minimum that works.

- A bug fix goes to the root cause: grep every caller, and fix the shared function once.
- No abstraction, boilerplate or dependency that nobody asked for.
  Deletion over addition, boring over clever, fewest files.
- A complex request gets the simple version, with the question whether more is needed.
- Mark a shortcut with a known ceiling with a `ponytail:` comment that names the ceiling and the way up.
- Never lazy about: input validation at trust boundaries, error handling that prevents data loss, security, privacy, accessibility, calibration for real GPS and compass, and anything asked for explicitly.
- Logic that is not trivial leaves one small test that fails when it breaks.
