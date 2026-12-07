## Why

A reading pass and a reflection pass on real notes showed where the kit's own judgment was wrong or blind. The draft check named a very long note as covering almost any short draft. The path check reported paths that live in a neighbouring repo the note names, and paths the note itself says have moved. The precision table counted a verdict as agreement with every check that had fired, including the ones the reader called false alarms. A memory note written through the shell was seen by nothing. These are faults in bookkeeping, and bookkeeping is the kit's half of the work.

## What Changes

- The draft check counts wording only when it matches both ways: the note uses the draft's words, and those words are a real share of the note. A note the draft links to is listed, and decides nothing.
- The path check resolves a path against the other repos a note names, leaves out a path the note says has moved, and says where a file of the same name now is.
- A verdict can name the checks that were false alarms on that note. The precision table counts those against the check.
- The transcript digest records a memory note written by a shell command, when the command names the file and a write form.
- The reflection pass lists a session's last prompt once, not as two candidates.
- A note written by accepting a proposal keeps the prompt of the proposal as its trigger.
- `unflag` can remove one flag by its text.
- The hook and schedule entries name the runtime by a path that survives an upgrade, when the machine has one.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contradiction-checks`: the draft check's wording rule; the hook entry's runtime path.
- `memory-audit`: paths in other repos, paths that moved.
- `librarian-pruning`: false alarms in a verdict; removing one flag.
- `session-digests`: memory writes made through the shell; the schedule entry's runtime path.
- `reflection`: one candidate per session and prompt.
- `memory-provenance`: the trigger of an accepted proposal.

## Impact

- `src/api.ts` (`checkDraft`), `src/checks.ts` (`classifyPaths`), `src/librarian.ts` (decisions, precision, flags), `src/transcripts.ts`, `src/reflect.ts`, `src/provenance.ts`, `src/scan.ts`, `src/schedule.ts`, `src/hook.ts`, `src/cli.ts`.
- `DraftCheck.related[]` gains `focus`. A decision gains `falseAlarms`. A digest's memory writes gain the operation `Bash`.
- Digests gain a version. A transcript still on disk is digested again once; a session whose transcript is gone keeps the digest it has, and a shell write in it stays unseen.
- Thresholds of the reflection pass and the remaining checks are left as they are: one pass is too small a sample to move them.
