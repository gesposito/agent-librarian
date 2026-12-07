## 1. Hook

- [x] 1.1 Read the current hook input format from the harness documentation and record it in the design
- [x] 1.2 `bin/hook-memory-write.ts`: read the hook input, ignore anything that is not a memory note, run the draft check on the new text
- [x] 1.3 Return the advice in the form the harness shows to the agent; exit without blocking on any error
- [x] 1.4 Skip index files and notes that are only being flagged
- [x] 1.5 The draft check returns a verdict, the grade and flags of each note, and can leave out the note being rewritten

## 2. Install

- [x] 2.1 Print the hook configuration from `bin/install.ts`, with the kit's path filled in
- [x] 2.2 Document turning it off

## 3. Evidence

- [x] 3.1 Log each firing to the data folder: verdict, notes named, time taken
- [x] 3.2 Tests on the synthetic fixture: clear, update-existing, read-first, not-a-note, flag-only, no index, unreadable input
- [x] 3.3 Update `methods/M07`; what twenty real firings showed is added to its first-use paragraph after two weeks (see the follow-ups in `methods/BACKLOG.md`)
