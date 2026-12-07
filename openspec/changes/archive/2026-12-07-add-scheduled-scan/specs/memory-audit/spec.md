## MODIFIED Requirements

### Requirement: Landed work is detected from pull-request states
When pull-request lookup is requested, the system SHALL look up the state of each referenced pull request once, remember every state it is given, and flag a project note whose referenced pull requests are all merged or closed. A scan without the lookup SHALL make no network call and SHALL use the remembered states, so its findings are those of the last lookup. The status SHALL say whether the states were looked up in the last scan or reused, and from when.

#### Scenario: All pull requests merged
- **WHEN** a project note references three pull requests and all are merged
- **THEN** a `stale.work-landed` finding is emitted

#### Scenario: Lookup not requested
- **WHEN** a scan runs without the lookup option and no state was ever remembered
- **THEN** no network call is made and no pull-request finding is emitted

#### Scenario: Lookup not requested, states remembered
- **WHEN** a scan runs without the lookup option after an earlier scan remembered that a project note's two pull requests are merged
- **THEN** no network call is made and the `stale.work-landed` finding is emitted again

#### Scenario: A pull request remembered as open
- **WHEN** a scan runs without the lookup option and one referenced pull request was open at the last lookup
- **THEN** no `stale.work-landed` finding is emitted for that note

#### Scenario: A pull request no lookup has asked about
- **WHEN** a scan runs without the lookup option and a note references one merged pull request and one whose state was never looked up
- **THEN** no `stale.work-landed` finding is emitted for that note
