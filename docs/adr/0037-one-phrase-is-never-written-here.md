# 0037 - One phrase is never written here

Status: accepted

## Context

The app, the website and the docs said that a street you walk lights up "for good".
The owner does not want that phrase anywhere in this repository, and gave the website's first line as the example: "Every street you walk lights up, for good."
It stood in the descriptions of both pages, on the website's map, in `AGENTS.md` and in code comments, and agents that read it there wrote it again.
The README already says the same thing in plain words: lit streets "stay lit".

## Decision

- Nothing in this repository says "for good": not the app, the website, code, comments, docs, commit subjects, branch names or pull requests, in any meaning of the words.
- The copy says what happens: a street you walk lights up and stays lit, and what you have seen stays moonlit.
- The website's first screen says "Every street you walk lights up and stays lit." (ADR 0036).
- `AGENTS.md` carries the rule under "Words", so every agent reads it before it writes.
- Only that rule and this record name the phrase.
  The records before this one keep it, because an accepted record is never rewritten.

## Consequences

- `src/words.test.ts` reads both pages, the source, the scripts, the iPhone app's Swift, the README and the guide, and fails when one of them has the phrase, also across a line break; `npm test` runs it in CI.
- It does not read the records, `AGENTS.md`, commit subjects or pull requests; review and `AGENTS.md` hold those.
- A sentence that needs the two words side by side in another meaning, such as about a strong GPS signal, is worded another way.
