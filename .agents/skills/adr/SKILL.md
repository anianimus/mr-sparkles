---
name: adr
description: Record a decision for Mr. Sparkles in `docs/adr/`. Use before building a change that makes or reverses a decision about what lights a street, how location is recorded, what is stored, downloaded or sent, the map, drawing and the frame budget, the iPhone shell, a dependency, or how the app is built and shipped; or when someone asks why it is built a certain way and no decision answers it.
---

# Decisions

`docs/adr/` holds one file per area and in it one section per decision that is in force, `## NNNN Title`.
Features and fixes inside an existing decision need nothing here.

1. Find the section: `grep -n "^## " docs/adr/*.md`, then read only that area's file.
2. Write the decision before the code, in the same pull request:
   - It changes a decision: edit its section in place, so that it says only what is true now.
     The number stays, since the code cites it.
   - It is new: add a section to its area's file, with the number after the highest one.
   - It ends a decision: delete the section, and every `ADR NNNN` that cites it.
   Git keeps the old text: `git log -p -- docs/adr`.
3. A section says, one sentence per line and in at most 20 lines: what the app does, with the file and the values; why; and after `Keep:`, what must stay true and the test that checks it, or that nothing does.
   Leave out what the code shows by itself.

A reason comes from the code, the history or the user's words; one you cannot find is a question for the user.
The repository is public: name no person, account, home or real route, and no competing product.
