# librarian-pruning Specification

## Purpose
Give pruning a routine: a ranked reading list, logged decisions with reasons, and changes to memory that are backed up, shown in full beforehand, and reversible.

## Requirements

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
The system SHALL accept a file of verdicts, one object per note with the action, reason, evidence, lessons, stale claims and the checks the reader found to be false alarms on that note, and log each as a decision.

#### Scenario: A reading pass returns thirty verdicts
- **WHEN** the file is handed to `decide --batch`
- **THEN** thirty decisions are logged and the count per action is printed

#### Scenario: A verdict that names a false alarm
- **WHEN** a verdict in the file is a distill and lists one check as a false alarm
- **THEN** the logged decision carries that check as a false alarm

### Requirement: Stale claims are written into the note as flags
When a refresh decision names claims that no longer hold, the system SHALL write each as a dated flag line under the note's frontmatter. A flag SHALL be added at most once, SHALL be removable, alone or with the others of its kind, and SHALL leave the note's modification time unchanged.

#### Scenario: A refresh with two stale claims
- **WHEN** a refresh decision lists two stale claims
- **THEN** the note carries two flag lines and its age in the audit is what it was before

#### Scenario: One of three claims was fixed
- **WHEN** a note carries three stale flags and one is removed by a part of its text
- **THEN** the other two flags are still in the note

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
Distilling SHALL copy the full note to the archive and rewrite the note under the same file name: a line saying when and why it was distilled and where the full text is, the evidence checked, the lessons to keep, and links to the notes that already hold the others. Index entries SHALL NOT be changed.

#### Scenario: A finished project's work log
- **WHEN** a 40 KB project note is distilled with four lessons
- **THEN** the note holds the four lessons, every link to it still resolves, and the archive holds the 40 KB text

#### Scenario: Nothing to keep
- **WHEN** a distill decision carries no lesson of its own and names no other note
- **THEN** it is refused with the advice to archive instead

### Requirement: A distill keeps the note's frontmatter and flags
A distill SHALL keep the note's frontmatter, except that when the decision carries a description and the note's description is a single line, that line SHALL be replaced by it. A description written as a block, or a note with no description, SHALL be left as it is. Flags on the note SHALL survive the rewrite.

#### Scenario: A new description
- **WHEN** a distill decision carries the description "Lessons from the importer work" and the note's description said the work was in progress
- **THEN** the rewritten note's description is the new line, and its name and type are unchanged

#### Scenario: A flagged note
- **WHEN** a note carrying a stale flag is distilled
- **THEN** the flag line is still in the rewritten note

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

### Requirement: A note edited after its verdict is left alone
`apply` SHALL NOT change a note whose file was modified after its decision was logged. It SHALL report the note as skipped with the time of the edit, and SHALL record the skip so the decision is no longer pending. Writing or removing a flag SHALL NOT count as a modification.

#### Scenario: Another session added a paragraph
- **WHEN** a note has an archive decision and a session appends to the note before `apply` runs
- **THEN** the note stays where it is with the new paragraph, and `apply` says to read it again and decide again

#### Scenario: Only a flag was added
- **WHEN** a note was flagged as stale after its distill decision was logged
- **THEN** `apply` distills it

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

### Requirement: Each decision records what had nominated the note
A decision SHALL store the checks that had fired on the note when it was ruled on.

#### Scenario: A keep on a note with two findings
- **WHEN** a note with a path finding and an age finding is ruled keep
- **THEN** the decision lists both checks

#### Scenario: No index to ask
- **WHEN** a decision is logged on a machine that has no index
- **THEN** it is logged without checks and left out of the precision figures

### Requirement: Older decisions can be completed from a report
For a decision logged without its checks, the system SHALL be able to take them from the reading list written by the audit of that day, or of the latest day before it, and SHALL record them by appending to the decision log. It SHALL NOT rewrite a logged decision, and SHALL leave a decision with no such report as it is.

#### Scenario: A pass logged before checks were recorded
- **WHEN** the backfill runs and a report of the day of the pass lists a ruled note with two findings
- **THEN** one line is appended naming that decision and the two checks, and the precision figures count it

#### Scenario: No report from that time
- **WHEN** a decision is older than every report folder
- **THEN** it is listed as not completed and nothing is recorded for it

### Requirement: Precision per check is reported
The system SHALL report for each check how many nominated notes have been ruled on, what share the reader acted on, and which verdicts followed. The reader acted on a check when the note was ruled something other than keep and the verdict does not name that check as a false alarm. A ruling that was replaced by a later one before it was applied SHALL be counted once, as the later one.

#### Scenario: A check readers mostly overrule
- **WHEN** twenty notes nominated by a check have been ruled on and fifteen were kept
- **THEN** the report shows 25 percent for that check with the count of twenty

#### Scenario: A distill logged twice
- **WHEN** a note is ruled distill, then ruled distill again with a description before any apply
- **THEN** its checks are counted for one decision

#### Scenario: Right verdict, wrong reason
- **WHEN** a note with a path finding and an age finding is ruled distill and the verdict names the path check as a false alarm
- **THEN** the decision counts for the age check and against the path check

### Requirement: Weights follow measured precision
Once a check has at least twenty decisions behind it, the reading-list score SHALL weigh it by a blend of its fixed weight and its measured precision: half of each, on the scale of the fixed weights. A weight SHALL NOT fall to zero. A check that has no fixed weight SHALL be reported and SHALL NOT be scored.

#### Scenario: A check readers always overrule
- **WHEN** twenty notes nominated by a check of fixed weight 1 have all been ruled keep
- **THEN** the check's weight is 0.5

#### Scenario: Too few decisions
- **WHEN** a check has five decisions
- **THEN** its fixed weight is used unchanged
