## MODIFIED Requirements

### Requirement: Candidates come from what sessions left unsaved
The system SHALL gather candidates for new notes from standing rules and corrections the user gave with no memory write after them, and from sessions that ended a long investigation without one. Each candidate SHALL carry a stable id, its session and date, the surrounding prompts needed to judge it, and the transcript's path while the transcript exists. Gathering SHALL read the index only. A prompt SHALL be listed once: when a session is an investigation candidate and its last prompt was also nominated as a rule or a correction, the investigation SHALL say so and the other candidate SHALL be left out.

#### Scenario: A correction nobody wrote down
- **WHEN** the user said "no, never retry the importer more than once" and the session wrote no note afterwards
- **THEN** the prompt is listed as a candidate with its session and date

#### Scenario: A rule that was written down
- **WHEN** the user gave a standing rule and the session wrote a memory note within the hour
- **THEN** the rule is not a candidate

#### Scenario: A session of much reading and no note
- **WHEN** a session made forty or more reading, searching and shell calls, at most a quarter as many edits, and wrote no memory note
- **THEN** the session is listed as an investigation candidate with those counts and its last prompts

#### Scenario: A session that mostly changed code
- **WHEN** a session made as many reading calls and half as many edits
- **THEN** the session is not a candidate

#### Scenario: An investigation that ended on a correction
- **WHEN** a session is an investigation candidate and its last prompt opens by naming a mistake
- **THEN** one candidate is listed for that prompt, of kind investigation, saying the prompt also reads as a correction
