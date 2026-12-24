# The iPhone app and how it ships

## 0002 The iPhone app is the web app in a Capacitor shell with a native GPS journal

The same `dist/` runs in the iPhone app, and Swift does only what the web cannot: record with the screen locked.
`src/platform/native.ts` detects the shell, and only there `nativeLocation.ts` is loaded.
`ios/App/App/WalkTracker.swift` runs `CLLocationManager` at best accuracy, for fitness, without pauses, in the background, with the permission *While Using* only.
It writes each fix as a numbered line `[lon,lat,acc,t,speed,course]` into `walk.jsonl`; the web view reads what it missed in order, so a locked walk lights as a live one.
Then `onCatchUp` puts him where you are and shows the numbers for 3 s.
A walk left alone for more than 3 h is closed at the next start.

Keep: that line is the contract between Swift and TypeScript; change both sides together.
`src/platform/nativeLocation.test.ts` checks the web side; nothing tests the Swift side, so check it on a phone.

## 0016 Every push to main that changes more than docs uploads to TestFlight from CI

`.github/workflows/ios.yml` tests and builds every pull request, and uploads `main`.
A change to Markdown files, `docs/`, `.agents/` or `.claude/` alone starts neither it nor `pages.yml`: Mac runners are scarce, and the app and the site hold none of these files.
`.github/workflows/docs.yml` runs the two tests that read the docs on Linux instead, `src/size.test.ts` and `src/words.test.ts`.
`scripts/testflight.sh` archives the app unsigned, then signs it with a cloud-managed certificate, so no machine holds one.
The secrets are `ASC_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY`; the guide says where they come from.

Keep: `ITSAppUsesNonExemptEncryption` stays false in `Info.plist`, or every build waits for an answer by hand.
The list of paths is the same in the three workflows, and a file that the app, the site or another test reads stays off it; nothing checks this.

## 0031 CI retries a build that got no Mac runner

GitHub cancels a run when no Mac is free.
`.github/workflows/ios-retry.yml` runs it again, up to three times, only for that reason and only while it is the newest run of its branch.
