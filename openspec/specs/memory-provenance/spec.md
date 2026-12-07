# memory-provenance Specification

## Purpose
Say for every memory note where it came from and what it rests on, and grade how traceable it is, so a reader can weigh a note before relying on it.

## Requirements

### Requirement: Every note has a provenance record
The system SHALL build, for every memory note, a record of its origin session, the title of that session, the user prompt that preceded its first write, every write to it seen in transcripts, the kinds of evidence it cites, and the latest absolute date it states.

#### Scenario: Origin recorded in frontmatter
- **WHEN** a note's frontmatter names its origin session
- **THEN** the record gives that session with confidence "recorded" and source "frontmatter"

#### Scenario: Origin found in a transcript
- **WHEN** a note has no origin in frontmatter and a digest shows a write to it
- **THEN** the record gives the session of the earliest write with confidence "recorded" and source "transcript"

#### Scenario: Origin inferred from the prompt history
- **WHEN** a note has neither, and a prompt was made in the project's folder within six hours before the note was created
- **THEN** the record gives that prompt's session with confidence "inferred"

#### Scenario: Nothing to go on
- **WHEN** none of the three sources yields a session
- **THEN** the record has no origin

### Requirement: The triggering prompt is the last real ask
The system SHALL take as the trigger the last prompt in the origin session at or before the first write, skipping slash commands. For a note written by accepting a proposal, the trigger SHALL be the prompt the proposal came from, as the decision log holds it.

#### Scenario: A slash command right before the write
- **WHEN** the prompts before the write are a request followed by a slash command
- **THEN** the trigger is the request

#### Scenario: A note accepted weeks after its session
- **WHEN** a proposal from a prompt of three weeks ago is accepted, and its session has had later prompts since
- **THEN** the note's trigger is the prompt of three weeks ago

### Requirement: Provenance is graded
The system SHALL grade each note A, B, C or D by counting three things: a recorded origin, at least one piece of cited evidence (a pull request, ticket, commit, path, URL or a stated reason), and an absolute date. Three is A, two is B, one is C, none is D. An inferred origin SHALL NOT count.

#### Scenario: A fully traceable note
- **WHEN** a note has a recorded origin, cites a path and states a date
- **THEN** its grade is A

#### Scenario: A note with no frontmatter, no references and no date
- **WHEN** such a note is audited
- **THEN** its grade is D

### Requirement: Provenance travels with the note
The system SHALL return the provenance grade with every search hit and the full record with every single-note read.

#### Scenario: Reading one note
- **WHEN** `librarian note <file>` runs
- **THEN** the output shows the grade, the origin and how it is known, the triggering prompt, the evidence counts and the latest stated date
