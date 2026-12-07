# reflection Specification

## Purpose
Turn what sessions left unsaved (rules the user gave, corrections, investigations that wrote no note) into proposed notes that carry their provenance, and let nothing reach a memory folder until the owner accepts a proposal.

## Requirements

### Requirement: Candidates come from what sessions left unsaved
The system SHALL gather candidates for new notes from standing rules and corrections the user gave with no memory write after them, and from sessions that ended a long investigation without one. Each candidate SHALL carry a stable id, its session and date, the surrounding prompts needed to judge it, and the transcript's path while the transcript exists. Gathering SHALL read the index only. A prompt SHALL be listed once, however many of these nominate it.

#### Scenario: A correction nobody wrote down
- **WHEN** the user said "no, never retry the importer more than once" and the session wrote no note afterwards
- **THEN** the prompt is listed as a candidate with its session and date

#### Scenario: A rule that was written down
- **WHEN** the user gave a standing rule and the session wrote a memory note within the hour
- **THEN** the rule is not a candidate

#### Scenario: A session of much reading and no note
- **WHEN** a session made forty or more reading, searching and shell calls, at most a quarter as many edits, and wrote no memory note
- **THEN** the session is listed as an investigation candidate with those counts and its last prompts

#### Scenario: A session that mostly changed code
- **WHEN** a session made as many reading calls and half as many edits
- **THEN** the session is not a candidate

#### Scenario: An investigation that ended on a correction
- **WHEN** a session is an investigation candidate and its last prompt opens by naming a mistake
- **THEN** one candidate is listed for that prompt, of kind investigation, saying the prompt also reads as a correction

### Requirement: Proposals are staged, not written
A proposed note SHALL be written to a staging folder in the data folder, with the session it came from, the prompt that triggered it, the date, and who proposed it. The reflection pass SHALL NOT write to a memory folder. A candidate with a proposal waiting SHALL NOT be listed again.

#### Scenario: A reader proposes five notes
- **WHEN** the reflection pass finishes
- **THEN** five files are in the staging folder and the memory folder is unchanged

#### Scenario: A proposal for an unknown candidate
- **WHEN** a proposal names a candidate id the system does not know
- **THEN** it is refused and nothing is staged

### Requirement: A proposal is checked against what is on file
Each proposal SHALL be run through the draft check, and the result SHALL be stored with it.

#### Scenario: The lesson is already recorded
- **WHEN** a proposal covers a subject an existing note holds
- **THEN** the proposal is marked as an update to that note

### Requirement: Accepting and rejecting are logged decisions
Accepting a proposal SHALL back up the memory folder, then write the note and add its index line, or append the proposal to the existing note it updates, and SHALL log the action with the proposal's provenance. Rejecting SHALL need a reason and SHALL keep the candidate from being proposed again. A candidate nobody proposed a note for SHALL be rejectable the same way.

#### Scenario: Accepting a new note
- **WHEN** a proposal for a subject not on file is accepted
- **THEN** the note is in the memory folder with the prompt it came from, the index has its line, a backup was made first, and the log holds the session and the prompt

#### Scenario: Accepting an update
- **WHEN** a proposal marked as an update to an existing note is accepted
- **THEN** its text is appended to that note under a dated heading, the rest of the note is unchanged, and no new file or index line is written

#### Scenario: The file name is taken
- **WHEN** a proposal's file exists in memory and the proposal is not an update
- **THEN** accepting it is refused and the note in memory is unchanged

#### Scenario: Rejecting a one-off remark
- **WHEN** a proposal is rejected with the reason "applied to that task only"
- **THEN** the next reflection pass does not list that prompt

#### Scenario: Rejecting without a reason
- **WHEN** a proposal is rejected with no reason
- **THEN** it is refused and the proposal stays staged
