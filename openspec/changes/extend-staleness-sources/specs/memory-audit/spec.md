## ADDED Requirements

### Requirement: Named code symbols are checked against the code
The system SHALL check a symbol that a note names together with a file against that file, and report when the symbol is no longer there: as moved when it occurs elsewhere in tracked code, as gone otherwise.

#### Scenario: A function that moved
- **WHEN** a note says `retryLimit` is in `src/queue.ts` and the name now occurs only in `src/limits.ts`
- **THEN** a `stale.symbol-moved` finding names both files

#### Scenario: A line reference
- **WHEN** a note cites `src/queue.ts:41` and the file now has 30 lines
- **THEN** a `stale.symbol-gone` finding is emitted

### Requirement: Ticket states can be looked up
When the machine config names a ticket lookup command and the lookup is requested, the system SHALL look up each referenced ticket once, remember closed states, and flag a note that speaks of open work on a closed ticket. Without the config or the request no lookup SHALL be made.

#### Scenario: "Blocked on" a closed ticket
- **WHEN** a note says work is blocked on a ticket that the lookup reports as done
- **THEN** a `stale.ticket-state` finding quotes the phrase and the state

### Requirement: Quoted tool options are checked against the tool
When the machine config names how to get a tool's help text, the system SHALL flag a note that quotes an option of that tool which the help text does not list.

#### Scenario: A renamed option
- **WHEN** a note tells the reader to pass `--old-name` and the tool's help lists only `--new-name`
- **THEN** a `stale.tool-option` finding names the option
