## Why

Agent knowledge on a working machine piles up in places nobody curates: hundreds of memory notes, months of session transcripts, scratch folders, and several overlapping sets of skills and tool servers. A search over that pile returns a stale fact with the same confidence as a fresh one, and nobody can say where a given note came from or whether it still holds. Transcripts, the only ground truth for where a note came from, are deleted by the harness after 30 days, so the evidence is being lost while the notes stay.

## What Changes

- Add an inventory of where knowledge sits, by layer (event log, notes, linked pages, injected files, procedures, scratch).
- Add durable session digests: each transcript is reduced to tool usage, memory writes and prompts, and the digest is kept after the transcript is deleted.
- Add a provenance record and grade for every memory note, joined from frontmatter, transcripts and the prompt history.
- Add a deterministic audit of memory: staleness (missing paths, removed worktrees, landed pull requests, age by type, present-tense wording) and structure (orphans, dangling links, index budget, missing frontmatter, oversized notes, near-duplicates).
- Add contradiction checks: a sweep that nominates pairs of notes on the same subject, a pre-write check for drafts, and a flag that marks disagreement on both notes without overriding either.
- Add a librarian workflow: a ranked review queue, an append-only decision log that requires a reason, and reversible archive and demote operations that back up first.
- Add a tool catalog: skills, MCP servers, command-line tools, scripts, hooks and rules, joined with measured usage and grouped by user intent, with dead weight and conflicting copies called out.
- Add one interface in three forms: functions importable from code, a CLI with JSON output, and a read-only MCP server with five tools.
- Keep every private byte out of the kit: output goes to a machine-local data folder, and machine-specific rules go in a config file outside the repo.

## Capabilities

### New Capabilities
- `knowledge-inventory`: list knowledge sources by layer with counts, sizes, date ranges and retention notes.
- `session-digests`: reduce transcripts to durable digests; search past prompts; surface standing rules the user gave that no note followed.
- `memory-provenance`: record and grade where each note came from and what evidence it cites.
- `memory-audit`: staleness and structure checks over memory notes, each producing findings with severity.
- `contradiction-checks`: nominate same-subject pairs, check drafts before writing, flag disagreements without overriding.
- `librarian-pruning`: review queue, decision log, reversible archive and demote, restore.
- `tool-catalog`: discover tools, join measured usage, group by intent, report unused, duplicated and diverged tools.
- `agent-interface`: code API, CLI and MCP server over the same functions.
- `portability`: separation of kit from private data, machine config, and bootstrap on a new machine.

### Modified Capabilities

None. This is the first change in the project.

## Impact

- New Bun project `agent-librarian` (TypeScript, `bun:sqlite` with FTS5). Runtime dependencies: `@modelcontextprotocol/server` and `zod`, used only by the MCP server.
- Reads `~/.claude/projects/**` (transcripts, memory), `~/.claude/history.jsonl`, skill folders, MCP config files (server names and transport only) and settings files (hook names only). Reads repos to check paths; optionally calls `gh` for pull-request states.
- Writes only to the data folder (default `~/.local/share/agent-librarian`), except three explicit commands that change memory: `flag` and `unflag` (one line in a note) and `apply` (archive or demote, after a backup).
- No change to any harness configuration. Registering the skill or the MCP server is a separate, explicit step.
