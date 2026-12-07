## ADDED Requirements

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
The install script SHALL print the hook configuration with this machine's paths filled in, and SHALL NOT write it into the harness settings.

#### Scenario: Running the install script
- **WHEN** the install script runs
- **THEN** it prints two hook entries, one for each file-writing tool, each limited to files in a memory folder

## MODIFIED Requirements

### Requirement: A draft is checked before it is written
The system SHALL accept the text of a note that is about to be written and return the existing notes it overlaps, each with its age, provenance grade and open flags, and a verdict: write it, update the existing note instead, or read these first. The verdict SHALL be returned as a value a program can read, beside the advice in words. A caller SHALL be able to leave one note out of the comparison.

#### Scenario: The subject is already on file
- **WHEN** a draft about the queue retry limit is checked and a note on that subject exists
- **THEN** the result names the existing note and advises updating it

#### Scenario: Nothing overlaps
- **WHEN** a draft shares no subject with any note
- **THEN** the result says it is clear to write

#### Scenario: Checking a new version of a note
- **WHEN** the text of an existing note is checked with that note left out
- **THEN** the note is not listed among the notes it overlaps
