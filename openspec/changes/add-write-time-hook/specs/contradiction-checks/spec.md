## ADDED Requirements

### Requirement: A memory write triggers the draft check
When the harness is about to write or edit a note in a memory folder, the system SHALL run the draft check on the new text and return the result to the agent before the write. The result SHALL be advice: it SHALL NOT block the write, and a failure of the check SHALL NOT fail the write.

#### Scenario: A second note on a subject already on file
- **WHEN** an agent writes a new note whose subject an existing note covers
- **THEN** the agent is told which note exists, with its age and grade, and advised to update it

#### Scenario: A write to something that is not a note
- **WHEN** the file being written is the memory index or lies outside a memory folder
- **THEN** the hook returns nothing

#### Scenario: The index is missing
- **WHEN** the hook runs and no scan has been done on this machine
- **THEN** the write proceeds and the hook says a scan is needed
