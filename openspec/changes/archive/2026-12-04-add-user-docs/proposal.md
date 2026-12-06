## Why

The kit had a README, method cards and a skill, which serve the people who built it and the agent that follows it. Someone handed the kit on another machine had no reference for the commands, the MCP tools, the configuration or the error messages, and no explanation of what a grade, a finding or a verdict means.

## What Changes

- Add a `docs/` folder for users: getting started, concepts, a command reference, an MCP tool reference, the code API, configuration, and troubleshooting.
- Every example in it comes from the synthetic test fixture.
- Add tests that fail when the documentation falls behind the code: a command, MCP tool, finding, config key, environment variable, API function or error message with no entry.
- Add a test that no file in the kit carries the machine's user name.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `portability`: the kit ships user documentation that is checked against the code.

## Impact

- New `docs/` (eight files). New tests in `test/librarian.test.ts`. README and the bootstrap method card link to the docs.
