## ADDED Requirements

### Requirement: Other harnesses' memory stores are read
The system SHALL read notes from the memory stores of other harnesses found on the machine, mark each with the store it came from, and include them in recall and audit. It SHALL NOT write to those stores: a store SHALL be opened in a mode that cannot change it or create files beside it.

#### Scenario: A note held by another harness
- **WHEN** a query matches a note in another harness's store
- **THEN** the hit is returned with its source named

#### Scenario: A store in an unknown format
- **WHEN** a store's format is not recognised
- **THEN** it is listed in the inventory as not read, and nothing fails

#### Scenario: Reading leaves the store as it was
- **WHEN** a scan has read another harness's store
- **THEN** the store's file is byte for byte the same and no file was added to its folder

#### Scenario: The audit counts them
- **WHEN** the audit report is written after a store was read
- **THEN** the report lists the store, the number of notes read, and how many are past the review age
