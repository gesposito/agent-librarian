## MODIFIED Requirements

### Requirement: A draft is checked before it is written
The system SHALL accept the text of a note about to be written and return the notes on file it overlaps, each with its age, provenance grade and open flags, and a verdict: write it, update the existing note, or read these first. The verdict SHALL also be a value a program can read. A caller SHALL be able to leave one note out. Wording SHALL count only when it matches both ways. A note the draft links to SHALL be listed, and the link SHALL NOT decide the verdict.

#### Scenario: The subject is already on file
- **WHEN** a draft about the queue retry limit is checked and a note on that subject exists
- **THEN** the result names the existing note and advises updating it

#### Scenario: Nothing overlaps
- **WHEN** a draft shares no subject with any note
- **THEN** the result says it is clear to write

#### Scenario: Checking a new version of a note
- **WHEN** the text of an existing note is checked with that note left out
- **THEN** the note is not listed among the notes it overlaps

#### Scenario: A running log that uses every word
- **WHEN** a short draft is checked and a note fifty times its length uses most of its words and shares no reference with it
- **THEN** the verdict is clear, and the long note is not named as covering the subject

#### Scenario: How much of a note the draft's words must be
- **WHEN** a note uses most of a draft's words and shares no reference with it
- **THEN** the note counts as worth reading only when those words are at least a tenth of its own, and as covering the subject only when they are at least a quarter

#### Scenario: The draft links to a note
- **WHEN** a draft on a new subject ends with a link to a note on file
- **THEN** that note is listed as linked from the draft and the verdict is clear

### Requirement: The hook is configured by the owner
The install script SHALL print the hook configuration with this machine's paths filled in, and SHALL NOT write it into the harness settings. It SHALL name the runtime by a path without a version number when such a path leads to the same file, and SHALL say so when only a version-pinned path exists.

#### Scenario: Running the install script
- **WHEN** the install script runs
- **THEN** it prints two hook entries, one for each file-writing tool, each limited to files in a memory folder

#### Scenario: The runtime sits in a folder named after its version
- **WHEN** the runtime's path holds a version number and a link named `latest` beside that folder leads to the same file
- **THEN** the printed entries use the path through the link
