# 0038 - The copy follows one brief, and the name is Mr. Sparkles

Status: accepted

## Context

What the app is, who it is for and how to talk about it stood in several places: the README, `AGENTS.md`, `package.json` and the website, each in words of its own.
The owner wrote a product brief for copywriting: one sentence for the app, its audience, its facts, its tone, and the words to use and to avoid.
The brief writes the name with a dot, always.
ADR 0011 wrote it without one, on every screen and in every message.

## Decision

- `docs/brief.md` holds the owner's brief in the owner's words, and only the owner changes what it says.
- Every text that a walker or a visitor reads follows it: the app, the website, the store page, the ads and the README's description of the app.
  A feature, a price, a platform or a number that the brief does not have is a question for the owner.
- `AGENTS.md` points to the brief under "Words", and its product section, the README and `package.json` describe the app with the brief's one sentence.
- The name is "Mr. Sparkles", with the dot, in everything that is read: both pages, messages, the share image, the iPhone app's name and location prompt, comments and docs.
  This replaces the spelling in ADR 0011; the rest of that record stands, so the bundle ID, the npm package, the repository, the addresses and the names of stored data do not change.
- The records before this one, up to 0035, keep the old spelling, because an accepted record is never rewritten.

## Consequences

- `src/words.test.ts` fails when the name loses its dot in the pages, the source, the scripts, the iPhone app, the README, the guide or the brief.
  Nothing checks the tone, the facts or the words to avoid; review holds those.
- The brief is newer than some texts, and these still differ from it until the owner reworks them:
  - the website's store button reads "Download on the App Store" before launch, and only a tap says that the app is not there yet (ADR 0036);
  - the location prompt and the message for a denied location say that the location never leaves the iPhone, which is more than the brief's "your data is on your phone", since the tile host sees the rough area (ADR 0001);
  - the walk card and the summary count steps (ADR 0030).
