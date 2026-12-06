## ADDED Requirements

### Requirement: User documentation covers every entry point
The kit SHALL ship documentation for users that explains how to install and first run it, what its terms mean, every command with its options and what it reads and writes, every MCP tool with its arguments and result, the code API, every configuration key and environment variable, and every error message a user can see. Its examples SHALL come from synthetic data.

#### Scenario: A new user with only the kit
- **WHEN** someone opens `docs/` on a machine the kit has never run on
- **THEN** one page takes them from install to a first report, and another says what each number in that report means

#### Scenario: An error message
- **WHEN** a command prints an error
- **THEN** the troubleshooting page has an entry that starts with the same words and says what to do

### Requirement: Documentation is checked against the code
The test suite SHALL fail when a command, an MCP tool, a finding, a configuration key, an environment variable, an API function named in the docs, or a user-visible error message has no matching entry in the documentation.

#### Scenario: A command added without documentation
- **WHEN** a new command is added to the command line and the reference is not updated
- **THEN** the tests fail and name the command

### Requirement: The kit carries no user name
The test suite SHALL fail when any text file in the kit contains the user name of the machine it runs on.

#### Scenario: A home path pasted into a method card
- **WHEN** a file in the kit contains the current user's name
- **THEN** the tests fail and name the file
