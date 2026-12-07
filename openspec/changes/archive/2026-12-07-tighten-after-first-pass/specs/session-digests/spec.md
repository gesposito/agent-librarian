## MODIFIED Requirements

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
