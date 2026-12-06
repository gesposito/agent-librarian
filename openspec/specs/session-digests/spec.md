# session-digests Specification

## Purpose
Keep a small durable record of every session (tools used, notes written, what the user asked) that outlives the transcript, so provenance and usage can still be answered after the harness deletes the original.

## Requirements
### Requirement: Transcripts are reduced to digests
The system SHALL reduce each session transcript, including subagent transcripts, to a digest holding: session id, first and last timestamp, title, working directory, per-tool call and error counts with the last time of use, memory writes, and the opening characters of each user prompt.

#### Scenario: Tool calls and failures
- **WHEN** a transcript contains a shell call whose result is marked as an error
- **THEN** the digest counts one call and one error for the shell tool and for each command named in that call

#### Scenario: Copies of messages are not counted twice
- **WHEN** a transcript line repeats a message as part of a recorded request
- **THEN** the tool calls inside that copy are not counted

#### Scenario: A write to memory
- **WHEN** a transcript contains a file write or edit whose path is inside a project's memory folder
- **THEN** the digest records the project, the file, the time and the operation

### Requirement: Shell commands keep names only
The system SHALL record a shell command as its command name and at most one subcommand. It SHALL NOT store arguments, environment assignments, quoted text or heredoc bodies.

#### Scenario: A command line with a secret in it
- **WHEN** the command is `TOKEN=secret gh pr view 1200`
- **THEN** the digest records `gh` and `gh pr`, and the stored digest does not contain `secret`

### Requirement: Digests outlive transcripts
The system SHALL keep a digest after its transcript file has been deleted, and SHALL mark it as no longer present on disk.

#### Scenario: The harness deletes an old transcript
- **WHEN** a scan runs after a previously digested transcript has been removed
- **THEN** its digest is still used for usage counts and provenance, and it is counted as deleted in the status

### Requirement: Scans are incremental
The system SHALL re-read a transcript only when its size or modification time has changed since it was last digested.

#### Scenario: Second scan with no new sessions
- **WHEN** a scan runs twice in a row with no transcript changed
- **THEN** the second scan reads no transcript

### Requirement: Past prompts are searchable
The system SHALL index user prompts for full-text search, taking them from the harness's prompt history when it exists and from digests otherwise.

#### Scenario: Searching what was asked
- **WHEN** `librarian recall "importer retry" --sessions` runs
- **THEN** prompts containing those words are returned with their session id and time

### Requirement: Standing rules with no note after them are surfaced
The system SHALL list prompts that read as a standing rule or a correction and were not followed by a memory write in the same session within one hour. It SHALL list only prompts from sessions whose transcript was digested.

#### Scenario: A rule that was saved and one that was not
- **WHEN** a session contains two such prompts and a memory write follows only the first within the hour
- **THEN** `librarian unsaved` lists the second prompt and not the first

