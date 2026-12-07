## Why

The draft check finds an existing note or a likely collision before a new note is written, but only when the agent remembers to run it. Duplicates and contradictions are created at write time, so that is where the check has to happen by itself.

## What Changes

- Add a hook script that the harness runs before a file under a project's memory folder is written or edited.
- The hook runs the draft check on the text about to be written and returns its advice to the agent with the result of the write: update the existing note, or read these first. When the check is clear it says nothing.
- The draft check returns its verdict as a value, and the age, grade and flags of each note it names, as its requirement already said it should.
- The hook advises and does not block, so a wrong nomination never stops a session.
- The install script prints the hook configuration to add; it does not edit harness settings.
- Log each firing, without the note's text, so the advice can be judged after two weeks of use.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contradiction-checks`: the draft check also runs automatically when a memory note is written.

## Impact

- New `bin/hook-memory-write.ts` and `src/hook.ts`. Uses `checkDraft` from `src/api.ts`, which gains a verdict.
- Two entries in the harness's hook settings, added by the owner.
- Adds the start-up time of the runtime to each memory write, and nothing to other writes.
