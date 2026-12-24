# Names, words and this repository

## 0011 The app is called Mr. Sparkles

The bundle ID is `io.github.annvaskovska.mrsparkles`.

Keep: the bundle ID never changes, and the names that find stored data (`wanderlight`, `wl-`) stay as they are, or walks are lost.

## 0035 The repository is called mr-sparkles too

The demo and the website are under `/mr-sparkles/` on GitHub Pages.
`.github/workflows/pages.yml` takes the path from the repository's name, so only links in the docs hold a copy.

## 0014 Agents keep private data out of git, with no scan

The app is about where a person walks, and the repository is public, history included.
`AGENTS.md` lists what stays out.
A scan of patterns cannot tell a real walk from a demo one and gave false safety, so there is none: whoever writes a file, a commit or a pull request reads it for private data first.
A secret that reached git is revoked first, and only then removed.

## 0037 One phrase is never written here

`AGENTS.md` names it and says what to write instead.
`src/words.test.ts` fails on it in the app, the website, the scripts and the docs.

## 0038 The copy follows one brief, and the name is Mr. Sparkles

`docs/brief.md` is the owner's: its facts, its tone, its words.
A fact it does not have is a question for the owner.
The name always has its dot, and `src/words.test.ts` checks that.

## 0041 A small change reads little

Most work here is done by agents, and an agent pays for every line it reads on every step after it.
In a measured session, a change to one screen started at 48,000 tokens and passed 150,000 within a few steps: whole reads of files of 40,000 characters, 46 screenshots, and facts that five documents repeated.

- No source file is longer than 30,000 characters. The controller, the seen memory and the start page are split by what changes together.
- `docs/adr/` holds one file per area with only the decisions in force. Git holds the rest.
- A fact has one home. `AGENTS.md` holds the rules, `docs/adr/` why, `docs/guide.md` how to run and ship; the code says how it works.
- What is not used is deleted: the memory of landmarks, which nothing showed since ADR 0020, and the service worker's tombstone (ADR 0013).

Keep: `src/size.test.ts` fails when a file grows past its limit, or when the code cites a decision that `docs/adr/` does not have.
