# What is stored, and where

## 0001 Walks stay on the device

There is no account, no server, no analytics, no sync and no backup: where you walk is private, and the app works without any of them.
`src/platform/storage.ts` alone touches IndexedDB: the database `wanderlight`, version 4, with the stores `lit`, `houses`, `walks`, `seen`, `seenHouses` and `meta`.
A change of schema raises `DB_VERSION` and keeps what is stored.
Where IndexedDB is missing, or blocked for 3 s, the app runs from memory and forgets.
After the first walk worth keeping, `persistStorage()` asks the browser not to clear it.

A walk in progress is saved at most every 2 s, what lit after 1 s, what was seen every 5 s, and all of it when the page hides.
`localStorage` holds only what the first paint needs: `wl-pos`, `wl-walking`, `wl-tiles` and `wl-settings`.
The demo keeps its own: the database `wanderlight-ny`, and the same keys with `-ny`.

Apart from the app itself, the only host is `tiles.openfreemap.org`, asked without credentials.
It sees the rough area of a walk, not the track.

Keep: old records load.
`src/core/progress.test.ts` checks it; nothing checks that no other host is asked.
