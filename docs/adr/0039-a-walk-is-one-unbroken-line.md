# 0039 - A walk is one unbroken line

Status: accepted

## Context

ADR 0004 matched every GPS step alone to the street nearest to it.
GPS drifts by the width of a street, so along one street the nearest line changes from step to step: the road, the sidewalk path beside it, a short stub at a junction.
A walk then lit in dashes, now on one side of the street and now on the other, while the app recorded all of it.
The owner saw this on real walks and wants a walk to be one solid line.
Computed walks through the demo city showed the same: 13 to 22 separate parts for a walk of 3 km, and not one of 72 walks whole.
No threshold fixes it, because one step does not hold the answer; the steps around it do.
The steps of walks that ended are not stored, so their holes can only be read from what lit.

## Decision

This replaces how ADR 0004 matches a step to a street and when a silence of the GPS starts a new chain; the rest of that record stands.

- `PathMatch` in `src/core/pathMatch.ts` matches the whole walk to the streets, with a hidden Markov model that Viterbi's algorithm solves.
  - Every position has a place on each street within 25 m, and costs more the farther it is from it.
  - To go on from one place to the next costs as much as the way along the streets differs from the way walked, and that way is what lights, so it has no holes.
  - `StreetNet` in `src/core/streetNet.ts` finds those ways: streets meet when their lines come within 4 m, and an end that meets nothing leads to the nearest street within 18 m, because the parser leaves sidewalks and crossings out (ADR 0003).
  - Where no street leads on, the walk hops: the line along the positions walked lights as a piece of its own, with `hw` set to `join`, so a square or a gap in the map leaves no hole.
  - Walking off the streets for more than 150 m ends the line.
- A street lights once any other way is clearly less likely (`matchSureCost`), and at the latest 40 m behind the walker; the end of the walk lights the rest.
- `WalkAlong` keeps the pieces and the thresholds of ADR 0005 and adds one rule: a piece that the walk went through on its way to another street lights even below its threshold.
- After more than 20 s without a usable fix, `stepFilter` goes on with the walk only if the next place is at most 300 m away and at most 2 m/s on a straight line was needed to get there.
  Otherwise a new chain starts, because the silence may have been a ride.
- `mend` in `src/core/mend.ts` closes the holes of earlier walks.
  - From the end of a lit line it lights the shortest dark way, at most 150 m, to the next lit line.
  - Both sides must have lit within 5 minutes, at walking pace; the lines of different walks meet only over 40 m or less.
  - It runs when streets load, and only on what lit before `solidSince` in the `meta` store, the time this version of the app first started.
- The values live in `src/config.ts`: `match…`, `mend…`, `joinM`, `linkM`, `gapWalkMaxM` and `gapWalkMaxMps`.

## Consequences

- All 72 computed walks are now one line at each of three levels of GPS noise, and the light follows the walker as closely as before: about 10 m behind with a good signal.
- With a weak signal the light can wait longer, until the streets around the walk say which one it was.
- Matching takes 10 to 25 ms of computing on a Mac for each kilometre walked, up from about 1 ms.
- A hop lights a line where the map has no street, so a lit line can cross a square.
- A ride lights more than before: slow stretches at stops and in traffic pass the filter as walking, and now light without holes.
  On computed rides that was 106 m for each kilometre in a tram, up from 63 m, and 284 m in a bus in slow traffic, up from 188 m.
- `mend` guesses, so a few metres that were not walked can light, and a street that lit on both sides of a walk stays lit.
- `src/core/walkAlong.test.ts` checks that drifting walks light one line and that a street beside or across stays dark, `src/core/gpsFilter.test.ts` the silences, and `src/core/mend.test.ts` which holes close and which stay.
  The walks computed on real tiles are not in the repository, so no test checks the numbers above.
