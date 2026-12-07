## 1. Draft check

- [x] 1.1 Measure wording both ways: add `focus`, the share of the note's words the draft uses, and require it before wording counts
- [x] 1.2 List a note the draft links to, with that reason, without letting the link decide the verdict
- [x] 1.3 Read the old and the new rule against real notes before settling the thresholds
- [x] 1.4 Tests; `docs/cli.md`, `docs/mcp.md`, `docs/api.md`, `methods/M07`

## 2. Path check

- [x] 2.1 Resolve an unresolved path against the other repos and folders the note names
- [x] 2.2 Leave out a path when every line citing it says it moved, was renamed or left the repo
- [x] 2.3 For a path that left: say where a file of the same name is tracked now, and rank the finding lower when every missing path has such a place
- [x] 2.4 Tests; `docs/concepts.md`, `methods/M04`

## 3. False alarms in a verdict

- [x] 3.1 `falseAlarms` on a decision: `decide --false-alarm <check>` and the same field in a batch file
- [x] 3.2 Precision counts a named false alarm as the reader overruling that check, whatever the verdict
- [x] 3.3 Tests; `docs/cli.md`, `docs/concepts.md`, the skill's verdict format and reader's brief

## 4. Shell writes to memory

- [x] 4.1 Recognise a shell command that names a file in a memory folder together with a write form
- [x] 4.2 Record it in the digest as a memory write with the operation `Bash`; version the digest so transcripts still on disk are read again
- [x] 4.3 Tests, among them commands that only read; `docs/concepts.md`, `methods/M02`, `methods/M07`

## 5. Reflection and provenance

- [x] 5.1 One candidate per session and prompt: an investigation takes in the rule or correction nominated for its last prompt
- [x] 5.2 A note written by accepting a proposal keeps the proposal's prompt as its trigger
- [x] 5.3 Tests; `docs/cli.md`, `methods/M13`

## 6. Flags

- [x] 6.1 `unflag <file> [kind] --text "<part>"` removes only the flags whose text contains it
- [x] 6.2 Tests; `docs/cli.md`, the skill

## 7. Runtime path

- [x] 7.1 Print the runtime by a path without a version number when one leads to the same file
- [x] 7.2 Say so when only a version-pinned path exists
- [x] 7.3 Tests; `docs/getting-started.md`, `docs/troubleshooting.md`

## 8. Evidence

- [ ] 8.1 Write what the first passes showed into the method cards, in words
- [ ] 8.2 Tests, the type check and `openspec validate --all --strict` pass; archive the change
