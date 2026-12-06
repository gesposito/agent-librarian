## ADDED Requirements

### Requirement: Links to archived notes are marked
The system SHALL flag a note that links to a note the librarian archived and that has not been restored, as `structure.link-to-archived` with severity warn. The finding SHALL give the date of the archive and, when known, the note that holds what lasts of it. A link to a note that never existed SHALL NOT produce this finding.

#### Scenario: The content went elsewhere
- **WHEN** a note links to an archived note whose decision named another note as holding its content
- **THEN** the finding names that note and the command that would redirect the link

#### Scenario: The linking note is itself the holder
- **WHEN** the note that holds what lasts links to the archived note
- **THEN** the finding says to drop the link

#### Scenario: The note is restored
- **WHEN** an archived note is restored and a scan runs
- **THEN** the finding is gone
