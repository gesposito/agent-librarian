## MODIFIED Requirements

### Requirement: The triggering prompt is the last real ask
The system SHALL take as the trigger the last prompt in the origin session at or before the first write, skipping slash commands. For a note written by accepting a proposal, the trigger SHALL be the prompt the proposal came from, as the decision log holds it.

#### Scenario: A slash command right before the write
- **WHEN** the prompts before the write are a request followed by a slash command
- **THEN** the trigger is the request

#### Scenario: A note accepted weeks after its session
- **WHEN** a proposal from a prompt of three weeks ago is accepted, and its session has had later prompts since
- **THEN** the note's trigger is the prompt of three weeks ago
