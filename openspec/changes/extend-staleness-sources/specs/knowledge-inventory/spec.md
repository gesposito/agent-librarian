## ADDED Requirements

### Requirement: Other harnesses' memory stores are read
The system SHALL read notes from the memory stores of other harnesses found on the machine, mark each with the store it came from, and include them in recall and audit. It SHALL NOT write to those stores.

#### Scenario: A note held by another harness
- **WHEN** a query matches a note in another harness's store
- **THEN** the hit is returned with its source named

#### Scenario: A store in an unknown format
- **WHEN** a store's format is not recognised
- **THEN** it is listed in the inventory as not read, and nothing fails
