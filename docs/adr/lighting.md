# What lights a street

The values below live in `src/config.ts`.

## 0004 Only real walking lights streets

Only filtered GPS steps light a street: a tap lights nothing, and what the beam has seen never counts as walked.
A lit street has to mean that you were there.

`stepFilter` in `src/core/gpsFilter.ts` is pure, and both the iPhone's fixes and the demo's go through it:

- A fix worse than 35 m is ignored.
- A hop faster than 7 m/s is a glitch, but after five in a row the new place is trusted.
- A move shorter than half the accuracy, 3 to 10 m, is standing still.
- More than 4 m/s over 20 s, or a burst that the speed and the hop agree on, is a vehicle: nothing lights until you walk again.

Keep: a fast run counts as riding; that is the price of not lighting a slow tram.
`src/core/gpsFilter.test.ts` checks each rule.

## 0005 Pieces of 20 m and blocks of up to 160 m are the units that light

`splitWay` cuts a way between two junctions into equal pieces of about 20 m (`wayId:k`), and `buildBlocks` groups them into blocks of at most 160 m.
A piece lights when 40% of it, and at least 6 m, is walked, so a short walk into a street shows too.
A block lights whole when 50% of it, and at least 8 m, is walked, as a wave that runs out from where you stand.
Houses within 20 m of what lit switch on their windows.
Each piece counts its visits, once per walk.

The steps of a walk are saved with it and replayed when streets load late or the page reloads.
The tiles have no stable ids, so after a map update a block counts as lit when 70% of it runs within 6 m of lit pieces that go the same way.

Keep: a change of `pieceLengthM` or `maxBlockLengthM` changes every id, and old progress then rests on that match by shape.
The tests of `pieces`, `blocks`, `walkAlong` and `progress` check the cuts, the thresholds and the match.

## 0039 A walk is one unbroken line

GPS drifts by the width of a street, so one step alone cannot say which street it was on.
The walk is matched as a whole: `src/core/pathMatch.ts` finds the likeliest way (a hidden Markov model, by Viterbi) over the streets that `src/core/streetNet.ts` joins, where a position may belong to any street within 25 m.
So a side street you pass and a path beside the road stay dark, and every piece you walked through on the way lights.
Where no street is mapped, as on a square, the line you walked lights itself (`hw: 'join'`); off the streets for more than 150 m, the line ends.
A street lights once no other way is likely, at most 40 m behind you, and the end of the walk lights the rest.
Silence longer than 20 s is walked over only up to 300 m at 2 m/s.

Walks from before this rule may have holes.
`src/core/mend.ts` closes one of up to 150 m when both its ends lit within 5 minutes, and only for what lit before `solidSince` (store `meta`).

Keep: matching costs 10 to 25 ms per km of walk.
`src/core/walkAlong.test.ts` and `mend.test.ts` check it.
