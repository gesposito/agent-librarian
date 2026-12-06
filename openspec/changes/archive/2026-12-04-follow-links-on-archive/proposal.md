## Why

The first real `apply` archived some notes and merged one. Afterwards other notes still linked to notes that were no longer there. `apply` had removed the entries from the index files and said nothing about links inside notes, and the audit did not see them either: a `[[wiki link]]` to a missing note is normally a note not written yet, so it is not reported.

A link count is also evidence a reader should have before ruling: one of the archived notes turned out to be cited by several others.

## What Changes

- After a merge, links to the merged note in other notes are pointed at the surviving note. Only the link target changes and the notes keep their age.
- After an archive, the notes that still link to it are listed in the result and left unchanged: only a reader can say where those links belong.
- A new finding, `structure.link-to-archived`, marks a note that links to a note the librarian archived, and says where its content went when that is known.
- A new command, `relink <archived.md> <target.md>`, points those links at another note once a reader has decided. It refuses to redirect links to a note that is still in memory.
- `pending.md` shows, for each archive and merge, which other notes link to the note.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `librarian-pruning`: links follow a merge; links left by an archive are reported; `relink`.
- `memory-audit`: links to archived notes are marked.

## Impact

- `src/librarian.ts` (`inboundLinks`, `retargetLinks`, `archivedNotes`, `relinkNotes`, `applyDecisions`), `src/checks.ts`, `src/scan.ts`, `src/report.ts`, `src/cli.ts`. Docs, skill and method card updated. Tests for each.
