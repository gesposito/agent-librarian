## Why

Three gaps showed when the first pending changes were prepared for a memory folder that other sessions write to.

A verdict is about the text a reader saw. If someone edits the note afterwards, applying the verdict would rewrite or archive text nobody ruled on. A distilled note kept the description written for the long version ("in progress…"), and the harness uses that description to decide when to recall the note. And the draft check listed weak word matches after the notes that clearly covered the subject, which buried the answer.

## What Changes

- `apply` skips a note whose file changed after its verdict was logged, and says so. Flags do not count as a change.
- A distill decision may carry a one-line description; `apply` writes it into the note's frontmatter. A description written as a YAML block, or a note with none, is left alone.
- `pending.md` shows the description each note would get.
- Once the draft check finds a note clearly on the same subject, weaker word matches are left out.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `librarian-pruning`: apply leaves edited notes alone; a distill can replace the description.
- `contradiction-checks`: the draft check drops weak matches when a clear one exists.

## Impact

- `src/librarian.ts` (`applyDecisions`, `withDescription`, `decide`), `src/report.ts`, `src/api.ts` (`checkDraft`), `src/cli.ts` (`--description`). Tests for each.
