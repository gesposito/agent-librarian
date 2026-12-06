## 1. Hook

- [ ] 1.1 Read the current hook input format from the harness documentation and record it in the design
- [ ] 1.2 `bin/hook-memory-write.ts`: read the hook input, ignore anything that is not a memory note, run the draft check on the new text
- [ ] 1.3 Return the advice in the form the harness shows to the agent; exit without blocking on any error
- [ ] 1.4 Skip index files and notes that are only being flagged

## 2. Install

- [ ] 2.1 Print the hook configuration from `bin/install.ts`, with the kit's path filled in
- [ ] 2.2 Document turning it off

## 3. Evidence

- [ ] 3.1 Log each firing to the data folder: verdict, notes named, time taken
- [ ] 3.2 After two weeks, read twenty firings and record in `methods/` whether the advice was mostly right
- [ ] 3.3 Tests on the synthetic fixture: clear, update-existing, read-first, not-a-note
