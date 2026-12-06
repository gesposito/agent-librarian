# contradiction-checks Specification

## Purpose
Surface notes that may disagree, at write time and in a sweep, and mark a confirmed disagreement on both notes without overriding either.
## Requirements
### Requirement: Code nominates pairs, it does not judge them
The system SHALL nominate pairs of notes that may disagree and SHALL NOT state that they do. A nomination is a finding named `contradiction.candidate`; only a reader's decision turns it into a contradiction.

#### Scenario: A nominated pair
- **WHEN** two notes are nominated
- **THEN** the finding on each names the other note and the references they share, and is worded as a request to compare them

### Requirement: A pair needs a shared subject
The system SHALL nominate two notes only when they treat the same subject: similar wording plus at least one shared rare reference, or a high share of common references. Two notes that link to each other SHALL NOT be nominated. A note SHALL be paired with at most two partners. Severity SHALL be warn when the notes were written at least 14 days apart or one of them records a changed belief, and info otherwise.

#### Scenario: A hub note
- **WHEN** an index-like note shares one ticket number with forty other notes and no wording
- **THEN** it is not nominated against them

#### Scenario: Two notes that cite each other
- **WHEN** a later note links to the earlier one it supersedes
- **THEN** the pair is not nominated

### Requirement: Near-duplicates are reported separately
The system SHALL report two notes whose text similarity is at or above the configured threshold as `duplicate.near`, with the suggestion to merge.

#### Scenario: The same finding written twice
- **WHEN** two notes hold the same paragraph with different dates
- **THEN** both receive a `duplicate.near` finding naming the other

### Requirement: A note that records its own correction is marked
The system SHALL flag a note whose text says an earlier belief was wrong, superseded or reversed, as `contradiction.self-correction`, so a reader checks that the old claim is not still stated elsewhere.

#### Scenario: "Earlier note is superseded"
- **WHEN** a note says the earlier figure is superseded
- **THEN** a `contradiction.self-correction` finding quotes the phrase

### Requirement: A draft is checked before it is written
The system SHALL accept the text of a note that is about to be written and return the existing notes it overlaps, each with its age, provenance grade and open flags, and a verdict: write it, update the existing note instead, or read these first.

#### Scenario: The subject is already on file
- **WHEN** a draft about the queue retry limit is checked and a note on that subject exists
- **THEN** the result names the existing note and advises updating it

#### Scenario: Nothing overlaps
- **WHEN** a draft shares no subject with any note
- **THEN** the result says it is clear to write

### Requirement: A confirmed disagreement is flagged on both notes and overrides neither
When a reader records a contradiction between two notes, the system SHALL write one dated flag line into each note naming the other, and SHALL NOT change any other text in either note.

#### Scenario: Recording a contradiction
- **WHEN** a contradiction is decided between note A and note B with a reason
- **THEN** A carries a flag naming B, B carries a flag naming A, and both claims still read as they did

### Requirement: A clear match hides weak ones in the draft check
When the draft check finds at least one note that shares a reference with the draft or ranks first by wording, it SHALL leave out notes that match only weakly by wording.

#### Scenario: Two notes on the subject and four loose matches
- **WHEN** a draft shares a ticket number with two notes and a few common words with four others
- **THEN** the result lists the two, with at most the next closest, and the advice names the two

