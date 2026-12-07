## Why

The audit checks notes against two kinds of ground truth: file paths and pull-request states. Notes also name functions, flags and tickets, and those go stale too. In the first reading pass the readers found stale claims of these kinds (line references that had moved, a command option that had been renamed) that no check had nominated. And one other harness's memory store was counted in the inventory and never read.

## What Changes

- Add a check for code symbols a note names next to a path: the symbol should still occur in that file, or anywhere in tracked code.
- Add an optional check for ticket states through a command the machine config names, so no tracker is built in.
- Add a check for command-line flags a note quotes for an in-house tool, against that tool's own help output, where the config says how to get it.
- Read notes from other harnesses' stores, starting with the one the inventory already counts, as read-only sources for recall and audit.
- Validate each new check on real notes before it counts toward the score: until then a check is on trial, reported and listed but neither scored nor shown as a caution in recall.
- A scheduled scan runs none of the configured commands and reuses what an earlier scan was told.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `memory-audit`: new staleness checks against code symbols, ticket states and tool flags.
- `knowledge-inventory`: other harnesses' memory stores are read, not only counted.

## Impact

- `src/checks.ts`, `src/scan.ts`, `src/sources.ts`, a new `src/stores.ts`; new optional config keys for the ticket lookup and tool help commands; `scan --tickets` and `queue --check`.
- Ticket lookup makes network calls and is opt-in, like the pull-request lookup.
