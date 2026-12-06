## ADDED Requirements

### Requirement: The kit holds no private content
The kit's folder SHALL contain code, specs, method cards and synthetic test data only. Everything derived from the machine (index, digests, decision log, reports, archive, backups, verdict files, run logs) SHALL be written to a data folder outside the kit, by default `~/.local/share/agent-librarian`, overridable by environment variable.

#### Scenario: Copying the kit to another machine
- **WHEN** the kit folder is copied
- **THEN** no note text, file name of a note, ticket number, prompt or count from the machine it was copied from travels with it

### Requirement: Machine-specific settings live in one config file
Repo locations, script folders, machine-local folders, in-house intent rules and review ages SHALL be read from a config file outside the kit, by default `~/.config/agent-librarian/config.json`. With no config file the system SHALL still run, resolving each project's repo from the harness's folder name.

#### Scenario: No config
- **WHEN** the kit is run on a fresh machine with no config file
- **THEN** `scan` finds the projects and their repos and the catalog uses the generic intent rules

### Requirement: Tests never read the real home folder
The test suite SHALL build a synthetic home folder and point every path at it through environment variables.

#### Scenario: Running the tests
- **WHEN** `bun test` runs
- **THEN** no file under the user's real `~/.claude` is opened

### Requirement: The setup can be checked
`doctor` SHALL report the runtime version, the helper programs on the path, the harness's home folder, the config in use, the index location, the transcript retention period, and each project with the repo it resolved to.

#### Scenario: Retention is short
- **WHEN** transcripts are deleted after 30 days
- **THEN** `doctor` says so and how often a scan has to run to keep the digests complete

### Requirement: The methods are written down beside the code
The kit SHALL keep a folder of method cards, one per technique used, each stating the problem, the steps, the commands, the source the idea came from, and what its first use showed, in words. A card SHALL NOT record counts from any machine.

#### Scenario: Bootstrapping a second machine
- **WHEN** someone opens the methods folder on a new machine
- **THEN** one card gives the commands to install, scan, read the first report and run a first reading pass
