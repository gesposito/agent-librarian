# agent-interface Specification

## Purpose
Offer the same operations to a person, to an agent with a shell and to an agent that speaks only MCP, from one set of functions, with every answer carrying its own reliability.

## Requirements
### Requirement: One set of functions behind every entry point
The system SHALL expose its operations as functions in one module. The command line and the MCP server SHALL call those functions and add no logic of their own beyond parsing input and printing output.

#### Scenario: Composing from code
- **WHEN** an agent with a shell imports the module in a script
- **THEN** it can search notes, filter the hits and check a draft in one run

### Requirement: The command line prints for people and for programs
Every read command SHALL accept `--json` and print the function's result unchanged. Errors SHALL be one readable sentence on standard error with a non-zero exit code.

#### Scenario: A command before the first scan
- **WHEN** `queue` is run and no index exists
- **THEN** the message says to run `scan` first

### Requirement: The MCP server is small and read-only
The MCP server SHALL offer five tools named for what the agent is doing: `recall`, `note`, `check_before_write`, `find_tool`, `library_status`. None SHALL change memory, the index or any config. Invalid input and missing data SHALL come back as a readable tool error, not a protocol failure.

#### Scenario: Recall with a caution
- **WHEN** `recall` returns a note that carries a stale flag and a provenance grade of C
- **THEN** the hit shows the flag, the grade and the note's age next to its text

#### Scenario: A decision through MCP
- **WHEN** an agent wants to archive a note
- **THEN** no MCP tool does it; the agent uses the command line, where the harness's permission check applies

### Requirement: Answers carry their own reliability
Every note returned by `recall` or `note` SHALL include its age in days, its provenance grade, its open findings and its flags, so a reader can weigh it without a second call.

#### Scenario: An old unverified note
- **WHEN** a hit is 200 days old with no recorded origin
- **THEN** the result says so in the hit itself

### Requirement: A skill tells the agent when to use which entry point
The kit SHALL ship one skill that describes the write-time rules (check before writing, absolute dates, cite evidence, flag instead of overriding) and the steps of a librarian pass, and that points to the command line for each step.

#### Scenario: Installing on a machine
- **WHEN** the install script is run
- **THEN** the skill is linked into the user's skill folder and the command to register the MCP server is printed, not run

