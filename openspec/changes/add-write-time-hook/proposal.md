## Why

The draft check finds an existing note or a likely collision before a new note is written, but only when the agent remembers to run it. Duplicates and contradictions are created at write time, so that is where the check has to happen by itself.

## What Changes

- Add a hook script that the harness runs before a file under a project's memory folder is written or edited.
- The hook runs the draft check on the text about to be written and returns its advice to the agent: clear, update the existing note, or read these first.
- The hook advises and does not block, so a wrong nomination never stops a session.
- The install script prints the hook configuration to add; it does not edit harness settings.
- Record how often the advice changed what was written, to judge whether the hook earns its place.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contradiction-checks`: the draft check also runs automatically when a memory note is written.

## Impact

- New `bin/hook-memory-write.ts`. Uses `checkDraft` from `src/api.ts`.
- One line in the harness's hook settings, added by the owner.
- Adds a few hundred milliseconds to each memory write.
