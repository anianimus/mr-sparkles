# 0035 - The repository is called mr-sparkles too

Status: accepted

## Context

This changes one line of ADR 0011: the repository and its GitHub Pages address no longer stay `walking-game`; the rest of ADR 0011 still holds.
ADR 0011 kept the old name so that the page address did not change, since a walk on the web was kept only while it stayed the same.
Since ADR 0013 the browser only runs the demo, so no real walk depends on that address any more.
The owner asked for the repository to carry the app's name.
The npm package is `mr-sparkles` already.

## Decision

- The repository is `mr-sparkles`, and the public demo is at `/mr-sparkles/` on its GitHub Pages host.
- `.github/workflows/pages.yml` builds with the repository's own name as `BASE_PATH`, from `github.event.repository.name`, so the workflow holds no copy of the name.
- `README.md` and `docs/guide.md` link to the new addresses.
- The bundle ID and the names that find stored data stay as ADR 0011 has them.

## Consequences

- GitHub redirects the old repository address, for the web and for git, as long as nobody makes a repository under it.
- GitHub Pages does not redirect: a link to the demo at `/walking-game/` stops working.
- The demo's records belong to the host and not to the path, so its lit streets stay.
- After another rename, the next deploy builds for the new path by itself; only the links in the docs need a change.
- Nothing checks the links in the docs: `git grep walking-game` lists only the records that name the old address.
