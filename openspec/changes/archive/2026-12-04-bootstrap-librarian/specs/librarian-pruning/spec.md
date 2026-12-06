## ADDED Requirements

### Requirement: The reading list is ranked and explains itself
The system SHALL rank notes by a score built from their findings and their provenance grade, and SHALL give for each a suggested action: merge, distill or archive, verify against code, compare, link or archive, refresh, split, or keep. The suggestion is a starting point for a reader, not a decision.

#### Scenario: A note touched this week
- **WHEN** a note was edited three days ago and has several findings
- **THEN** its score is capped and its suggestion is keep

#### Scenario: A note a reader has ruled on
- **WHEN** a decision on a note is later than the note's last edit
- **THEN** the note leaves the reading list until it is edited again

### Requirement: Every decision is logged with its reason
The system SHALL append each decision to a log that is never rewritten, with the note, the action, a reason, who decided, and when. A decision without a reason SHALL be refused. A decision MAY carry the evidence checked, the reader's confidence, the lessons worth keeping, and the claims found stale.

#### Scenario: No reason given
- **WHEN** an archive decision is logged with an empty reason
- **THEN** it is refused and nothing is written

#### Scenario: A later decision replaces an earlier one
- **WHEN** a note has an unexecuted archive decision and a keep decision is logged for it
- **THEN** nothing is pending for that note

### Requirement: Readers can hand in verdicts as a file
The system SHALL accept a file of verdicts, one object per note with the action, reason, evidence, lessons and stale claims, and log each as a decision.

#### Scenario: A reading pass returns thirty verdicts
- **WHEN** the file is handed to `decide --batch`
- **THEN** thirty decisions are logged and the count per action is printed

### Requirement: Stale claims are written into the note as flags
When a refresh decision names claims that no longer hold, the system SHALL write each as a dated flag line under the note's frontmatter. A flag SHALL be added at most once, SHALL be removable, and SHALL leave the note's modification time unchanged.

#### Scenario: A refresh with two stale claims
- **WHEN** a refresh decision lists two stale claims
- **THEN** the note carries two flag lines and its age in the audit is what it was before

### Requirement: Changes to memory happen only through apply, after a backup
The system SHALL execute archive, demote, merge and distill decisions only when `apply` is run, and SHALL first write a compressed copy of the whole memory folder to the data folder. If the backup fails, nothing SHALL be changed. `apply` SHALL support a dry run and a run limited to named notes.

#### Scenario: Dry run
- **WHEN** `apply --dry-run` is run with decisions pending
- **THEN** each pending change is listed and no file is touched

#### Scenario: One note at a time
- **WHEN** `apply` is given one file name
- **THEN** only that note's decision is executed and the others stay pending

### Requirement: Archive moves a note out and unlinks it
Archiving SHALL move the note to the data folder and remove its entries from MEMORY.md and the sub-index files with a line-level edit that reads each file immediately before writing it. Demoting SHALL remove the entries and leave the note in place.

#### Scenario: An entry in the middle of a dense line
- **WHEN** the archived note is the second of three links on one index line
- **THEN** only that link and its comma are removed

### Requirement: Distill replaces a long note by its lessons, in place
Distilling SHALL copy the full note to the archive and rewrite the note under the same file name with its frontmatter untouched: a line saying when and why it was distilled and where the full text is, the evidence checked, the lessons to keep, and links to the notes that already hold the others. Flags on the note SHALL survive the rewrite. Index entries SHALL NOT be changed.

#### Scenario: A finished project's work log
- **WHEN** a 40 KB project note is distilled with four lessons
- **THEN** the note holds the four lessons, every link to it still resolves, and the archive holds the 40 KB text

#### Scenario: Nothing to keep
- **WHEN** a distill decision carries no lesson of its own and names no other note
- **THEN** it is refused with the advice to archive instead

### Requirement: Merge carries what is unique into the surviving note
Merging SHALL append the lessons to the surviving note under a dated heading that names the source, then archive and unlink the merged note. The surviving note's existing text SHALL NOT be changed. If the surviving note no longer exists, nothing SHALL be moved.

#### Scenario: Two notes on one investigation
- **WHEN** note B is merged into note A with three unique lines
- **THEN** A ends with a section "Carried over from B" holding the three lines, and B is in the archive

### Requirement: Every applied change can be undone
The system SHALL restore an archived or merged note to the memory folder and report the index entries it had, without re-inserting them. Restoring a distilled note SHALL swap the full text back and keep the short version in the archive. A restore SHALL NOT overwrite a note that someone has recreated.

#### Scenario: Undoing a distill
- **WHEN** a distilled note is restored
- **THEN** the note is byte-for-byte what it was before, and the short version is kept beside the archive copy
