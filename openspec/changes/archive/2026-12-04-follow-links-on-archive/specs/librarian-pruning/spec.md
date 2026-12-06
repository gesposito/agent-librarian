## ADDED Requirements

### Requirement: Links follow a merged note
When a note is merged into another, the system SHALL change every link to it in other notes, whether a markdown link to the file or a wiki link to its file stem or its name, so that it points at the surviving note. Nothing else in those notes SHALL change, and their modification times SHALL be kept. The result SHALL name the notes touched.

#### Scenario: A note cites the merged note by name
- **WHEN** note C holds `[[b-name]]` and note B is merged into note A
- **THEN** C holds a wiki link to A, and C's age is unchanged

### Requirement: Links left by an archive are reported, not changed
When a note is archived without a note to receive its content, the system SHALL list the other notes that link to it and SHALL NOT edit them. The pending-changes document SHALL show those notes before the archive is applied.

#### Scenario: Four notes cite a note about to be archived
- **WHEN** `pending.md` is written
- **THEN** the archive's entry names the four notes and says their links will point at nothing

### Requirement: A reader can redirect links to an archived note
The system SHALL offer a command that points all links to a note that has left memory at another note, with a dry run, and SHALL log each run. It SHALL refuse when the first note is still in memory or the second does not exist.

#### Scenario: Redirecting after an archive
- **WHEN** `relink old.md new.md` is run and two notes link to `old.md`
- **THEN** both link to `new.md` and the run is in the decision log

#### Scenario: The source is still live
- **WHEN** `relink` names a note that is still in memory as the source
- **THEN** it is refused with the advice to merge or archive first
