## ADDED Requirements

### Requirement: Candidates come from what sessions left unsaved
The system SHALL gather candidates for new notes from standing rules and corrections the user gave with no memory write after them, and from sessions that ended a long investigation without one, each with the surrounding prompts needed to judge it.

#### Scenario: A correction nobody wrote down
- **WHEN** the user said "no, never retry the importer more than once" and the session wrote no note afterwards
- **THEN** the prompt is listed as a candidate with its session and date

### Requirement: Proposals are staged, not written
A proposed note SHALL be written to a staging folder in the data folder, with the session it came from, the prompt that triggered it, the date, and who proposed it. The reflection pass SHALL NOT write to a memory folder.

#### Scenario: A reader proposes five notes
- **WHEN** the reflection pass finishes
- **THEN** five files are in the staging folder and the memory folder is unchanged

### Requirement: A proposal is checked against what is on file
Each proposal SHALL be run through the draft check, and the result SHALL be stored with it.

#### Scenario: The lesson is already recorded
- **WHEN** a proposal covers a subject an existing note holds
- **THEN** the proposal is marked as an update to that note

### Requirement: Accepting and rejecting are logged decisions
Accepting a proposal SHALL write the note, or update the existing one, add its index line, and log the action with the proposal's provenance. Rejecting SHALL need a reason and SHALL keep the candidate from being proposed again.

#### Scenario: Rejecting a one-off remark
- **WHEN** a proposal is rejected with the reason "applied to that task only"
- **THEN** the next reflection pass does not list that prompt
