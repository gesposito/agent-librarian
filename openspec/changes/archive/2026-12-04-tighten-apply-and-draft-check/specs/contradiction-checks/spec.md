## ADDED Requirements

### Requirement: A clear match hides weak ones in the draft check
When the draft check finds at least one note that shares a reference with the draft or ranks first by wording, it SHALL leave out notes that match only weakly by wording.

#### Scenario: Two notes on the subject and four loose matches
- **WHEN** a draft shares a ticket number with two notes and a few common words with four others
- **THEN** the result lists the two, with at most the next closest, and the advice names the two
