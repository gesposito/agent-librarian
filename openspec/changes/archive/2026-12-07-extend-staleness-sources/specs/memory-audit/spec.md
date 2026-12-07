## ADDED Requirements

### Requirement: Named code symbols are checked against the code
The system SHALL check a symbol that a note names together with a file against that file, and report when the symbol is no longer there: as moved when it occurs elsewhere in tracked code, as gone otherwise. It SHALL check a cited line number against the length of the file. A reference whose file is missing SHALL be left to the path check, and a line of the note that itself says the thing was renamed, moved or removed SHALL be skipped.

#### Scenario: A function that moved
- **WHEN** a note says `retryLimit` is in `src/queue.ts` and the name now occurs only in `src/limits.ts`
- **THEN** a `stale.symbol-moved` finding names both files

#### Scenario: A function that is gone
- **WHEN** a note places a name in a file and the name occurs in no file of the repo
- **THEN** a `stale.symbol-gone` finding names the symbol and the file

#### Scenario: A line reference
- **WHEN** a note cites `src/queue.ts:41` and the file now has 30 lines
- **THEN** a `stale.symbol-gone` finding is emitted

#### Scenario: The note records the rename
- **WHEN** the line that names the symbol says it was removed
- **THEN** no finding is emitted for it

### Requirement: Ticket states can be looked up
When the machine config names a ticket lookup command and the lookup is requested, the system SHALL look up each referenced ticket once, remember closed states, and flag a note that speaks of open work on a closed ticket. Without the config or the request no lookup SHALL be made, and the remembered states SHALL be reused. A scheduled scan SHALL refuse the lookup.

#### Scenario: "Blocked on" a closed ticket
- **WHEN** a note says work is blocked on a ticket that the lookup reports as done
- **THEN** a `stale.ticket-state` finding quotes the phrase and the state

#### Scenario: A closed ticket is not asked about again
- **WHEN** a second lookup runs after a ticket was reported as closed
- **THEN** the command is not run for that ticket

#### Scenario: A scan without the request
- **WHEN** a scan runs without the ticket lookup after one that made it
- **THEN** no command is run and the finding is still reported

#### Scenario: The lookup is asked for and no command is configured
- **WHEN** the ticket lookup is requested and the machine config names no command
- **THEN** the scan is refused with a message that names the config key

### Requirement: Quoted tool options are checked against the tool
When the machine config names how to get a tool's help text, the system SHALL flag a note that quotes an option of that tool which the help text does not list. A scan run by hand SHALL run the help command and remember its text; a scheduled scan SHALL run no configured command and use the remembered text.

#### Scenario: A renamed option
- **WHEN** a note tells the reader to pass `--old-name` and the tool's help lists only `--new-name`
- **THEN** a `stale.tool-option` finding names the option

#### Scenario: An option of another tool
- **WHEN** a note quotes an option in a command that runs a tool the config does not name
- **THEN** no finding is emitted

#### Scenario: A scheduled scan
- **WHEN** a scheduled scan runs after the tool's help changed
- **THEN** the help command is not run and the findings rest on the remembered text

### Requirement: A new check is on trial until its findings were sampled
A check that has not been sampled on real notes SHALL be reported without counting: its findings SHALL carry the lowest severity, SHALL add nothing to a note's score, and SHALL NOT be shown as cautions in recall. The system SHALL list the notes a given check names, whatever their score, so that a sample can be read.

#### Scenario: A finding on trial
- **WHEN** a note has only findings of checks on trial
- **THEN** its score is what it would be without them, and recall shows no caution for them

#### Scenario: Sampling a check
- **WHEN** the reading list is asked for one check
- **THEN** every note that check names is listed, including notes with a score of zero
