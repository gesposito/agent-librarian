# tool-catalog Specification

## Purpose
List every tool an agent can reach, with measured use and grouped by what the user is trying to do, so the right one can be found and dead weight can be seen.

## Requirements
### Requirement: Tools are discovered from where they are installed
The system SHALL list skills (global, per repo, per plugin), MCP servers from each harness's config, command-line tools seen in use, scripts in configured folders, hooks, rule files, instruction files, built-in tools and agent types. From config files it SHALL read names and transport only, never environment values, headers or arguments.

#### Scenario: An MCP server with a token in its config
- **WHEN** a server entry holds an authorization header
- **THEN** the catalog lists the server's name and transport and nothing else from the entry

### Requirement: Usage is measured from session digests
The system SHALL join each tool to its calls, failed calls, sessions and last use, counted from session digests, and SHALL state the window those counts cover. A shell command SHALL be counted by command name and at most one subcommand.

#### Scenario: A skill loaded 120 times
- **WHEN** digests hold 120 loads of a skill across 30 sessions
- **THEN** the catalog entry shows 120 calls, 30 sessions and the date of the last one

#### Scenario: A server seen only in use
- **WHEN** calls to an MCP server appear in digests and no config file names it
- **THEN** it is listed as observed

### Requirement: Tools are grouped by what the user is trying to do
The system SHALL assign each tool one intent group from an ordered list of rules. Rules from the machine config SHALL be tried before the rules shipped with the kit. A rule MAY be limited to one kind of tool. A tool no rule matches SHALL be listed as uncategorized.

#### Scenario: An in-house command
- **WHEN** the machine config maps an in-house test runner to the build-and-test group
- **THEN** it appears there, ahead of any generic rule that would have matched its name

### Requirement: Dead weight and conflicting copies are called out
The system SHALL mark a tool unused when it is installed and was never called in the measured window, and error-prone when a notable share of its calls failed. It SHALL report copies of a skill under one name as conflicting only when one session can see both and their content differs, as duplicates when it is identical, and as differing across repos otherwise.

#### Scenario: The same skill name in two repos
- **WHEN** two repos each hold a skill of the same name with different text
- **THEN** it is reported as differing across repos, not as a conflict

#### Scenario: A project copy shadowing a global one
- **WHEN** a repo and the home folder hold different text under one skill name
- **THEN** it is reported as a conflict

### Requirement: The catalog answers "which tool for this"
The system SHALL accept a task in words and return the matching tools ranked by text match, by the intent group the words suggest, and by measured use, each with its kind, scope, usage and status.

#### Scenario: Asking for production logs
- **WHEN** the query is "query production logs"
- **THEN** the most used observability tools are returned first

### Requirement: The catalog recommends and changes nothing
The system SHALL write its recommendations (remove, merge, document, investigate) to the report and SHALL NOT edit any skill, config, hook or instruction file.

#### Scenario: Thirty skills never loaded
- **WHEN** the catalog finds skills with no use in the window
- **THEN** they are listed with the window stated, and no file is changed

