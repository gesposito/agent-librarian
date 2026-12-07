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

### Requirement: A memory write triggers the draft check
When the harness is about to write or edit a note in a memory folder, the system SHALL run the draft check on the new text and return the result to the agent with the write's result. The result SHALL be advice: it SHALL NOT block the write, and a failure of the check SHALL NOT fail the write. When nothing on file overlaps the new text, the system SHALL return nothing.

#### Scenario: A second note on a subject already on file
- **WHEN** an agent writes a new note whose subject an existing note covers
- **THEN** the agent is told which note exists, with its age and grade, and advised to update it

#### Scenario: A note that shares a reference and little else
- **WHEN** an agent writes a new note that names a ticket an existing note names, in different words
- **THEN** the agent is told to read that note first

#### Scenario: A rewrite of an existing note
- **WHEN** an agent edits a note that is on file
- **THEN** the new text is checked against the other notes, not against the note itself

#### Scenario: A write to something that is not a note
- **WHEN** the file being written is the memory index or lies outside a memory folder
- **THEN** the hook returns nothing

#### Scenario: Only a flag changes
- **WHEN** an edit adds or removes a flag line and nothing else
- **THEN** the hook returns nothing

#### Scenario: The index is missing
- **WHEN** the hook runs and no scan has been done on this machine
- **THEN** the write proceeds and the hook says a scan is needed

#### Scenario: The hook itself fails
- **WHEN** the hook is given input it cannot read
- **THEN** it exits with success and prints nothing

### Requirement: Each firing of the hook is recorded
The system SHALL append one line to a log in the data folder for each firing on a file in a memory folder: the time, the project, the file name, the tool, the verdict, the notes named and the time taken. The log SHALL NOT hold the text of the note.

#### Scenario: A write that was clear
- **WHEN** the hook checks a new note and nothing overlaps
- **THEN** the log gains a line with the verdict "clear" and no note names

### Requirement: The hook is configured by the owner
The install script SHALL print the hook configuration with this machine's paths filled in, and SHALL NOT write it into the harness settings. It SHALL name the runtime by a path without a version number when such a path leads to the same file, and SHALL say so when only a version-pinned path exists.

#### Scenario: Running the install script
- **WHEN** the install script runs
- **THEN** it prints two hook entries, one for each file-writing tool, each limited to files in a memory folder

#### Scenario: The runtime sits in a folder named after its version
- **WHEN** the runtime's path holds a version number and a link named `latest` beside that folder leads to the same file
- **THEN** the printed entries use the path through the link
