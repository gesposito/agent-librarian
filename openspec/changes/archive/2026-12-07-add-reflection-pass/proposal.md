## Why

The kit prunes what is on file but adds nothing. Lessons are lost in the other direction: the user states a rule or corrects a mistake, the session complies, and no note is written. The `unsaved` command lists such moments and nobody reads the list. An offline pass that reads recent sessions and proposes notes is the other half of the "dreaming" pass in the agent-memory article.

## What Changes

- Add a reflection pass: a reader goes through unsaved-lesson candidates and recent session digests and writes proposed notes.
- Proposals go to a staging folder in the data folder, never straight into memory. Each carries its provenance: the session, the prompt it came from, and the date.
- Each proposal is run through the draft check, so a lesson already on file becomes an update to that note.
- The owner, or a later session with their word, accepts or rejects each proposal. Accepting writes the note and links it in the index; both are logged.
- The skill gains the steps and the brief for the reader.

## Capabilities

### New Capabilities

- `reflection`: propose notes from sessions, stage them with provenance, and accept or reject each.

### Modified Capabilities

None.

## Impact

- New `librarian reflect`, `propose`, `proposals`, `accept` and `reject` commands; a `proposals/` folder in the data folder.
- Accepted and rejected proposals are new event kinds in the decision log.
- Reading transcripts in full needs them to still exist, so this depends on the scan schedule.
