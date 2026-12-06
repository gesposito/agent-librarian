## ADDED Requirements

### Requirement: A note edited after its verdict is left alone
`apply` SHALL NOT change a note whose file was modified after its decision was logged. It SHALL report the note as skipped with the time of the edit, and SHALL record the skip so the decision is no longer pending. Writing or removing a flag SHALL NOT count as a modification.

#### Scenario: Another session added a paragraph
- **WHEN** a note has an archive decision and a session appends to the note before `apply` runs
- **THEN** the note stays where it is with the new paragraph, and `apply` says to read it again and decide again

#### Scenario: Only a flag was added
- **WHEN** a note was flagged as stale after its distill decision was logged
- **THEN** `apply` distills it

## MODIFIED Requirements

### Requirement: Distill replaces a long note by its lessons, in place
Distilling SHALL copy the full note to the archive and rewrite the note under the same file name: a line saying when and why it was distilled and where the full text is, the evidence checked, the lessons to keep, and links to the notes that already hold the others. The frontmatter SHALL be kept, except that when the decision carries a description and the note's description is a single line, that line SHALL be replaced by it. A description written as a block, or a note with no description, SHALL be left as it is. Flags on the note SHALL survive the rewrite. Index entries SHALL NOT be changed.

#### Scenario: A finished project's work log
- **WHEN** a 40 KB project note is distilled with four lessons
- **THEN** the note holds the four lessons, every link to it still resolves, and the archive holds the 40 KB text

#### Scenario: Nothing to keep
- **WHEN** a distill decision carries no lesson of its own and names no other note
- **THEN** it is refused with the advice to archive instead

#### Scenario: A new description
- **WHEN** a distill decision carries the description "Lessons from the importer work" and the note's description said the work was in progress
- **THEN** the rewritten note's description is the new line, and its name and type are unchanged
