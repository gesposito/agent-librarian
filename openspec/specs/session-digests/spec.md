# session-digests Specification

## Purpose
Keep a small durable record of every session (tools used, notes written, what the user asked) that outlives the transcript, so provenance and usage can still be answered after the harness deletes the original.

## Requirements

### Requirement: Transcripts are reduced to digests
The system SHALL reduce each session transcript, including subagent transcripts, to a digest holding: session id, first and last timestamp, title, working directory, per-tool call and error counts with the last time of use, memory writes, and the opening characters of each user prompt. A shell command SHALL count as a memory write only when a note in a memory folder is the target of a write. A digest from an older version of the reduction SHALL be made again while its transcript is on disk.

#### Scenario: Tool calls and failures
- **WHEN** a transcript contains a shell call whose result is marked as an error
- **THEN** the digest counts one call and one error for the shell tool and for each command named in that call

#### Scenario: Copies of messages are not counted twice
- **WHEN** a transcript line repeats a message as part of a recorded request
- **THEN** the tool calls inside that copy are not counted

#### Scenario: A write to memory
- **WHEN** a transcript contains a file write or edit whose path is inside a project's memory folder
- **THEN** the digest records the project, the file, the time and the operation

#### Scenario: A note written by a shell command
- **WHEN** a transcript contains a shell command that redirects its output into a note in a project's memory folder
- **THEN** the digest records the project, the file and the time, with the shell as the operation

#### Scenario: The forms of a shell write
- **WHEN** a shell command names a note in a memory folder as the target of a redirection, a copy or move, an in-place edit, or a file opened for writing in an inline script
- **THEN** the digest records a memory write for that note

#### Scenario: A shell command that reads a note
- **WHEN** a transcript contains a shell command that prints or searches a note in a memory folder
- **THEN** the digest records no memory write for it

#### Scenario: A digest made before shell writes were seen
- **WHEN** a scan finds an unchanged transcript whose digest was made by an older version of the reduction
- **THEN** the transcript is digested again, and a digest whose transcript is gone is left as it is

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

### Requirement: A scan can run on a schedule
The system SHALL print a schedule entry for the machine that runs an incremental scan once a day, and SHALL NOT install it. A scheduled scan SHALL make no network call and SHALL NOT run while another scan is running. The entry SHALL name the runtime by a path without a version number when such a path leads to the same file.

#### Scenario: Printing the entry on macOS
- **WHEN** `schedule --print` is run on macOS
- **THEN** a launchd property list is printed with the paths of the kit and the runtime filled in

#### Scenario: Printing the entry elsewhere
- **WHEN** `schedule --print` is run on another system
- **THEN** one crontab line is printed with the same paths

#### Scenario: Two scans at once
- **WHEN** a scheduled scan starts while a manual scan is running
- **THEN** it exits without reading anything

#### Scenario: A scan that died
- **WHEN** a scan starts and the lock names a process that no longer exists
- **THEN** the scan takes the lock and runs

#### Scenario: Only a version-pinned path exists
- **WHEN** the runtime's path holds a version number and no path without one leads to the same file
- **THEN** the entry uses the pinned path and the command says the entry will stop working when that version is removed

### Requirement: Every scan is recorded
The system SHALL append one line to a scan log in the data folder for each scan: when it ran, whether it was scheduled, how many transcripts it read, how many digests it added and how many it marked as deleted. A scheduled scan that found another scan running SHALL be recorded as skipped.

#### Scenario: A scheduled scan with two new sessions
- **WHEN** a scheduled scan digests two new transcripts
- **THEN** the log gains one line marked as scheduled with a count of two

### Requirement: A late scan is reported
The system SHALL warn when the last scan is older than half the transcript retention period, and SHALL say how many transcripts have not been digested and when the oldest of them will be deleted.

#### Scenario: Twenty days without a scan
- **WHEN** retention is 30 days and the last scan was 20 days ago
- **THEN** `doctor` and `status` warn and give the number of days left before evidence is lost

#### Scenario: A recent scan
- **WHEN** retention is 30 days and the last scan was 3 days ago
- **THEN** no warning is given
