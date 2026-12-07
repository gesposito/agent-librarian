## Why

Each check has a fixed weight in the reading-list score, set by guess. The decision log now records what a reader ruled for each nominated note, which is the measured precision of every check. On the first pass a path check was right for a minority of the notes it nominated, while the landed-work check was right every time. The weights should follow the evidence, and the comparison should not have to be made by hand.

## What Changes

- Compute, from the decision log, how often a reader agreed with each check: the share of nominated notes ruled anything other than keep.
- Show that table in `status` and in the audit report, with the number of decisions behind each figure.
- Let the score use measured precision in place of the fixed weight once a check has enough decisions behind it.
- Record for each check which verdicts followed it, so a check that is right about the fact and wrong about the action can be told apart.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `librarian-pruning`: the reading list's weights follow measured precision.

## Impact

- `src/librarian.ts` (scoring), `src/api.ts` (status), `src/report.ts`.
- Decisions need the findings the note had when it was ruled on; the decision event gains that field.
- New `librarian backfill` command for decisions logged before the field existed. Running it on a machine's first pass is that machine owner's step.
